import "server-only";
import { supabaseAdmin as db } from "./supabase-server";
import {
  loadPublicEvents,
  publicEventNow,
} from "./public-events/catalog-server";
import { acceptsQuote } from "./event-quote-input";
import { listPublicTestimonials } from "./testimonials";
import { publicQuote } from "./nm-mcp";
import { projectEvent, type CatalogRow } from "./public-events/catalog";
import { communityById } from "./public-events/community";

export async function quoteEvent(id: string) {
  return (await loadPublicEvents()).find(
    (e) => e.id === id && acceptsQuote(e, publicEventNow()),
  );
}
export async function attribution(id: string, create = false) {
  const event = await quoteEvent(id);
  if (!event) return null;
  const legacy = await db
    .from("events")
    .select("legacy_service_event_id")
    .eq("id", event.recordId)
    .single();
  if (legacy.error) throw Error("Event lookup failed");
  if (legacy.data.legacy_service_event_id)
    return legacy.data.legacy_service_event_id;
  // Only create an attribution on submission. Mirroring it back into events would duplicate the session.
  const slug = "session-" + event.recordId;
  if (create) {
    const { error } = await db.from("service_events").upsert(
      {
        slug,
        name: event.title + " · " + event.date,
        event_date: event.date,
        kind: "workshop",
      },
      { onConflict: "slug", ignoreDuplicates: true },
    );
    if (error) throw Error("Attribution failed");
  }
  const { data, error } = await db
    .from("service_events")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw Error("Attribution unavailable");
  return data?.id ?? null;
}
export async function eventQuotes(id: string) {
  const key = await attribution(id);
  return key
    ? (await listPublicTestimonials()).filter((t) => t.service_event_id === key)
    : [];
}

type Service = { id: string; slug: string; name: string };
type EventLink = CatalogRow & { legacy_service_event_id: string | null };
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

function duplicateTarget(event: EventLink) {
  const target = event.metadata?.superseded_by;
  if (
    event.metadata?.status !== "duplicate" ||
    !event.date ||
    typeof target !== "string" ||
    !uuid.test(target)
  )
    return null;
  return target.toLowerCase();
}

function publicEventLink(service: Service, event: EventLink | undefined) {
  // The original feedback dropdown is public, including older records that
  // predate the events table. Never substitute a legacy name for a hidden event.
  if (!event)
    return service.slug.startsWith("session-")
      ? null
      : { event_id: service.id, event_title: service.name };
  const m = event.metadata ?? {};
  if (
    !event.published ||
    m.superseded_by ||
    ["draft", "private", "duplicate", "cancelled"].includes(String(m.status)) ||
    (m.public_visibility &&
      !["listed", "unlisted"].includes(String(m.public_visibility)))
  )
    return null;
  if (!m.event_id && !service.slug.startsWith("session-")) {
    if (
      m.public_visibility === "unlisted" ||
      (m.event_format === "intensive" && m.public_visibility !== "listed")
    )
      return null;
    return { event_id: service.id, event_title: service.name };
  }
  // A public session URL can fall back to an internal database UUID. Keep
  // that private and use the already-public attribution key in its place.
  const projected = projectEvent(event);
  const now = publicEventNow();
  if (!projected || !acceptsQuote(projected, now)) return null;
  const session = communityById(projected.id, now);
  return {
    event_id:
      projected.id === event.id || uuid.test(projected.id)
        ? service.id
        : projected.id,
    event_title: session?.title ?? projected.title,
  };
}

async function linksFor(keys: string[]) {
  const links = new Map<
    string,
    NonNullable<ReturnType<typeof publicEventLink>>
  >();
  // Bound each IN list and only resolve events referenced by visible quotes.
  for (let i = 0; i < keys.length; i += 100) {
    const { data, error } = await db
      .from("service_events")
      .select("id,slug,name")
      .in("id", keys.slice(i, i + 100));
    if (error) throw Error("Testimonial attribution unavailable.");
    const services: Service[] = data;
    const sessionIds = new Map<string, string>();
    for (const service of services) {
      if (!service.slug.startsWith("session-")) continue;
      const record = service.slug.slice("session-".length);
      if (uuid.test(record)) sessionIds.set(record.toLowerCase(), service.id);
    }
    const lookup = async (
      field: "id" | "legacy_service_event_id",
      ids: string[],
    ) => {
      if (!ids.length) return [];
      const { data, error } = await db
        .from("events")
        .select("id,type,name,date,published,metadata,legacy_service_event_id")
        .in(field, ids);
      if (error) throw Error("Testimonial attribution unavailable.");
      return data as EventLink[];
    };
    const [legacy, sessions] = await Promise.all([
      lookup(
        "legacy_service_event_id",
        services.filter((s) => !s.slug.startsWith("session-")).map((s) => s.id),
      ),
      lookup("id", [...sessionIds.keys()]),
    ]);
    // An old testimonial can refer to a retired duplicate. Resolve just the
    // declared replacement, never chains, guessed matches or private rows.
    const targets = [
      ...new Set(legacy.map(duplicateTarget).filter((id) => id !== null)),
    ];
    const replacements = new Map(
      (await lookup("id", targets)).map((e) => [e.id, e]),
    );
    const byService = new Map(
      legacy.map((e) => {
        const target = duplicateTarget(e);
        const replacement = target ? replacements.get(target) : undefined;
        const code = replacement?.metadata?.event_id;
        if (
          replacement &&
          replacement.date === e.date &&
          typeof code === "string" &&
          /^[A-Za-z0-9-]{1,100}$/.test(code) &&
          projectEvent(replacement)?.listed
        )
          return [e.legacy_service_event_id, replacement];
        return [e.legacy_service_event_id, e];
      }),
    );
    for (const event of sessions)
      byService.set(sessionIds.get(event.id)!, event);
    for (const service of services) {
      const link = publicEventLink(service, byService.get(service.id));
      if (link) links.set(service.id, link);
    }
  }
  return links;
}

export async function publicQuotesWithEvents(
  rows: unknown[],
  eventId?: string,
  id?: string,
) {
  const quotes = rows
    .map(publicQuote)
    .filter((q) => q !== null)
    .filter((q) => id === undefined || q.id === id);
  const keys = new Set(
    quotes.flatMap((q) =>
      typeof q.service_event_id === "string" ? [q.service_event_id] : [],
    ),
  );
  const links = await linksFor([...keys]);
  return quotes.flatMap((q) => {
    const key =
      typeof q.service_event_id === "string" ? q.service_event_id : null;
    const link = key ? links.get(key) : null;
    if (
      eventId !== undefined &&
      (!link || (link.event_id !== eventId && key !== eventId))
    )
      return [];
    return [
      {
        ...q,
        service_event_id: link ? key : null,
        event_id: link?.event_id ?? null,
        event_title: link?.event_title ?? null,
      },
    ];
  });
}

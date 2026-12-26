import "server-only";
import { supabaseAdmin as db } from "./supabase-server";
import {
  loadPublicEvents,
  publicEventNow,
} from "./public-events/catalog-server";
import { acceptsQuote } from "./event-quote-input";
import { listPublicTestimonials } from "./testimonials";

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
    const { error } = await db
      .from("service_events")
      .upsert(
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

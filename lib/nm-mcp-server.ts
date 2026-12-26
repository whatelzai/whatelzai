import "server-only";
import { randomUUID } from "node:crypto";
import { supabaseAdmin as db } from "./supabase-server";
import { loadPublicEvents } from "./public-events/catalog-server";
import { communitySessions } from "./public-events/community";
import { feedbackSummary, reportInput, reportSource } from "./nm-mcp";
export async function writeReport(input: unknown) {
  const fields = reportInput.parse(input);
  const { data, error } = await db
    .from("dashboard_cards")
    .insert({
      ...fields,
      key: "nm-report-" + randomUUID(),
      source: reportSource,
    })
    .select("id,title,created_at")
    .single();
  if (error) throw Error("Report could not be saved.");
  return data;
}
export async function readReports() {
  const { data, error } = await db
    .from("dashboard_cards")
    .select("id,title,body_markdown,created_at")
    .eq("source", reportSource)
    .like("key", "nm-report-%")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw Error("Reports unavailable.");
  return data;
}
export async function communityOverview() {
  const now = Date.now();
  const sessions = communitySessions(now);
  const events = await loadPublicEvents();
  const keys = sessions.map((s) => s.id);
  const [tickets, feedback] = await Promise.all([
    db
      .from("event_registrations")
      .select("event_key,checked_in_at", { count: "exact" })
      .in("event_key", keys)
      .eq("status", "confirmed")
      .eq("is_test", false)
      .range(0, 999),
    db
      .from("event_feedback")
      .select(
        "event_id,rating,registration:event_registrations!registration_id(is_test)",
        { count: "exact" },
      )
      .in(
        "event_id",
        events.map((e) => e.recordId),
      )
      .range(0, 999)
      .overrideTypes<Array<{ registration: { is_test: boolean } | null }>>(),
  ]);
  const complete = !tickets.error && tickets.count === tickets.data.length;
  const rated = !feedback.error && feedback.count === feedback.data.length;
  return {
    sessions: sessions.map((s) => {
      const live = events.find(
        (e) => e.id === s.id && e.key === s.id && e.date === s.date,
      );
      const bookings = tickets.data?.filter((t) => t.event_key === s.id) ?? [];
      return {
        id: s.id,
        title: s.title,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        venue: s.venue,
        capacity: live?.capacity ?? s.capacity,
        price: s.price,
        status: !live
          ? "unverified"
          : live.cancelled
            ? "cancelled"
            : s.past
              ? "past"
              : live.registrationUrl
                ? "registration enabled"
                : "closed",
        url:
          live?.registrationUrl && !live.cancelled
            ? "https://whatelz.ai" + s.path
            : null,
        confirmed: complete ? bookings.length : null,
        attended: complete
          ? bookings.filter((t) => t.checked_in_at).length
          : null,
      };
    }),
    feedback: rated
      ? events
          .map((e) => ({
            id: e.id,
            title: e.title,
            ...feedbackSummary(
              feedback.data!.filter((r) => r.event_id === e.recordId),
            ),
          }))
          .filter((f) => f.responses > 0)
      : null,
  };
}

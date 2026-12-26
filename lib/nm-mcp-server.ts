import "server-only";
import { supabaseAdmin as db } from "./supabase-server";
import { loadPublicEvents } from "./public-events/catalog-server";
import { communitySessions } from "./public-events/community";
import { sessionOverview, scheduleGaps } from "./nm-community";
import { feedbackSummary } from "./nm-mcp";
export { readReports, writeReport } from "./nm-reports";
export async function communityOverview() {
  const now = Date.now();
  const sessions = communitySessions(now);
  const events = await loadPublicEvents();
  const keys = sessions.map((s) => s.id);
  const [tickets, holds, feedback] = await Promise.all([
    db
      .from("event_registrations")
      .select("event_key,checked_in_at,is_test", { count: "exact" })
      .in("event_key", keys)
      .eq("status", "confirmed")
      .range(0, 999),
    db
      .from("event_signup_attempts")
      .select("event_key", { count: "exact" })
      .in("event_key", keys)
      .in("state", ["reserved", "checkout"])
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
  const holdsComplete = !holds.error && holds.count === holds.data.length;
  const rated = !feedback.error && feedback.count === feedback.data.length;
  return {
    as_of: new Date(now).toISOString(),
    gaps: scheduleGaps(sessions),
    sessions: sessions.map((s) => {
      const live = events.find(
        (e) => e.id === s.id && e.key === s.id && e.date === s.date,
      );
      return sessionOverview(
        s,
        live,
        complete ? tickets.data.filter((t) => t.event_key === s.id) : null,
        holdsComplete
          ? holds.data.filter((h) => h.event_key === s.id).length
          : null,
      );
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

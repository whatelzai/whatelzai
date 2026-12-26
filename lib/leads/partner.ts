import "server-only";
import { supabaseAdmin as db } from "@/lib/supabase-server";

// Both protected seats must still point to each other's current account.
export async function pairedOwner(viewer: string, owner: string) {
  if (viewer === owner) return false;
  const links = await db
    .from("business_team_accounts")
    .select("user_id,person_id,team_id")
    .in("user_id", [viewer, owner]);
  if (links.error || links.data.length !== 2) return false;
  const [first, second] = links.data;
  if (first.user_id === second.user_id || first.team_id !== second.team_id)
    return false;
  const seats = await db
    .from("weos_community_memberships")
    .select("person_id,metadata,weos_communities!inner(slug)")
    .eq("team_id", first.team_id)
    .eq("weos_communities.slug", "whatelz")
    .eq("status", "active")
    .eq("role_code", "beacon")
    .in("person_id", [first.person_id, second.person_id]);
  if (seats.error) return false;
  return links.data.every((link) =>
    seats.data.some(
      (seat) =>
        seat.person_id === link.person_id &&
        seat.metadata?.weos_beacon_user_id === link.user_id &&
        seat.metadata?.network_edit_partner ===
          (link.user_id === viewer ? owner : viewer),
    ),
  );
}

export async function partnerCanEdit(
  viewer: string,
  owner: string,
  id: string,
  kind: "lead" | "briefing",
) {
  if (!(await pairedOwner(viewer, owner))) return false;
  const allowed =
    kind === "lead"
      ? await db.rpc("can_read_member_lead", { p_viewer: viewer, p_lead: id })
      : await db.rpc("can_read_member_briefing", {
          p_viewer: viewer,
          p_note: id,
        });
  return !allowed.error && allowed.data === true;
}

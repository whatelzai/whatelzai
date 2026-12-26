import "server-only";
import { createHash } from "node:crypto";
import type { User } from "@supabase/supabase-js";
import type { AppUser } from "@/lib/users";
import { supabaseAdmin } from "@/lib/supabase-server";

export async function claimNetworkSeat(auth: User, account: AppUser) {
  if (
    !auth.email_confirmed_at ||
    auth.id !== account.supabase_auth_user_id ||
    auth.email?.toLowerCase() !== account.email ||
    auth.app_metadata.provider !== "google"
  )
    return;
  const google = auth.identities?.find(
    (identity) => identity.provider === "google",
  );
  if (
    google?.identity_data?.email_verified !== true ||
    google.identity_data.email?.toLowerCase() !== account.email
  )
    return;

  const digest = createHash("sha256").update(account.email).digest("hex");
  const { data: seat, error } = await supabaseAdmin
    .from("weos_community_memberships")
    .select(
      "id,team_id,person_id,metadata,revision,weos_communities!inner(slug)",
    )
    .eq("weos_communities.slug", "whatelz")
    .eq("role_code", "torch")
    .eq("status", "active")
    .eq("metadata->>pending_google_sha256", digest)
    .not("person_id", "is", null)
    .maybeSingle();
  if (error || !seat) return;
  // Duplicate callbacks cannot replace an existing team assignment.
  const link = await supabaseAdmin.from("business_team_accounts").upsert(
    {
      team_id: seat.team_id,
      person_id: seat.person_id,
      user_id: account.id,
      access_role: "member",
    },
    { onConflict: "team_id,person_id", ignoreDuplicates: true },
  );
  if (link.error) return;
  const { data: confirmed } = await supabaseAdmin
    .from("business_team_accounts")
    .select("person_id")
    .eq("team_id", seat.team_id)
    .eq("person_id", seat.person_id)
    .eq("user_id", account.id)
    .maybeSingle();
  if (!confirmed) return;
  const metadata = { ...seat.metadata };
  delete metadata.pending_google_sha256;
  await supabaseAdmin
    .from("weos_community_memberships")
    .update({ metadata })
    .eq("id", seat.id)
    .eq("revision", seat.revision);
}

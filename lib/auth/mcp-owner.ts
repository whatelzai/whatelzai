import { isOwnerUser } from "@/lib/admin-policy";
import { supabaseAdmin } from "@/lib/supabase-server";

// Use the verified Auth identity, never a profile email or client-supplied value.
export async function isMcpOwner(
  account:
    | { id: string; role: string; supabase_auth_user_id: string | null }
    | null
    | undefined,
): Promise<boolean> {
  const email = process.env.WHATELZ_MCP_OWNER_EMAIL?.trim().toLowerCase();
  if (!email || !account?.supabase_auth_user_id || !isOwnerUser(account))
    return false;
  try {
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(
      account.supabase_auth_user_id,
    );
    const user = data?.user;
    return (
      !error &&
      !!user &&
      user.id === account.supabase_auth_user_id &&
      !!user.email_confirmed_at &&
      user.email?.trim().toLowerCase() === email &&
      !user.deleted_at &&
      (!user.banned_until || Date.parse(user.banned_until) <= Date.now())
    );
  } catch {
    return false;
  }
}

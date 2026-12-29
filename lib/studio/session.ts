import "server-only";
import { dailyOwner } from "@/lib/daily/server";
import {
  createAuthClient,
  getVerifiedAuthUser,
} from "@/lib/supabase/auth-server";

export const driveScopes = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/drive.file",
] as const;

// Only the owner’s active interactive Google session can open an editor.
// Never use this credential for background work or save it in Studio records.
export async function studioDriveToken(owner: string): Promise<string | null> {
  try {
    if (
      !owner ||
      owner !== process.env.WHATELZ_OWNER_USER_ID ||
      (await dailyOwner()) !== owner
    )
      return null;
    const user = await getVerifiedAuthUser();
    const google = user?.identities?.filter(
      (identity) =>
        identity.provider === "google" && identity.user_id === user.id,
    );
    if (!user?.email_confirmed_at || !google?.length) return null;

    // getSession only supplies a candidate bearer. Never trust identity,
    // scopes or expiration supplied in the session cookie.
    const client = await createAuthClient();
    const { data, error } = await client.auth.getSession();
    const token = data.session?.provider_token;
    if (error || !token || typeof token !== "string" || /\s/.test(token))
      return null;
    const response = await fetch("https://oauth2.googleapis.com/tokeninfo", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const info = await response.json();
    const subject = info.sub ?? info.user_id;
    if (
      typeof subject !== "string" ||
      !subject ||
      !google.some((identity) => identity.id === subject) ||
      !(Number(info.expires_in) > 0) ||
      typeof info.scope !== "string"
    )
      return null;
    const scopes = new Set(info.scope.split(/\s+/));
    return driveScopes.every((permission) => scopes.has(permission))
      ? token
      : null;
  } catch {
    return null;
  }
}

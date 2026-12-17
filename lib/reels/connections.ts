import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { encryptSecret, decryptSecret } from "@/lib/daily/crypto";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import { exchangeAccount, loginAvailable, loginUrl } from "./facebook";
import { configured, metaClient } from "./meta";
import { accountSchema, type ReelAccount } from "./model";

function connections(owner: string) {
  if (!owner || owner !== process.env.WHATELZ_OWNER_USER_ID)
    throw Error("Owner required");
  return db.from("reel_connections");
}

function canLogin() {
  return (
    process.env.VERCEL_ENV === "production" &&
    loginAvailable() &&
    /^[a-f0-9]{64}$/.test(process.env.DAILY_INTEGRATION_KEY ?? "")
  );
}

async function read(owner: string, account: ReelAccount) {
  const { data, error } = await connections(owner)
    .select("encrypted_access,expires_at")
    .eq("owner_id", owner)
    .eq("account", account)
    .maybeSingle();
  if (error) throw Error("Account lookup failed");
  return data;
}

export async function connectionStatus(owner: string, account: ReelAccount) {
  const data = await read(owner, account);
  const environment = configured(account);
  const managed =
    !environment &&
    !!data?.encrypted_access &&
    process.env.VERCEL_ENV === "production";
  return {
    canConnect: canLogin() && !environment,
    managed,
    configured:
      environment || (managed && Date.parse(data.expires_at) > Date.now()),
    expiresAt: managed ? data.expires_at : null,
  };
}

export async function clientFor(owner: string, account: ReelAccount) {
  if (!owner || owner !== process.env.WHATELZ_OWNER_USER_ID)
    throw Error("Owner required");
  if (process.env.VERCEL_ENV !== "production") return null;
  if (configured(account)) return metaClient(account);
  const data = await read(owner, account);
  if (!data?.encrypted_access || !(Date.parse(data.expires_at) > Date.now()))
    return null;
  const grant = JSON.parse(decryptSecret(data.encrypted_access));
  if (
    grant.purpose !== "reels" ||
    grant.owner !== owner ||
    grant.account !== account ||
    !(Date.parse(grant.expiresAt) > Date.now())
  )
    throw Error("Invalid Reel connection");
  return metaClient(account, fetch, grant);
}

const hash = (state: string) =>
  createHash("sha256").update(state).digest("hex");

export async function beginLogin(owner: string, account: ReelAccount) {
  if (!canLogin() || configured(account)) throw Error("Login unavailable");
  const state = randomBytes(32).toString("base64url");
  // Keep the current grant until a replacement has succeeded.
  const { error } = await connections(owner).upsert(
    {
      owner_id: owner,
      account,
      revision: randomUUID(),
      state_hash: hash(state),
      valid_until: new Date(Date.now() + 600_000).toISOString(),
    },
    { onConflict: "owner_id,account", defaultToNull: false },
  );
  if (error) throw Error("Could not start login");
  return { state, url: loginUrl(state) };
}

export async function completeLogin(
  owner: string,
  state: string,
  cookie: string | undefined,
  code: string | null,
) {
  if (!canLogin() || !/^[\w-]{43}$/.test(state) || cookie !== state)
    throw Error("Invalid login");
  // Consume once. A concurrent reconnect or disconnect invalidates this write.
  const revision = randomUUID();
  const { data, error } = await connections(owner)
    .update({ revision, state_hash: null, valid_until: null })
    .eq("owner_id", owner)
    .eq("state_hash", hash(state))
    .gt("valid_until", new Date().toISOString())
    .select("account")
    .single();
  if (error || !data) throw Error("Login expired");
  const account = accountSchema.parse(data.account);
  if (!code || configured(account)) throw Error("Authorization unavailable");
  const grant = await exchangeAccount(account, code);
  const encrypted_access = encryptSecret(
    JSON.stringify({ purpose: "reels", owner, account, ...grant }),
  );
  const saved = await connections(owner)
    .update({ encrypted_access, expires_at: grant.expiresAt })
    .eq("owner_id", owner)
    .eq("account", account)
    .eq("revision", revision)
    .select("account")
    .single();
  if (saved.error || !saved.data) throw Error("Connection changed");
  return account;
}

export async function disconnect(owner: string, account: ReelAccount) {
  if (process.env.VERCEL_ENV !== "production" || configured(account))
    throw Error("Connection managed in environment");
  const { error } = await connections(owner)
    .update({
      revision: randomUUID(),
      state_hash: null,
      valid_until: null,
      encrypted_access: null,
      expires_at: null,
    })
    .eq("owner_id", owner)
    .eq("account", account)
    .select("account")
    .single();
  if (error) throw Error("Disconnect failed");
}

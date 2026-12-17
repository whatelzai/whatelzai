import "server-only";
import { z } from "zod";
import { MetaError } from "./meta";
import { accountSchema, type ReelAccount } from "./model";

const callback = "https://admin.whatelz.ai/api/reel-bank/connect";
const graph = "https://graph.facebook.com/v27.0/";
const id = z.string().regex(/^[1-9]\d{0,31}$/);
const token = z.string().regex(/^\S+$/);
const auth = z.object({ client_id: id, client_secret: token, config_id: id });
const grant = z.object({ access_token: token });
const pages = z.object({
  data: z.array(
    z.object({
      instagram_business_account: z
        .object({ id, username: z.string().optional() })
        .nullish(),
    }),
  ),
  paging: z
    .object({
      next: z.string().optional(),
      cursors: z.object({ after: z.string().optional() }).optional(),
    })
    .optional(),
});

function settings() {
  return auth.safeParse({
    client_id: process.env.META_REEL_APP_ID?.trim(),
    client_secret: process.env.META_REEL_APP_SECRET?.trim(),
    config_id: process.env.META_REEL_CONFIG_ID?.trim(),
  }).data;
}

export function loginAvailable(): boolean {
  return !!settings();
}

function requiredSettings() {
  const config = settings();
  if (!config)
    throw new MetaError("Facebook Login for Business is not configured.");
  return config;
}

export function loginUrl(state: string): string {
  const { client_id, config_id } = requiredSettings();
  if (!state) throw new MetaError("Missing Facebook Login state.");
  // The Business configuration selects User Access Tokens and the four permissions.
  const query = new URLSearchParams({
    client_id,
    config_id,
    redirect_uri: callback,
    state,
    response_type: "code",
  });
  return "https://www.facebook.com/v27.0/dialog/oauth?" + query;
}

export async function exchangeAccount(
  account: ReelAccount,
  code: string,
  fetcher: typeof fetch = fetch,
): Promise<{ user: string; token: string; expiresAt: string }> {
  const { client_id, client_secret } = requiredSettings();
  if (!accountSchema.safeParse(account).success || !code.trim())
    throw new MetaError("Invalid Instagram account or Facebook Login code.");

  async function request<T>(
    path: string,
    init: RequestInit,
    schema: z.ZodType<T>,
  ): Promise<T> {
    try {
      const response = await fetcher(graph + path, {
        ...init,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const data = await response.json();
        if (!data?.error) return schema.parse(data);
      }
    } catch {
      // Neither transport errors nor validation diagnostics may expose credentials.
    }
    throw new MetaError(
      path === "oauth/access_token"
        ? "Facebook token exchange failed. Reconnect the account."
        : "Facebook Page lookup failed. Check Page and Instagram permissions.",
    );
  }

  // Keep the app secret, code and user tokens out of URLs.
  function exchange<T>(params: Record<string, string>, schema: z.ZodType<T>) {
    return request(
      "oauth/access_token",
      {
        method: "POST",
        body: new URLSearchParams({ client_id, client_secret, ...params }),
      },
      schema,
    );
  }
  const short = await exchange({ code, redirect_uri: callback }, grant);
  const { access_token, expires_in } = await exchange(
    {
      grant_type: "fb_exchange_token",
      fb_exchange_token: short.access_token,
    },
    grant.extend({
      expires_in: z
        .int()
        .positive()
        .max(366 * 86400),
    }),
  );
  const expiresAt = new Date(Date.now() + expires_in * 1000).toISOString();

  const query = new URLSearchParams({
    fields: "instagram_business_account{id,username}",
    limit: "100",
  });
  const seen = new Set<string>();
  for (let page = 0; page < 5; page++) {
    const { data, paging } = await request(
      "me/accounts?" + query,
      { method: "GET", headers: { Authorization: "Bearer " + access_token } },
      pages,
    );
    for (const { instagram_business_account: ig } of data) {
      if (ig?.username?.toLowerCase() === account)
        return { user: ig.id, token: access_token, expiresAt };
    }
    // Never follow the API-provided next URL or forward its query parameters.
    const after = paging?.cursors?.after;
    if (!paging?.next || !after || seen.has(after)) break;
    seen.add(after);
    query.set("after", after);
  }
  throw new MetaError(
    "No matching professional Instagram account. Check the selected Facebook Pages.",
  );
}

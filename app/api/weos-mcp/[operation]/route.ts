import { workspaceTools, parseWorkspace } from "@/lib/weos-workspace";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import { ensureUserRow } from "@/lib/users";
import { storedWeosRole } from "@/lib/weos-role-server";
import { registerClient, escapeHtml } from "@/lib/auth/oauth-client";
import { callback, resolveClient, label } from "@/lib/weos-client";
import { databaseEvents, databaseHqh } from "@/lib/fcos/database-context";
import { origin, resource, scope, tool, sources } from "@/lib/weos-mcp";

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const bad = () => json({ error: "invalid_request" }, 400);
const hash = (value: string) =>
  createHash("sha256").update(value).digest("base64url");
const opaque = () => randomBytes(32).toString("base64url");
const ttl = 30 * 86400;
const grants = () => db.from("weos_mcp_grants");
const unauthorized = () =>
  new Response(null, {
    status: 401,
    headers: {
      "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${scope}"`,
      "Cache-Control": "no-store",
    },
  });
const args = z
  .object({ source: z.enum(sources), query: z.string().max(200).default("") })
  .strict();

async function rpc(req: Request) {
  const from = req.headers.get("origin");

  const token = /^Bearer (weos_[\w-]{43})$/i.exec(
    req.headers.get("authorization") || "",
  )?.[1];
  if (!token) return unauthorized();
  const digest = hash(token);
  const { data: grant } = await grants()
    .select("user_id,redirect_uri,client_id,access_scope")
    .eq("token_hash", digest)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (
    !grant ||
    (await storedWeosRole({ id: grant.user_id, role: "" })) !== "beacon"
  )
    return unauthorized();
  if (
    from &&
    from !== origin &&
    from !== new URL(grant.redirect_uri).origin &&
    !(
      grant.client_id.startsWith("https://") &&
      new URL(grant.client_id).origin === from
    )
  )
    return new Response(null, { status: 403 });
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const body = await req.json().catch(() => null);
  if (body?.jsonrpc !== "2.0" || typeof body.method !== "string")
    return json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid Request" },
      },
      400,
    );
  const { id, method, params } = body;
  if (id === undefined) return new Response(null, { status: 202 });
  const ok = (result: unknown) => json({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) =>
    json({ jsonrpc: "2.0", id, error: { code, message } });
  if (method === "initialize")
    return ok({
      protocolVersion: ["2025-11-25", "2025-06-18", "2025-03-26"].includes(
        params?.protocolVersion,
      )
        ? params.protocolVersion
        : "2025-11-25",
      capabilities: { tools: {} },
      serverInfo: { name: "weOS", version: "1.0.0" },
    });
  if (method === "ping") return ok({});
  const full = grant.access_scope === scope;
  if (method === "tools/list")
    return ok({
      tools: full
        ? [tool, ...workspaceTools]
        : [
            {
              ...tool,
              securitySchemes: [{ type: "oauth2", scopes: ["weos.read"] }],
            },
          ],
    });
  if (method !== "tools/call") return fail(-32601, "Method not found");
  if (full && params?.name !== tool.name) {
    const op = parseWorkspace(params?.name, params?.arguments);
    if (!op) return fail(-32602, "Invalid workspace action or fields");
    const { data, error } = await db.rpc("weos_workspace", {
      p_hash: digest,
      p_action: op.name,
      p_fields: op.data,
    });
    if (error || !data)
      return ok({
        isError: true,
        content: [
          {
            type: "text",
            text: "No change confirmed. Check access, linked records and latest revision with weos_find before retrying.",
          },
        ],
      });
    return ok({ content: [{ type: "text", text: JSON.stringify(data) }] });
  }
  const parsed = args.safeParse(params?.arguments);
  if (params?.name !== tool.name || !parsed.success)
    return fail(-32602, "Invalid weOS request");
  const { source, query } = parsed.data;
  async function read(
    kind: string,
    q: string,
  ): Promise<Record<string, unknown>> {
    const { data, error } = await db.rpc("weos_mcp_read", {
      p_hash: digest,
      p_source: kind,
      p_query: q,
    });
    if (error || !data) throw Error("Unavailable");
    return data;
  }
  try {
    const result =
      source === "events"
        ? await databaseEvents(query, read)
        : source === "hqh"
          ? await databaseHqh(query, 8000, read)
          : await read(source, query);
    return ok({ content: [{ type: "text", text: JSON.stringify(result) }] });
  } catch {
    return ok({
      isError: true,
      content: [
        {
          type: "text",
          text: "Unable to read this selection. Check the name and your weOS access.",
        },
      ],
    });
  }
}

async function authorize(req: Request, secret: string) {
  const url = new URL(req.url);
  const q = url.searchParams;
  const id = q.get("client_id") || "",
    uri = q.get("redirect_uri"),
    challenge = q.get("code_challenge") || "";
  const requested = q.get("scope") || scope;
  if (
    !id ||
    !callback(uri) ||
    q.get("response_type") !== "code" ||
    q.get("code_challenge_method") !== "S256" ||
    !/^[\w-]{43}$/.test(challenge) ||
    (q.has("resource") && q.get("resource") !== resource) ||
    ![scope, "weos.read"].includes(requested) ||
    q.getAll("scope").length > 1
  )
    return bad();
  const name = await resolveClient(secret, id, uri);
  if (!name) return bad();
  const destination = new URL(uri).origin;
  const user = await ensureUserRow();
  if (!user) {
    const login = new URL("/sign-in", origin);
    login.searchParams.set(
      "redirect_url",
      origin + "/oauth/authorize" + url.search,
    );
    return Response.redirect(login, 303);
  }
  if ((await storedWeosRole(user)) !== "beacon")
    return json({ error: "access_denied" }, 403);
  const sign = (expiry: string) =>
    createHmac("sha256", secret)
      .update(JSON.stringify([user.id, url.search, name, requested, expiry]))
      .digest("base64url");
  if (req.method === "GET") {
    const expiry = String(Date.now() + 600000);
    return new Response(
      `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect weOS</title><main style="font:16px/1.6 system-ui;max-width:26rem;margin:12vh auto;padding:24px"><b>weOS</b><h1>Connect ${escapeHtml(name)}?</h1><p>${escapeHtml(user.email)} · Beacon</p><p>${requested === scope ? "Read your weOS resources and create or edit Baobeis, activities and HQH/HHH notes with your existing permissions." : "This client requested read-only access to your weOS records."}</p><p>No Admin or chat history. Disconnect in Profile anytime. Access lasts 30 days.</p><p style="overflow-wrap:anywhere">Check the return address before connecting<br><strong>${escapeHtml(destination)}</strong></p><form method="post"><input type="hidden" name="expiry" value="${expiry}"><input type="hidden" name="proof" value="${sign(expiry)}"><button name="decision" value="yes" style="border:0;border-radius:18px;background:#ffdf20;padding:16px;font:inherit">Connect</button> <button name="decision" value="no" style="padding:16px;border:0;border-radius:18px;font:inherit">Cancel</button></form></main>`,
      {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "X-Frame-Options": "DENY",
          "Cache-Control": "no-store",
          "Referrer-Policy": "strict-origin",
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        },
      },
    );
  }
  if (req.headers.get("origin") !== origin) return bad();
  const form = await req.formData(),
    expiry = String(form.get("expiry"));
  if (Number(expiry) < Date.now() || form.get("proof") !== sign(expiry))
    return bad();
  const dest = new URL(uri);
  if (q.has("state")) dest.searchParams.set("state", q.get("state")!);
  if (form.get("decision") === "yes") {
    const code = opaque();
    const { error } = await grants().insert({
      code_hash: hash(code),
      access_scope: requested,
      client_id: id,
      redirect_uri: uri,
      user_id: user.id,
      auth_id: user.supabase_auth_user_id,
      challenge,
    });
    if (error) return json({ error: "server_error" }, 503);
    dest.searchParams.set("code", code);
  } else dest.searchParams.set("error", "access_denied");
  return Response.redirect(dest, 303);
}

async function exchange(req: Request) {
  const f = await req.formData();
  const verifier = String(f.get("code_verifier") || "");
  if (
    f.get("grant_type") !== "authorization_code" ||
    !/^[-a-zA-Z0-9._~]{43,128}$/.test(verifier) ||
    (f.has("resource") && f.get("resource") !== resource)
  )
    return bad();
  const token = "weos_" + opaque();
  const { data } = await grants()
    .update({
      token_hash: hash(token),
      expires_at: new Date(Date.now() + ttl * 1000).toISOString(),
    })
    .eq("code_hash", hash(String(f.get("code"))))
    .eq("client_id", String(f.get("client_id")))
    .eq("redirect_uri", String(f.get("redirect_uri")))
    .eq("challenge", hash(verifier))
    .is("token_hash", null)
    .gt("code_until", new Date().toISOString())
    .select("user_id,access_scope")
    .maybeSingle();
  if (!data) return json({ error: "invalid_grant" }, 400);
  return json({
    access_token: token,
    token_type: "Bearer",
    expires_in: ttl,
    scope: data.access_scope,
  });
}

async function dispatch(
  req: Request,
  context: { params: Promise<{ operation: string }> },
) {
  if (req.headers.get("host") !== "app.whatelz.ai")
    return new Response(null, { status: 404 });
  const { operation } = await context.params;
  if (operation === "rpc") return rpc(req);
  if (operation === "issuer")
    return json({
      issuer: origin,
      authorization_endpoint: origin + "/oauth/authorize",
      registration_endpoint: origin + "/oauth/register",
      token_endpoint: origin + "/oauth/token",
      client_id_metadata_document_supported: true,
      scopes_supported: [scope],
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  if (operation === "resource")
    return json({
      resource,
      authorization_servers: [origin],
      scopes_supported: [scope],
      bearer_methods_supported: ["header"],
    });
  if (operation === "token" && req.method === "POST") return exchange(req);
  const { data } = await db
    .from("system_config")
    .select("value")
    .eq("key", "oauth_code_secret")
    .single();
  if (!data?.value) return json({ error: "server_error" }, 503);
  const secret = createHmac("sha256", data.value)
    .update(resource)
    .digest("hex");
  if (operation === "authorize") return authorize(req, secret);
  if (operation === "register" && req.method === "POST") {
    const registration = await req.json().catch(() => null);
    const uris = registration?.redirect_uris;
    const name = label(registration?.client_name);
    if (
      !Array.isArray(uris) ||
      !uris.length ||
      uris.length > 8 ||
      !uris.every(callback)
    )
      return bad();
    return json(
      {
        client_id: registerClient(secret, name, uris),
        client_name: name,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        redirect_uris: uris,
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code"],
        response_types: ["code"],
      },
      201,
    );
  }
  return bad();
}
// Public discovery and bearer transport support browser-based clients.
// Consent remains same-origin and never accepts cross-origin credentials.
async function handle(
  req: Request,
  context: { params: Promise<{ operation: string }> },
) {
  const { operation } = await context.params;
  if (operation === "authorize")
    return req.method === "OPTIONS" ? bad() : dispatch(req, context);
  const response =
    req.method === "OPTIONS"
      ? new Response(null, { status: 204 })
      : await dispatch(req, context);
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.headers.set(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID",
  );
  response.headers.set("Access-Control-Expose-Headers", "WWW-Authenticate");
  return response;
}
export { handle as GET, handle as POST, handle as OPTIONS };

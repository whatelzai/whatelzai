import { mcpAccess, mcpGrant } from "@/lib/auth/scopes";
import { mcpOrigin } from "@/lib/mcp-host";
import { isMcpOwner } from "@/lib/auth/mcp-owner";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { auth } from "@/lib/auth/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { ensureUserRow, type AppUser } from "@/lib/users";
import {
  describeGrant,
  openConsent,
  resolveGrant,
  sealConsent,
  summarizeGrant,
  type Consent,
} from "@/lib/auth/oauth-consent";
import { clientName, escapeHtml } from "@/lib/auth/oauth-client";
import { providerLabels } from "@/lib/auth/ai-access";
import { isDocumentId, resolveDocument, callbackMatches } from "@/lib/cimd";

async function resolveName(secret: string, id: string, uri: string) {
  if (!isDocumentId(id)) return clientName(secret, id, uri);
  const doc = await resolveDocument(id);
  return doc && callbackMatches(doc.redirect_uris, uri)
    ? doc.client_name
    : null;
}

function sign(secret: string, payload: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex")
    .slice(0, 32);
}

function page(body: string, status = 200): NextResponse {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Connect to WhatELZ Admin</title>
  <style>
    * { box-sizing: border-box; margin: 0; }
    body { font: 0.9375rem/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #18181b; background: #fafaf9; display: grid; place-items: center; min-height: 100svh; padding: 1rem; }
    main { width: min(100%, 31rem); min-width: 0; background: white; padding: clamp(1.25rem,5vw,2rem); border-radius: 1.25rem; border: 1px solid #e4e4e7; box-shadow: 0 6px 24px #18181b07; overflow-wrap: anywhere; }
    header { display: flex; align-items: center; gap: .65rem; font-weight: 650; margin-bottom: 1.5rem; }
    img { border-radius: .55rem; }
    h1 { font-size: 1.625rem; line-height: 1.2; letter-spacing: -.035em; }
    h2 { font-size: 1rem; margin-bottom: .5rem; }
    p, details { color: #55555e; margin-top: .5rem; font-size: .875rem; }
    details { margin-top: 1rem; }
    select { font: inherit; color: #18181b; margin-top: .5rem; padding: .625rem; background: white; width: 100%; border: 1px solid #d4d4d8; border-radius: .55rem; }
    details ul { margin: .75rem 0; }
    summary { cursor: pointer; }
    bdi { color: #18181b; font-weight: 600; }
    section { margin-top: 1.25rem; padding-top: 1.25rem; border-top: 1px solid #e4e4e7; }
    ul { padding-left: 1.2rem; color: #3f3f46; }
    li + li { margin-top: .375rem; }
    button, .btn, .cancel { display: block; text-align: center; font: inherit; cursor: pointer; color: #18181b; text-decoration: none; }
    button, .btn { width: 100%; background: #facc15; border: 0; border-radius: .75rem; font-weight: 650; padding: .875rem; margin-top: 1.5rem; }
    button:hover, .btn:hover { background: #f5c407; }
    .cancel { padding: .75rem; margin: .25rem 0 -.75rem; color: #52525b; }
    .cancel:hover, summary:hover { text-decoration: underline; }
    :focus-visible { outline: 2px solid #18181b; outline-offset: 3px; }
  </style>
</head>
<body>
  <main>
    <header><img src="/brand/icon.svg" width="34" height="34" alt="" />WhatELZ Admin</header>
    ${body}
  </main>
</body>
</html>`;
  return new NextResponse(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      // Keep Origin on the consent POST without exposing OAuth query parameters.
      "Referrer-Policy": "strict-origin",
    },
  });
}

function signInPage(currentUrl: string): NextResponse {
  const signIn = `/sign-in?redirect_url=${encodeURIComponent(currentUrl)}`;
  return page(`
    <h1>Connect to WhatELZ</h1>
    <p>Sign in with your WhatELZ owner account to review this connection.</p>
    <a class="btn" href="${signIn}">Sign in to continue</a>
  `);
}

function unauthorizedPage(): NextResponse {
  return page(
    `
    <h1>Owner account required</h1>
    <p>Only the verified WhatELZ owner can connect an app.</p>
  `,
    403,
  );
}

function missingConfigPage(): NextResponse {
  return page(
    `<h1>Connection unavailable</h1><p>WhatELZ couldn't load the connection settings. Please try again later.</p>`,
    503,
  );
}

function consentPage(request: Consent, email: string, proof: string) {
  const { client_id, name, redirect_uri, scopes } = request;
  const full = describeGrant(scopes);
  const compact = scopes.length > 7;
  const list = (lines: string[]) =>
    `<ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`;
  const source = isDocumentId(client_id)
    ? `App information from ${escapeHtml(new URL(client_id).hostname)}.`
    : "The app supplied its own name. Check the return address before you approve.";
  return page(`
    <h1>Connect <bdi>${escapeHtml(name)}</bdi>?</h1>
    <p>Signed in as <bdi>${escapeHtml(email)}</bdi></p>
    <p>Returns to <bdi>${escapeHtml(new URL(redirect_uri).host)}</bdi></p>
    <section>
      <h2>What this app can do</h2><p>Workspace access · ${mcpAccess(mcpGrant(scopes, redirect_uri)).workspace}</p>
      ${list(compact ? summarizeGrant(scopes) : full)}
      <details>
        <summary>${compact ? "All permissions and app details" : "App details"}</summary>
        ${compact ? list(full) : ""}
        <p>${source}</p>
        <p><bdi>${escapeHtml(redirect_uri)}</bdi></p>
      </details>
    </section>
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="consent" value="${proof}" />
      <details>
        <summary>Label this connection (optional)</summary>
        <p>If the app uses a different name, choose how it appears in AI access. This only changes the label.</p>
        <select name="provider" aria-label="AI provider" autocomplete="off">
          <option value="">Detect automatically</option>
          ${providerLabels.map((label) => `<option>${escapeHtml(label)}</option>`).join("")}
        </select>
      </details>
      <button type="submit">Authorize</button>
      <a class="cancel" href="/">Cancel</a>
    </form>
  `);
}

async function getOauthCodeSecret(): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from("system_config")
    .select("value")
    .eq("key", "oauth_code_secret")
    .single();
  return data?.value ?? null;
}

async function requireAdmin(): Promise<
  | { ok: true; user: AppUser }
  | { ok: false; reason: "unauthenticated" | "not-admin" }
> {
  const { userId } = await auth();
  if (!userId) return { ok: false, reason: "unauthenticated" };
  const user = await ensureUserRow();
  if (!user || !(await isMcpOwner(user)))
    return { ok: false, reason: "not-admin" };
  return { ok: true, user };
}

export async function GET(req: NextRequest) {
  if (!mcpOrigin(req)) return new Response(null, { status: 404 });
  const u = new URL(req.url);
  const params = {
    redirect_uri: u.searchParams.get("redirect_uri") ?? "",
    state: u.searchParams.get("state") ?? "",
    code_challenge: u.searchParams.get("code_challenge") ?? "",
    code_challenge_method: u.searchParams.get("code_challenge_method") ?? "",
    client_id: u.searchParams.get("client_id") ?? "",
  };

  const gate = await requireAdmin();
  if (!gate.ok) {
    if (gate.reason === "unauthenticated") return signInPage(req.url);
    return unauthorizedPage();
  }

  const secret = await getOauthCodeSecret();
  if (!secret) return missingConfigPage();

  const name = await resolveName(secret, params.client_id, params.redirect_uri);
  if (
    !name ||
    params.code_challenge_method !== "S256" ||
    !/^[\w-]{43}$/.test(params.code_challenge)
  )
    return new NextResponse("Invalid request. Reconnect the app.", {
      status: 400,
    });
  const scopes = mcpAccess(
    mcpGrant(
      resolveGrant(u.searchParams.get("scope") ?? ""),
      params.redirect_uri,
    ),
  ).scopes;
  if (!scopes.length)
    return page(
      `<h1>Can't connect this app</h1>
      <p>The app only requested permissions that WhatELZ can't grant here. Change its access settings and reconnect.</p>
      <a class="cancel" href="/">Cancel</a>`,
      400,
    );
  const request = { ...params, name, scopes };
  return consentPage(
    request,
    gate.user.email,
    sealConsent(secret, gate.user.id, request),
  );
}

export async function POST(req: NextRequest) {
  if (!mcpOrigin(req)) return new Response(null, { status: 404 });
  const gate = await requireAdmin();
  if (!gate.ok) return unauthorizedPage();

  const invalid = () =>
    page(
      `<h1>Reconnect the app</h1>
    <p>This request expired or changed. Start a fresh connection from the app.</p>`,
      400,
    );
  if (req.headers.get("origin") !== mcpOrigin(req)) return invalid();
  const form = await req.formData().catch(() => null);
  const proof = form?.get("consent");
  const provider = form?.get("provider") ?? "";
  if (
    !form ||
    typeof proof !== "string" ||
    form.getAll("consent").length !== 1 ||
    form.getAll("provider").length > 1 ||
    typeof provider !== "string" ||
    (provider !== "" && !providerLabels.includes(provider)) ||
    Array.from(form.keys()).some(
      (key) => key !== "consent" && key !== "provider",
    )
  )
    return invalid();

  const secret = await getOauthCodeSecret();
  if (!secret) return missingConfigPage();
  const request = openConsent(secret, gate.user.id, proof);
  if (!request) return invalid();
  const {
    client_id,
    redirect_uri,
    state,
    code_challenge,
    code_challenge_method,
    scopes,
  } = request;
  if ((await resolveName(secret, client_id, redirect_uri)) !== request.name)
    return invalid();

  const scopesForCode = scopes.join(" ");
  const now = Math.floor(Date.now() / 1000);
  // Include the name shown at consent in the signed grant. Never fetch or
  // trust replacement app metadata supplied during token exchange.
  const scopeSegment = "." + Buffer.from(scopesForCode).toString("base64url");
  const app = Buffer.from(request.name).toString("base64url");
  const label = provider
    ? "." + Buffer.from(provider).toString("base64url")
    : "";
  const payload = `${code_challenge}.${code_challenge_method}.${now}.${gate.user.id}${scopeSegment}.${sign(secret, JSON.stringify([client_id, redirect_uri]))}.${app}${label}`;
  const code = `${Buffer.from(payload).toString("base64url")}.${sign(secret, payload)}`;

  const redirect = new URL(redirect_uri);
  redirect.searchParams.set("code", code);
  if (state) redirect.searchParams.set("state", state);
  return NextResponse.redirect(redirect.toString(), { status: 303 });
}

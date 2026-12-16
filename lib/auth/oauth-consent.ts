import { createHmac, timingSafeEqual } from "node:crypto";
import {
  ALL_SCOPES,
  SAFE_DEFAULT_SCOPES,
  isElevatedScope,
  matchesScope,
} from "./scopes";

// Only grant permissions we can describe. New admin permissions need an
// explicit label here before a client can request them through OAuth.
const actions: Record<string, Record<string, string>> = {
  View: {
    "reels:read": "private Reel source videos and download links",
    "docs:read": "documents",
    "dashboard:read": "dashboard cards",
    "sections:read": "website sections",
    "blog:read": "blog posts",
    "newsletter:read": "newsletters",
    "newsletter:subscribers:read": "subscriber details",
    "services:read": "services",
    "testimonials:read": "testimonials",
    "events:read": "events",
    "hackathons:read": "hackathons",
    "offers:read": "offers",
    "system:read": "system metrics",
    "quiz:read": "quizzes",
    "quiz:manage": "quiz responses",
  },
  Edit: {
    "docs:write": "documents",
    "dashboard:write": "dashboard cards",
    "sections:write": "website sections",
    "blog:write": "blog posts",
    "newsletter:write": "newsletter drafts",
    "services:write": "services",
    "testimonials:write": "testimonials",
    "quiz:manage": "quizzes",
  },
  Delete: {
    "docs:write": "documents",
    "dashboard:write": "dashboard cards",
    "quiz:manage": "quiz items",
  },
  Publish: { "blog:publish": "blog posts" },
  Feature: { "testimonials:feature": "testimonials" },
  Prepare: { "social:prepare": "social posts" },
};

export const consentScopes = ALL_SCOPES.filter(
  (s) =>
    !isElevatedScope(s) && Object.values(actions).some((group) => s in group),
);

export function resolveGrant(raw: string): string[] {
  const requested = raw.trim().split(/\s+/);
  const exact = consentScopes.filter((s) => requested.includes(s));
  if (exact.length) return exact;
  // Omitted scopes use the existing defaults. A wildcard can only select
  // matching defaults, never owner access or an unrelated permission.
  return SAFE_DEFAULT_SCOPES.filter(
    (s) =>
      consentScopes.includes(s) && (!raw.trim() || matchesScope(s, requested)),
  );
}

function describeActions(grant: string[], verb: string) {
  const items = Object.entries(actions[verb])
    .filter(([scope]) => grant.includes(scope))
    .map(([, label]) => label);
  return items.length
    ? [verb + " " + new Intl.ListFormat("en").format(items) + "."]
    : [];
}

export function describeGrant(grant: string[]): string[] {
  return Object.keys(actions).flatMap((verb) => describeActions(grant, verb));
}

// Keep sensitive reads, publishing and deletion visible even when the full
// list of ordinary content permissions is collapsed.
export function summarizeGrant(grant: string[]): string[] {
  const canView = grant.some((s) => s in actions.View);
  const canEdit = grant.some((s) => s in actions.Edit);
  const verb = canView && canEdit ? "View and edit" : canEdit ? "Edit" : "View";
  const sensitive = grant.filter(
    (s) =>
      s === "newsletter:subscribers:read" ||
      s === "reels:read" ||
      s === "quiz:manage",
  );
  return [
    verb + " WhatELZ content.",
    ...describeActions(sensitive, "View"),
    ...describeActions(grant, "Publish"),
    ...describeActions(grant, "Delete"),
  ];
}

export interface Consent {
  client_id: string;
  name: string;
  redirect_uri: string;
  state: string;
  code_challenge: string;
  code_challenge_method: string;
  scopes: string[];
}

// Authenticate exactly the request shown to this owner. Domain separation
// keeps the form signature distinct from authorization codes and DCR IDs.
function mac(secret: string, owner: string, data: string) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["whatelz-consent-v1", owner, data]))
    .digest();
}

export function sealConsent(secret: string, owner: string, request: Consent) {
  const data = Buffer.from(
    JSON.stringify({
      ...request,
      expires: Date.now() + 10 * 60_000,
    }),
  ).toString("base64url");
  return data + "." + mac(secret, owner, data).toString("base64url");
}

export function openConsent(
  secret: string,
  owner: string,
  value: string,
): Consent | null {
  const [data, signature, extra] = value.split(".");
  if (!data || !signature || extra !== undefined) return null;
  const expected = mac(secret, owner, data).toString("base64url");
  const received = Buffer.from(signature);
  if (
    received.length !== expected.length ||
    !timingSafeEqual(received, Buffer.from(expected))
  )
    return null;
  const request: Consent & { expires: number } = JSON.parse(
    Buffer.from(data, "base64url").toString("utf8"),
  );
  if (
    request.expires <= Date.now() ||
    !request.scopes.length ||
    !request.scopes.every((s) => consentScopes.includes(s))
  )
    return null;
  return request;
}

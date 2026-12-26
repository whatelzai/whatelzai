import { canonicalAction, TOOL_SCOPES } from "./mcp-actions";
import { clientHint } from "./auth/ai-access";
import type { AuditEvent } from "./auth/audit";

// Only known names cross the telemetry boundary, including for malformed calls.
// Never copy a raw caller-supplied tool name, metadata, input, output or error.
export function usageAttempt(params: unknown) {
  if (!params || typeof params !== "object") return null;
  const {
    name,
    arguments: args,
    _meta,
  } = params as {
    name?: unknown;
    arguments?: { action?: unknown; audit?: unknown };
    _meta?: Record<string, unknown>;
  };
  const wrapped = name === "read" || name === "write";
  const requested = wrapped ? args?.action : name;
  if (typeof requested !== "string") return null;
  const action = canonicalAction(requested);
  const discovery = action === "discover" || action === "describe_tools";
  if (!discovery && !Object.hasOwn(TOOL_SCOPES, action)) return null;
  return {
    action,
    audit:
      discovery ||
      (wrapped && args?.audit === true) ||
      _meta?.["whatelz.ai/purpose"] === "audit",
  };
}

export function actionSucceeded(value: unknown) {
  if (!value || typeof value !== "object") return true;
  const result = value as Record<string, unknown>;
  return (
    !result.error &&
    result.ok !== false &&
    result.success !== false &&
    result.isError !== true
  );
}

export function usageEvent(
  token: { id: string; user_id: string },
  attempt: NonNullable<ReturnType<typeof usageAttempt>>,
  userAgent: string | null,
  ok: boolean,
  ms: number,
): AuditEvent {
  return {
    actorType: "user",
    actorId: token.user_id,
    tokenId: token.id,
    action: attempt.action,
    resourceType: "mcp_usage",
    payload: {
      ok,
      ms: Math.max(0, Math.round(ms)),
      audit: attempt.audit,
      client: clientHint(userAgent),
    },
  };
}

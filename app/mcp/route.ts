import { listReelClips } from "@/lib/reel-bank";
import { compactTools, resolveCall } from "@/lib/mcp-compact";
import { mcpOrigin } from "@/lib/mcp-host";
import { preparePost, publishPost } from "@/lib/social/publish";
import { after, NextRequest, NextResponse } from "next/server";
import { clientHint } from "@/lib/auth/ai-access";
import { findActiveToken, touchTokenUsage } from "@/lib/auth/tokens";
import { matchesScope } from "@/lib/auth/scopes";
import { recordAudit } from "@/lib/auth/audit";
import { checkTokenRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  listDocs,
  listSections,
  readSection,
  readDoc,
  createSection,
  appendSection,
  patchSection,
  renameSection,
  moveSection,
  deleteSection,
  listRecentChanges,
  trashDoc,
  restoreDoc,
  deleteDoc,
  VALID_SLUGS,
} from "@/lib/website-docs";
import {
  listDashboardCards,
  upsertDashboardCard,
  deleteDashboardCard,
} from "@/lib/dashboard-cards";
import {
  listPublicTestimonials,
  getTestimonial,
  setTestimonialHeadline,
  setTestimonialFeatured,
  setTestimonialKeywords,
  getAggregateKeywords,
} from "@/lib/testimonials";

import { listHackathons } from "@/lib/hackathons";
import { listServiceEvents } from "@/lib/service-events";
import {
  listLandingSections,
  getLandingSection,
  upsertLandingSection,
} from "@/lib/landing-content";
import { getSelfMetrics } from "@/lib/cockpit-self";
import { fetchRemoteWidgets } from "@/lib/cockpit";
import { publicQuote, destinations } from "@/lib/nm-mcp";
import {
  communityOverview,
  writeReport,
  readReports,
} from "@/lib/nm-mcp-server";
function activeSection(key: unknown) {
  if (key !== "provocation" && key !== "pov" && key !== "track_record")
    throw Error("Unknown section");
  return key;
}
type ToolArgs = Record<string, unknown>;

const TOOLS: Record<
  string,
  (args: ToolArgs, owner: string) => Promise<unknown>
> = {
  "reels.list_clips": (args, owner) => listReelClips(owner, args),
  social_prepare_post: (args, owner) => preparePost(owner, args),
  social_publish_post: (args, owner) => publishPost(owner, args),
  list_docs: async () => listDocs(),
  list_sections: (a) =>
    listSections(a.doc_slug as (typeof VALID_SLUGS)[number]),
  read_section: (a) =>
    readSection(
      a.doc_slug as (typeof VALID_SLUGS)[number],
      a.heading as string,
    ),
  read_doc: (a) => readDoc(a.doc_slug as (typeof VALID_SLUGS)[number]),
  create_section: (a) =>
    createSection(
      a.doc_slug as (typeof VALID_SLUGS)[number],
      a.heading as string,
      a.content as string,
      a.position as number | undefined,
    ),
  append_section: (a) =>
    appendSection(
      a.doc_slug as (typeof VALID_SLUGS)[number],
      a.heading as string,
      a.content as string,
      (a.create_if_missing as boolean | undefined) ?? true,
    ),
  patch_section: (a) =>
    patchSection(
      a.doc_slug as (typeof VALID_SLUGS)[number],
      a.heading as string,
      a.content as string,
      a.expected_version as number,
      a.captured_by as string | undefined,
    ),
  rename_section: (a) =>
    renameSection(
      a.doc_slug as (typeof VALID_SLUGS)[number],
      a.heading as string,
      a.new_heading as string,
      a.expected_version as number,
    ),
  move_section: (a) =>
    moveSection(
      a.doc_slug as (typeof VALID_SLUGS)[number],
      a.heading as string,
      a.new_position as number,
      a.expected_version as number,
    ),
  delete_section: (a) =>
    deleteSection(
      a.doc_slug as (typeof VALID_SLUGS)[number],
      a.heading as string,
      a.expected_version as number,
    ),
  list_recent_changes: (a) =>
    listRecentChanges(
      a.doc_slug as (typeof VALID_SLUGS)[number] | undefined,
      (a.limit as number | undefined) ?? 20,
    ),

  // Doc-level lifecycle (SPRINT-105). trash → hides doc from all reads;
  // restore → brings it back; delete → hard removal, requires confirm=true.
  trash_doc: (a) => trashDoc(a.doc_slug as (typeof VALID_SLUGS)[number]),
  restore_doc: (a) => restoreDoc(a.doc_slug as (typeof VALID_SLUGS)[number]),
  delete_doc: (a) =>
    deleteDoc(
      a.doc_slug as (typeof VALID_SLUGS)[number],
      (a.confirm as boolean | undefined) ?? false,
    ),

  // Dashboard cards — briefing write-back surface for Claude Schedule runs.
  // Pure data verbs: server never generates body_markdown. Claude in the
  // client produces the body; this just persists + reads.
  "dashboard.list_cards": async () => listDashboardCards(),
  "dashboard.upsert_card": (a) =>
    upsertDashboardCard({
      key: a.key as string,
      title: a.title as string,
      body_markdown: a.body_markdown as string,
      meta: a.meta as Record<string, unknown> | undefined,
      source: a.source as string | undefined,
      expected_cadence_hours: a.expected_cadence_hours as number | undefined,
    }),
  "dashboard.delete_card": (a) => deleteDashboardCard(a.key as string),

  // Testimonials — pure-data reads. Server never summarises or drafts.
  "testimonials.list_public": async () => listPublicTestimonials(),
  "testimonials.list_all": async () => listPublicTestimonials(),
  "testimonials.get": (a) => getTestimonial(a.id as string),
  "testimonials.set_headline": (a) =>
    setTestimonialHeadline(a.id as string, a.headline as string),
  "testimonials.set_featured": (a) =>
    setTestimonialFeatured(a.id as string, a.featured as boolean),
  "testimonials.set_keywords": (a) =>
    setTestimonialKeywords(a.id as string, a.keywords as string[]),
  "testimonials.aggregate_keywords": (a) =>
    getAggregateKeywords((a.limit as number | undefined) ?? 5),

  "landing.list_sections": async () =>
    (await listLandingSections()).filter((r) => r.key !== "training_offer"),
  "landing.get_section": (a) => getLandingSection(activeSection(a.key)),
  "landing.update_section": async (a) => {
    await upsertLandingSection(activeSection(a.key), a.body);
    return { ok: true };
  },

  "hackathons.list": async (a) =>
    listHackathons((a.published_only as boolean | undefined) ?? true),
  "service_events.list": async () => listServiceEvents(),

  // Newsletter — What ELZ This Week? Compose, send, log distributions.
  // Command Center snapshot — same data the /admin/command-center page renders.
  // scope: 'self' (default) returns whatelz.ai only. 'all' includes EMDEE
  // owner metrics using the server-side token.
  "system.metrics": async (a) => {
    const scope = (a.scope as string | undefined) ?? "self";
    if (scope === "self") {
      return { whatelz: await getSelfMetrics() };
    }
    const [self, remote] = await Promise.all([
      getSelfMetrics(),
      fetchRemoteWidgets(),
    ]);
    return {
      whatelz: self,
      emdee: remote.emdee,
    };
  },

  "community.overview": async () => communityOverview(),
  "reports.create": async (a) => writeReport(a),
  "reports.list": async () => readReports(),
  describe_tools: async () => ({ tools: TOOL_SCHEMAS }),
};

const TOOL_SCHEMAS = [
  {
    name: "community.overview",
    description:
      "Community calendar in Singapore time, registration and check-in totals, plus aggregate event feedback. Never invite to unverified or closed sessions. Null means unavailable or suppressed.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "reports.create",
    description:
      "Save a new private NM Business report for the owner. Never include personal identifiers. Does not publish, edit or delete.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "body_markdown"],
      properties: {
        title: { type: "string", maxLength: 160 },
        body_markdown: { type: "string", maxLength: 16000 },
      },
    },
  },
  {
    name: "reports.list",
    description: "Read the latest 20 NM Business reports only.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },

  {
    name: "reels.list_clips",
    description:
      "List the latest private @elz.ming source videos by slot for a Monday week start. Download URLs expire in 10 minutes. Keep them private.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["week"],
      properties: {
        week: {
          type: "string",
          format: "date",
          description: "Monday, YYYY-MM-DD (Singapore).",
        },
      },
    },
  },
  {
    name: "social_prepare_post",
    description:
      "Prepare a destination-specific post for owner review. Unlinked Threads destinations and Xiaohongshu return manual drafts.",
    inputSchema: {
      type: "object",
      required: ["destination", "text"],
      properties: {
        destination: {
          type: "string",
          enum: [...destinations],
        },
        text: { type: "string" },
        imageUrl: {
          type: "string",
          description: "Public JPEG URL, required for Instagram.",
        },
      },
    },
  },
  {
    name: "social_publish_post",
    description:
      "Publish the exact prepared post after the owner approves the destination and content. Retry only with the same ticket.",
    inputSchema: {
      type: "object",
      required: ["ticket"],
      properties: { ticket: { type: "string" } },
    },
  },
  {
    name: "list_docs",
    description:
      "List the 6 Whatelz doc slugs with their current section count and most recent updated_at.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_sections",
    description:
      "List headings, positions, versions, content previews for a doc",
    inputSchema: {
      type: "object",
      required: ["doc_slug"],
      properties: { doc_slug: { type: "string", enum: VALID_SLUGS } },
    },
  },
  {
    name: "read_section",
    description:
      "Read a section's full content + version. Store the version for patch_section.",
    inputSchema: {
      type: "object",
      required: ["doc_slug", "heading"],
      properties: {
        doc_slug: { type: "string", enum: VALID_SLUGS },
        heading: { type: "string" },
      },
    },
  },
  {
    name: "read_doc",
    description: "Read the entire doc as one assembled markdown blob",
    inputSchema: {
      type: "object",
      required: ["doc_slug"],
      properties: { doc_slug: { type: "string", enum: VALID_SLUGS } },
    },
  },
  {
    name: "create_section",
    description: "Create a new section. Fails on duplicate heading.",
    inputSchema: {
      type: "object",
      required: ["doc_slug", "heading", "content"],
      properties: {
        doc_slug: { type: "string", enum: VALID_SLUGS },
        heading: { type: "string" },
        content: { type: "string" },
        position: { type: "integer", minimum: 0 },
      },
    },
  },
  {
    name: "append_section",
    description: "Append markdown to a section; creates it if missing.",
    inputSchema: {
      type: "object",
      required: ["doc_slug", "heading", "content"],
      properties: {
        doc_slug: { type: "string", enum: VALID_SLUGS },
        heading: { type: "string" },
        content: { type: "string" },
        create_if_missing: { type: "boolean", default: true },
      },
    },
  },
  {
    name: "patch_section",
    description: "Replace a section's content. Requires expected_version.",
    inputSchema: {
      type: "object",
      required: ["doc_slug", "heading", "content", "expected_version"],
      properties: {
        doc_slug: { type: "string", enum: VALID_SLUGS },
        heading: { type: "string" },
        content: { type: "string" },
        expected_version: { type: "integer", minimum: 1 },
      },
    },
  },
  {
    name: "rename_section",
    description:
      "Rename a section. Requires expected_version. Fails on duplicate heading.",
    inputSchema: {
      type: "object",
      required: ["doc_slug", "heading", "new_heading", "expected_version"],
      properties: {
        doc_slug: { type: "string", enum: VALID_SLUGS },
        heading: { type: "string" },
        new_heading: { type: "string" },
        expected_version: { type: "integer", minimum: 1 },
      },
    },
  },
  {
    name: "move_section",
    description:
      "Reorder a section. Insert-at-N semantics. Requires expected_version.",
    inputSchema: {
      type: "object",
      required: ["doc_slug", "heading", "new_position", "expected_version"],
      properties: {
        doc_slug: { type: "string", enum: VALID_SLUGS },
        heading: { type: "string" },
        new_position: { type: "integer", minimum: 0 },
        expected_version: { type: "integer", minimum: 1 },
      },
    },
  },
  {
    name: "delete_section",
    description:
      "Soft-delete a section. Row + history preserved. Requires expected_version.",
    inputSchema: {
      type: "object",
      required: ["doc_slug", "heading", "expected_version"],
      properties: {
        doc_slug: { type: "string", enum: VALID_SLUGS },
        heading: { type: "string" },
        expected_version: { type: "integer", minimum: 1 },
      },
    },
  },
  {
    name: "list_recent_changes",
    description: "See what was edited recently across all docs.",
    inputSchema: {
      type: "object",
      properties: {
        doc_slug: { type: "string", enum: VALID_SLUGS },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      },
    },
  },
  {
    name: "trash_doc",
    description:
      "Soft-hide a whole doc by setting trashed_at on every is_current section. Idempotent. Doc disappears from list_docs / read_doc / read_section / list_sections. Restore with restore_doc.",
    inputSchema: {
      type: "object",
      required: ["doc_slug"],
      properties: { doc_slug: { type: "string", enum: VALID_SLUGS } },
    },
  },
  {
    name: "restore_doc",
    description:
      "Clear trashed_at on a previously trashed doc — sections reappear.",
    inputSchema: {
      type: "object",
      required: ["doc_slug"],
      properties: { doc_slug: { type: "string", enum: VALID_SLUGS } },
    },
  },
  {
    name: "delete_doc",
    description:
      "Hard-delete every section (current + historical) of a doc plus its version history. Requires confirm=true — refuses otherwise. Irreversible. Prefer trash_doc unless truly destroying.",
    inputSchema: {
      type: "object",
      required: ["doc_slug", "confirm"],
      properties: {
        doc_slug: { type: "string", enum: VALID_SLUGS },
        confirm: { type: "boolean" },
      },
    },
  },
  {
    name: "dashboard.list_cards",
    description:
      "List all dashboard briefing cards, most recently updated first. Read-only.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dashboard.upsert_card",
    description:
      "Write or overwrite a briefing card by key. Body markdown is produced by Claude in the client; this verb never generates content — it only persists what it receives. Set expected_cadence_hours so the UI can flag the card stale if the next update doesn't arrive on time.",
    inputSchema: {
      type: "object",
      required: ["key", "title", "body_markdown"],
      properties: {
        key: {
          type: "string",
          description:
            "Stable identifier, e.g. 'morning-briefing' or 'emdee-dau'. Upserts overwrite.",
        },
        title: { type: "string" },
        body_markdown: {
          type: "string",
          description: "Markdown body. Rendered on /admin.",
        },
        meta: {
          type: "object",
          description: "Free-form structured payload. Opaque to the UI.",
        },
        source: {
          type: "string",
          description:
            "Which agent/schedule wrote this card. Helps trace bad briefings.",
        },
        expected_cadence_hours: {
          type: "integer",
          minimum: 1,
          description:
            "Cadence the writer promises. UI flags stale when now() > updated_at + this. Omit for cards that don't have a cadence.",
        },
      },
    },
  },
  {
    name: "dashboard.delete_card",
    description:
      "Prune a briefing card by key. Returns { deleted: boolean } — false if no card matched. Use to kill experiments that aren't earning their spot on /admin.",
    inputSchema: {
      type: "object",
      required: ["key"],
      properties: {
        key: {
          type: "string",
          description: "Stable identifier of the card to remove.",
        },
      },
    },
  },
  {
    name: "testimonials.list_public",
    description:
      "Read all published + approved testimonials (the ones live on the site). Returns public quotes and keywords without contact or moderation data.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "testimonials.list_all",
    description:
      "Compatibility alias for published, approved testimonial excerpts.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "testimonials.get",
    description:
      "Read one testimonial by id — only public, approved excerpts are returned.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: { id: { type: "string" } },
    },
  },
  {
    name: "testimonials.set_headline",
    description:
      "Persist a one-liner editorial headline for a testimonial. Displayed as the card title on /testimonials. Never rewrites the raw quote or quote_answers — distill their voice, don't fabricate. Refuses rows with status='incomplete' (those have live email tokens tied to the raw prefill).",
    inputSchema: {
      type: "object",
      required: ["id", "headline"],
      properties: {
        id: { type: "string" },
        headline: {
          type: "string",
          description:
            "Short summary, ideally 40-80 chars. Pass empty string to clear.",
        },
      },
    },
  },
  {
    name: "testimonials.set_featured",
    description:
      "Toggle whether a testimonial appears on the homepage marquee. Unfeatured rows still appear on /testimonials — only the homepage set shrinks. Use for editorial curation. Refuses rows with status='incomplete'.",
    inputSchema: {
      type: "object",
      required: ["id", "featured"],
      properties: {
        id: { type: "string" },
        featured: { type: "boolean" },
      },
    },
  },
  {
    name: "testimonials.set_keywords",
    description:
      "Curate the keyword tags (character / capability / impact) for one testimonial. Displayed as pill tags on the individual testimonial page, aggregated across published rows for the /testimonials header. Stopwords to avoid: 'AI', 'Edmund', framing verbs ('work', 'workshop', 'session', 'training', 'mentor'), filler adjectives ('great', 'nice', 'good'). Keep: character traits ('perseverance', 'curious', 'patient'), capabilities ('teaches', 'ships', 'AI-native'), impact ('clarity', 'confidence', 'momentum'). Aim for 3-5 keywords per testimonial. Refuses rows with status='incomplete'.",
    inputSchema: {
      type: "object",
      required: ["id", "keywords"],
      properties: {
        id: { type: "string" },
        keywords: {
          type: "array",
          items: { type: "string" },
          minItems: 0,
          maxItems: 10,
        },
      },
    },
  },
  {
    name: "testimonials.aggregate_keywords",
    description:
      "Return the most-frequent keywords across all published testimonials. Powers the /testimonials header 'words people use most about Edmund' display. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 20, default: 5 },
      },
    },
  },
  {
    name: "landing.list_sections",
    description:
      "List every landing_content row (homepage section keys + current bodies + published state). Section keys today: 'provocation', 'pov', 'track_record'.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "landing.get_section",
    description:
      "Read one landing_content section by key — returns the current DB body regardless of published state (for editing).",
    inputSchema: {
      type: "object",
      required: ["key"],
      properties: {
        key: {
          type: "string",
          enum: ["provocation", "pov", "track_record"],
        },
      },
    },
  },
  {
    name: "landing.update_section",
    description:
      "Upsert the JSON body for a landing_content section. Pass the full new body — this is a replace, not a merge. Use `landing.get_section` first to see the current shape.",
    inputSchema: {
      type: "object",
      required: ["key", "body"],
      properties: {
        key: {
          type: "string",
          enum: ["provocation", "pov", "track_record"],
        },
        body: {
          type: "object",
          description:
            "Full section body — see each section's TS interface in lib/landing-content.ts",
        },
      },
    },
  },
  {
    name: "hackathons.list",
    description:
      "Read hackathons. By default only published rows. Use for building briefings about competition activity.",
    inputSchema: {
      type: "object",
      properties: {
        published_only: {
          type: "boolean",
          default: true,
          description: "If false, include unpublished/draft hackathons.",
        },
      },
    },
  },
  {
    name: "service_events.list",
    description:
      "Read the training / mentorship / hackathon events that testimonials can attribute to. Read-only.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "system.metrics",
    description:
      "Overview snapshot — same data the /admin/command-center page renders. Pass scope='self' (default) for whatelz.ai only, or scope='all' to include EMDEE owner metrics (returns { whatelz, emdee }; the remote widget carries status 'available' | 'pending' | 'error').",
    inputSchema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["self", "all"], default: "self" },
      },
    },
  },
  {
    name: "describe_tools",
    description:
      "Return the full tool catalogue (same shape as tools/list, plus descriptions) for callers without MCP introspection.",
    inputSchema: { type: "object", properties: {} },
  },
];

// Per-verb scope mapping. Every write verb requires a resource:write scope;
// every read verb requires a resource:read scope. Wildcards (`blog:*`, `*`)
// satisfy narrower scopes. `initialize`, `tools/list`, and `describe_tools`
// are introspection-only and require only a valid (any-scope) token.
const TOOL_SCOPES: Record<string, string> = {
  "community.overview": "events:read",
  "reports.list": "reports:read",
  "reports.create": "reports:write",
  "reels.list_clips": "reels:read",
  social_prepare_post: "social:prepare",
  social_publish_post: "social:publish",
  // website-docs
  list_docs: "docs:read",
  list_sections: "docs:read",
  read_section: "docs:read",
  read_doc: "docs:read",
  list_recent_changes: "docs:read",
  create_section: "docs:write",
  append_section: "docs:write",
  patch_section: "docs:write",
  rename_section: "docs:write",
  move_section: "docs:write",
  delete_section: "docs:write",
  trash_doc: "docs:write",
  restore_doc: "docs:write",
  delete_doc: "docs:write",
  // dashboard
  "dashboard.list_cards": "dashboard:read",
  "dashboard.upsert_card": "dashboard:write",
  "dashboard.delete_card": "dashboard:write",
  // testimonials
  "testimonials.list_public": "testimonials:read",
  "testimonials.list_all": "testimonials:read",
  "testimonials.get": "testimonials:read",
  "testimonials.aggregate_keywords": "testimonials:read",
  "testimonials.set_headline": "testimonials:write",
  "testimonials.set_keywords": "testimonials:write",
  "testimonials.set_featured": "testimonials:feature",
  // services
  // landing sections
  "landing.list_sections": "sections:read",
  "landing.get_section": "sections:read",
  "landing.update_section": "sections:write",
  // read-only surfaces
  "hackathons.list": "hackathons:read",
  "service_events.list": "events:read",
  // newsletter
  // command center
  "system.metrics": "system:read",
  // quiz
};

// Verbs whose success we push to audit_log. Reads are omitted — audit is
// meant for "who changed what" not "who read what."
const WRITE_VERBS = new Set([
  "reports.create",
  "social_prepare_post",
  "social_publish_post",
  "create_section",
  "append_section",
  "patch_section",
  "rename_section",
  "move_section",
  "delete_section",
  "trash_doc",
  "restore_doc",
  "delete_doc",
  "dashboard.upsert_card",
  "dashboard.delete_card",
  "testimonials.set_headline",
  "testimonials.set_keywords",
  "testimonials.set_featured",
  "landing.update_section",
]);

function unauthorized(req: NextRequest, message: string) {
  const resourceMetadata = `${mcpOrigin(req)}/.well-known/oauth-protected-resource/mcp`;
  return NextResponse.json(
    { jsonrpc: "2.0", error: { code: -32001, message } },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": `Bearer realm="whatelz-mcp", resource_metadata="${resourceMetadata}"`,
      },
    },
  );
}

export async function POST(req: NextRequest) {
  if (!mcpOrigin(req)) return new Response(null, { status: 404 });
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(\S+)$/.exec(authHeader);
  if (!bearer) return unauthorized(req, "missing_bearer_token");

  const token = await findActiveToken(bearer[1], "mcp");
  if (!token) return unauthorized(req, "invalid_token");

  const ip = getClientIp(req);
  const userAgent = req.headers.get("user-agent");
  const limit = checkTokenRateLimit(token.id, ip, token.rate_limit_tier);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32005,
          message: "rate_limited",
          data: { reset_at: new Date(limit.resetMs).toISOString() },
        },
      },
      { status: 429 },
    );
  }

  after(() => touchTokenUsage(token.id));

  const body = await req.json().catch(() => null);
  if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: body?.id ?? null,
        error: { code: -32600, message: "Invalid Request" },
      },
      { status: 400 },
    );
  }

  const { id, method, params } = body;

  try {
    if (method === "initialize") {
      const app = clientHint(params?.clientInfo?.name);
      if (app)
        after(() =>
          recordAudit({
            tokenId: token.id,
            actorType: "token",
            actorId: token.id,
            action: "mcp:client",
            payload: { app },
          }),
        );
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "whatelz", version: "1.1.0" },
        },
      });
    }

    if (method === "tools/list") {
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { tools: compactTools },
      });
    }

    if (method === "tools/call") {
      const resolved = resolveCall(
        params,
        TOOL_SCHEMAS,
        WRITE_VERBS,
        (action) =>
          Object.hasOwn(TOOL_SCOPES, action) &&
          matchesScope(TOOL_SCOPES[action], token.scopes),
      );
      if ("error" in resolved)
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: resolved.error },
        });
      if ("value" in resolved)
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(resolved.value) }],
          },
        });
      const { name, args } = resolved;
      const handler = TOOLS[name];
      if (
        !Object.hasOwn(TOOLS, name) ||
        !handler ||
        (name !== "describe_tools" && !Object.hasOwn(TOOL_SCOPES, name))
      ) {
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Tool not found: ${name}` },
        });
      }

      // Scope check. `describe_tools` is introspection-only — any active
      // token can hit it; everything else requires the mapped scope.
      const requiredScope = TOOL_SCOPES[name];
      if (requiredScope && !matchesScope(requiredScope, token.scopes)) {
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          error: {
            code: -32001,
            message: `missing_scope:${requiredScope}`,
          },
        });
      }

      let result =
        name === "describe_tools"
          ? {
              tools: TOOL_SCHEMAS.filter(
                (t) =>
                  t.name === "describe_tools" ||
                  (Object.hasOwn(TOOL_SCOPES, t.name) &&
                    matchesScope(TOOL_SCOPES[t.name], token.scopes)),
              ),
            }
          : await handler(args, token.user_id);

      if (
        name.startsWith("testimonials.") &&
        name !== "testimonials.aggregate_keywords"
      ) {
        result = Array.isArray(result)
          ? result.map(publicQuote).filter(Boolean)
          : publicQuote(result);
      }
      if (WRITE_VERBS.has(name)) {
        void recordAudit({
          tokenId: token.id,
          actorType: "token",
          actorId: token.id,
          action: name,
          resourceType: "mcp_verb",
          resourceId: name,
          ip,
          userAgent,
        });
      }

      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(result) }],
        },
      });
    }

    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Internal error";
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32603, message },
    });
  }
}

export async function OPTIONS(req: Request) {
  if (!mcpOrigin(req)) return new Response(null, { status: 404 });
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, Mcp-Session-Id",
    },
  });
}

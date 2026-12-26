import { canonicalAction } from "./mcp-actions";
type Args = Record<string, unknown>;
type Tool = { name: string; description: string; inputSchema: object };
const object = (v: unknown): v is Args =>
  !!v && typeof v === "object" && !Array.isArray(v);
const action = { type: "string" };
const invoke = {
  type: "object",
  additionalProperties: false,
  required: ["action", "arguments"],
  properties: {
    action,
    arguments: { type: "object" },
    audit: { type: "boolean" },
  },
};
export const compactTools = [
  {
    name: "discover",
    description: "List, search or inspect actions.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", maxLength: 500 },
        group: { type: "string", enum: ["read", "write"] },
        action,
        limit: { type: "integer", minimum: 1, maximum: 8 },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "read",
    description: "Read. Set audit=true for audits.",
    inputSchema: invoke,
    annotations: { readOnlyHint: true },
  },
  {
    name: "write",
    description:
      "Confirm before deleting, sending or publishing. Set audit=true for audits.",
    inputSchema: invoke,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: true,
    },
  },
];
export function resolveCall(
  params: unknown,
  tools: Tool[],
  writes: Set<string>,
  allowed: (name: string) => boolean,
):
  | { name: string; args: Args; alias?: string }
  | { value: unknown }
  | { error: string } {
  const invalid = {
    error: "Invalid tool or arguments. Use discover for available actions.",
  };
  if (!object(params) || typeof params.name !== "string") return invalid;
  const { name, arguments: args = {} } = params;
  if (!object(args)) return invalid;
  const group = (tool: Tool) => (writes.has(tool.name) ? "write" : "read");
  if (name === "discover") {
    const { query, action, limit, group: filter } = args;
    if (
      Object.keys(args).some(
        (k) => !["query", "action", "limit", "group"].includes(k),
      ) ||
      (filter !== undefined && filter !== "read" && filter !== "write") ||
      (limit !== undefined &&
        (query === undefined ||
          typeof limit !== "number" ||
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > 8))
    )
      return invalid;
    const available = tools.filter(
      (t) =>
        t.name !== "describe_tools" &&
        allowed(t.name) &&
        (!filter || group(t) === filter),
    );
    if (action !== undefined) {
      const tool = available.find((t) => t.name === action);
      if (!tool || query !== undefined) return invalid;
      return {
        value: {
          action,
          group: group(tool),
          description: tool.description,
          inputSchema: tool.inputSchema,
        },
      };
    }
    if (query === undefined)
      return {
        value: {
          read: available.filter((t) => !writes.has(t.name)).map((t) => t.name),
          write: available.filter((t) => writes.has(t.name)).map((t) => t.name),
        },
      };
    if (typeof query !== "string" || query.length > 500) return invalid;
    const words = query.toLowerCase().match(/[a-z0-9]+/g);
    if (!words) return invalid;
    const matches = available
      .map((t) => ({
        t,
        score: words.reduce(
          (sum, w) =>
            sum +
            (t.name.includes(w)
              ? 3
              : t.description.toLowerCase().includes(w)
                ? 1
                : 0),
          0,
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, Number(limit ?? 5))
      .map(({ t }) => ({
        action: t.name,
        group: group(t),
        description: t.description,
      }));
    return { value: { matches } };
  }
  // Accept legacy action names on compact and direct calls only. An alias
  // cannot switch to another operation by changing its argument shape.
  const wrapped = name === "read" || name === "write";
  const action = wrapped ? args.action : name;
  const input = wrapped ? args.arguments : args;
  if (typeof action !== "string" || !object(input)) return invalid;
  const canonical = canonicalAction(action);
  const tool = tools.find((t) => t.name === canonical);
  if (
    !tool ||
    (wrapped &&
      (canonical === "describe_tools" ||
        group(tool) !== name ||
        (args.audit !== undefined && typeof args.audit !== "boolean") ||
        Object.keys(args).some(
          (k) => k !== "action" && k !== "arguments" && k !== "audit",
        )))
  )
    return invalid;
  if (canonical === action) return { name: canonical, args: input };

  const requiredField: Record<string, string> = {
    patch_section: "content",
    rename_section: "new_heading",
    move_section: "new_position",
    "testimonials.get": "id",
    "testimonials.set_headline": "headline",
    "testimonials.set_featured": "featured",
    "testimonials.set_keywords": "keywords",
  };
  if (requiredField[action] && !Object.hasOwn(input, requiredField[action]))
    return invalid;
  if (canonical === "set_doc_status") {
    if (Object.hasOwn(input, "status")) return invalid;
    return {
      name: canonical,
      alias: action,
      args: { ...input, status: action === "trash_doc" ? "trashed" : "active" },
    };
  }
  return { name: canonical, alias: action, args: input };
}

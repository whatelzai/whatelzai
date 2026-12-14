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
    arguments: { type: "object", additionalProperties: true },
  },
};
export const compactTools = [
  {
    name: "discover",
    description:
      "Find Whatelz actions by query or group. Supply action for its exact schema, or omit all fields for names.",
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
    description: "Run a Whatelz read action with the arguments from discover.",
    inputSchema: invoke,
    annotations: { readOnlyHint: true },
  },
  {
    name: "write",
    description:
      "Run a Whatelz mutation with the arguments from discover. Confirm the target before deleting, sending or publishing.",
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
): { name: string; args: Args } | { value: unknown } | { error: string } {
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
  if (name === "read" || name === "write") {
    const tool = tools.find((t) => t.name === args.action);
    if (
      !tool ||
      tool.name === "describe_tools" ||
      group(tool) !== name ||
      !object(args.arguments) ||
      Object.keys(args).some((k) => k !== "action" && k !== "arguments")
    )
      return invalid;
    return { name: tool.name, args: args.arguments };
  }
  // Direct calls remain available for existing CLI versions.
  return tools.some((t) => t.name === name) ? { name, args } : invalid;
}

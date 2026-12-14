import { NextResponse } from "next/server";

export { mcpOrigin as baseUrl } from "./mcp-host";
export function jsonWithCors(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Access-Control-Allow-Origin": "*" },
  });
}

import { serveDriveDelivery } from "@/lib/studio/drive-delivery";
export const maxDuration = 180;
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const response = await serveDriveDelivery(req, (await context.params).id);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "private, no-store");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}

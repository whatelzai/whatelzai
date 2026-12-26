import { requireAssignedUser } from "@/lib/app-access";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
async function disconnect() {
  "use server";
  const user = await requireAssignedUser();
  const { error } = await db
    .from("weos_mcp_grants")
    .delete()
    .eq("user_id", user.id);
  if (error) throw Error("Unable to disconnect");
  revalidatePath("/profile");
}
export async function DisconnectMcp() {
  const user = await requireAssignedUser();
  const { data, error } = await db
    .from("weos_mcp_grants")
    .select("expires_at")
    .eq("user_id", user.id)
    .gt("expires_at", new Date().toISOString())
    .limit(1);
  if (error) return null;
  return (
    <details className="border-t border-zinc-100 pt-5 text-sm">
      <summary className="cursor-pointer font-semibold">
        ChatGPT {data.length ? "· Connected" : ""}
      </summary>
      <p className="mt-3 text-zinc-600">
        Add this MCP URL in ChatGPT for read-only access to your weOS workspace.
      </p>
      <code className="block my-3 select-all break-all">
        https://app.whatelz.ai/mcp
      </code>
      {!!data.length && (
        <form action={disconnect}>
          <button className="min-h-11 text-red-700">
            Disconnect all my ChatGPT sessions
          </button>
        </form>
      )}
    </details>
  );
}

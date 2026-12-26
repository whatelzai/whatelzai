import { requireAssignedUser } from "@/lib/app-access";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
async function disconnect(client: string | null) {
  "use server";
  const user = await requireAssignedUser();
  let query = db.from("weos_mcp_grants").delete().eq("user_id", user.id);
  if (client !== null) query = query.eq("client_id", client);
  const { error } = await query;
  if (error) throw Error("Unable to disconnect");
  revalidatePath("/profile");
}
export async function DisconnectMcp() {
  const user = await requireAssignedUser();
  const { data, error } = await db
    .from("weos_mcp_grants")
    .select("client_id,redirect_uri,expires_at,access_scope")
    .eq("user_id", user.id)
    .gt("expires_at", new Date().toISOString())
    .order("expires_at", { ascending: true });
  if (error) return null;
  const clients = new Map(data.map((row) => [row.client_id, row]));
  return (
    <details className="border-t border-zinc-100 pt-5 text-sm">
      <summary className="cursor-pointer font-semibold">
        AI connections {clients.size ? "· " + clients.size : ""}
      </summary>
      <p className="mt-3 text-zinc-600">
        Add this URL in ChatGPT or Muse, then tap Connect.
      </p>
      <code className="block my-3 select-all break-all">
        https://app.whatelz.ai/mcp
      </code>
      {Array.from(clients, ([id, row]) => (
        <form
          key={id}
          action={disconnect.bind(null, id)}
          className="flex items-center justify-between gap-2 border-t py-2"
        >
          <div className="break-all">
            {new URL(row.redirect_uri).host}
            <p className="text-xs text-zinc-500">
              {row.access_scope === "weos.full" ? "Beacon" : "Read only"} ·
              Expires {row.expires_at.slice(0, 10)} UTC
            </p>
          </div>
          <button className="min-h-11 text-red-700">Disconnect</button>
        </form>
      ))}
      {clients.size > 1 && (
        <form action={disconnect.bind(null, null)}>
          <button className="min-h-11 text-red-700">
            Disconnect all AI clients
          </button>
        </form>
      )}
    </details>
  );
}

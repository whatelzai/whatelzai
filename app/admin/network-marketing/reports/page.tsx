import { dailyOwner } from "@/lib/daily/server";
import { readReports } from "@/lib/nm-mcp-server";
export const dynamic = "force-dynamic";
export default async function Reports() {
  await dailyOwner();
  const reports = await readReports();
  return (
    <main className="mx-auto max-w-3xl space-y-4 pb-16">
      <h1 className="text-2xl font-semibold">NM Business reports</h1>
      {!reports.length && (
        <p>Reports saved by connected assistants will appear here.</p>
      )}
      {reports.map((r, i) => (
        <details key={r.id} open={i === 0} className="rounded-2xl border p-4">
          <summary className="cursor-pointer font-semibold">
            <time className="mb-2 block text-xs font-normal opacity-70">
              {new Date(r.created_at).toLocaleString("en-SG", {
                timeZone: "Asia/Singapore",
                dateStyle: "medium",
                timeStyle: "short",
              })}{" "}
              SGT
            </time>
            {r.title}
          </summary>
          <div className="mt-4 whitespace-pre-wrap break-words leading-relaxed">
            {r.body_markdown}
          </div>
        </details>
      ))}
    </main>
  );
}

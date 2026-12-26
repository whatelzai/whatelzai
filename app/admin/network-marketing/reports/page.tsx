import { dailyOwner } from "@/lib/daily/server";
import AdminLink from "@/components/admin/AdminLink";
import { adminUrl } from "@/lib/admin-url";
import { readReportPage, reportListInput } from "@/lib/nm-reports";
import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function Reports({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string | string[] }>;
}) {
  await dailyOwner();
  const home = adminUrl("/admin/network-marketing/reports");
  const options = reportListInput.safeParse({
    cursor: (await searchParams).cursor,
  });
  if (!options.success) redirect(home);
  const { reports, next_cursor } = await readReportPage(options.data);
  return (
    <main className="mx-auto max-w-3xl space-y-4 pb-16">
      <h1 className="text-2xl font-semibold">NM Business reports</h1>
      {options.data.cursor && (
        <AdminLink
          className="inline-flex items-center min-h-11 underline"
          href={home}
        >
          Latest reports
        </AdminLink>
      )}
      {!reports.length && (
        <p>
          {options.data.cursor
            ? "No older reports."
            : "Reports saved by connected assistants will appear here."}
        </p>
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
      {next_cursor && (
        <AdminLink
          className="inline-flex items-center min-h-11 underline"
          href={home + "?cursor=" + encodeURIComponent(next_cursor)}
        >
          Older reports
        </AdminLink>
      )}
    </main>
  );
}

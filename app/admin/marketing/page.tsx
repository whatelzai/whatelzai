import Studio from "./Studio";
import { inboxId } from "@/lib/studio/inbox";
import { dailyOwner } from "@/lib/daily/server";
import { adminUrl } from "@/lib/admin-url";
import Link from "@/components/admin/AdminLink";
import {
  ArrowUpRight,
  FolderOpen,
  Images,
  ShieldCheck,
  Send,
} from "lucide-react";
export const metadata = {
  title: "Content Studio — Admin",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";
const library = [
  ["Incoming", "Add photos and videos from your phone", inboxId, FolderOpen],
  [
    "Media library",
    "Browse original photos and videos",
    "1JuLAq07NzzLgnxqgcNBPqS_1eWF--oXw",
    Images,
  ],
  [
    "Cleared for reuse",
    "Select media for AI-assisted editing",
    "1lRlWLZbEmX9LEdsLD9pfMJ7vrjWTUOrf",
    ShieldCheck,
  ],
  [
    "Exports",
    "Review finished videos before publishing",
    "1s1YAg1hPQSxy-c7BPCR73ZRYVlKTOI0t",
    Send,
  ],
] as const;
export default async function Marketing() {
  await dailyOwner();
  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-16">
      <Studio />
      <details className="space-y-4 border-t border-current/15 pt-3">
        <summary className="cursor-pointer text-sm font-medium">
          Drive, EMDEE &amp; publishing tools
        </summary>
        <div>
          <div className="mt-4 flex flex-wrap gap-5 text-sm underline">
            <a
              href="https://drive.google.com/drive/folders/1S4vlaR26jnSVSTJQpZh1nRidghl4qvBa"
              target="_blank"
              rel="noreferrer"
            >
              Content Studio in Drive
            </a>
            <a
              href="https://emdee.tech/vault/n/p-2c2159e967f9870e58899785d11c1520"
              target="_blank"
              rel="noreferrer"
            >
              Four pillars in EMDEE
            </a>
          </div>
        </div>
        <section>
          <h2 className="mb-2 text-xl font-semibold">Google Drive</h2>
          <p className="mb-4 text-sm">
            Studio indexes names, folders and file details from 00-Incoming.
            Originals stay in Drive. Direct uploads and new renders go to My
            Drive / Whatelzai Studio. Check permission before sharing media.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {library.map(([name, desc, id, Icon]) => (
              <a
                key={id}
                href={"https://drive.google.com/drive/folders/" + id}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-3 rounded-2xl border border-current/20 p-4 hover:bg-current/5"
              >
                <Icon className="shrink-0" />
                <span>
                  <strong>{name}</strong>
                  <span className="block text-sm opacity-75">{desc}</span>
                </span>
                <ArrowUpRight size={17} className="ml-auto shrink-0" />
              </a>
            ))}
          </div>
        </section>
        <section>
          <h2 className="mb-3 text-xl font-semibold">Publishing</h2>
          <div className="flex flex-wrap gap-4">
            {[
              ["Reel bank & Instagram setup", "personal/reels"],
              ["Blog", "blog"],
              ["Reports", "network-marketing/reports"],
              ["Calendar", "calendar"],
            ].map(([title, path]) => (
              <Link
                key={path}
                className="rounded-xl border px-4 py-3"
                href={adminUrl("/admin/" + path)}
              >
                {title}
              </Link>
            ))}
          </div>
        </section>
      </details>
    </div>
  );
}

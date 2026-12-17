import { dailyOwner } from "@/lib/daily/server";
import { adminUrl } from "@/lib/admin-url";
import Link from "@/components/admin/AdminLink";
import {
  ArrowUpRight,
  Film,
  FolderOpen,
  Images,
  ShieldCheck,
  Send,
} from "lucide-react";
export const metadata = {
  title: "Marketing — Admin",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";
const library = [
  [
    "Incoming",
    "Add photos and videos from your phone",
    "19PZAG9EcibORI_-r6XauudCiKkHzgP-a",
    FolderOpen,
  ],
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
    <div className="mx-auto max-w-4xl space-y-6 pb-16">
      <header>
        <p className="text-xs font-semibold tracking-widest">02 / MARKETING</p>
        <h1 className="my-2 text-3xl font-semibold">Content studio</h1>
        <a href="#accounts" className="underline">Social accounts · 6 platforms</a>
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
      </header>
      <Link
        href={adminUrl("/admin/personal/reels")}
        className="flex items-center gap-3 rounded-2xl bg-[#ffdc36] p-5 font-semibold text-black"
      >
        <Film />
        Upload video · @elz.ming Reel Bank
        <ArrowUpRight className="ml-auto" />
      </Link>
      <section id="accounts" className="scroll-mt-24">
        <h2 className="text-xl font-semibold">Social accounts</h2>
        <ul className="mt-3 divide-y rounded-2xl border px-4">
          {[
            ["Instagram", "@elz.ming", "https://www.instagram.com/elz.ming/", ""],
            ["Instagram", "@whatelz.ai", "https://www.instagram.com/whatelz.ai/", ""],
            ["Instagram", "@kingstonshuo", "https://www.instagram.com/kingstonshuo/", ""],
            ["Instagram", "@elzinsg", "https://www.instagram.com/elzinsg/", ""],
            ["Threads", "新加坡 AI 小哥", "", "Linked to @whatelz.ai · handle unconfirmed"],
            ["Xiaohongshu", "2706663089", "", "新加坡 AI 小哥"],
            ["YouTube", "@whatelzai", "https://www.youtube.com/@whatelzai", ""],
            ["Medium", "@whatelz.ai", "https://medium.com/@whatelz.ai", ""],
            ["X", "@whatelz_ai", "https://x.com/whatelz_ai", ""],
          ].map(([platform, name, url, note]) => (
            <li key={platform + name} className="py-3 sm:flex sm:gap-4">
              <strong className="block sm:w-32">{platform}</strong>
              <div>
                {url ? (
                  <a className="inline-flex items-center gap-1 underline" href={url} target="_blank" rel="noreferrer">
                    {name}<ArrowUpRight size={15} />
                  </a>
                ) : name}
                {note && <span className="block text-sm opacity-75">{note}</span>}
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm">Previous X account · @whatelz_ai2 · Reference only</p>
      </section>
      <section>
        <h2 className="mb-2 text-xl font-semibold">Google Drive</h2>
        <p className="mb-4 text-sm">
          Keep originals private. Add a copy to Cleared for reuse only after
          checking permission. Drive and Reel Bank store uploads separately.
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
            ["Blog", "blog"],
            ["Newsletter", "newsletter"],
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
    </div>
  );
}

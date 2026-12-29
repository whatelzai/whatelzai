import { requireGuideAccess } from "@/lib/session-guide/access-server";
import { notFound } from "next/navigation";
import { getMemberLanguage } from "@/lib/fcos/language-server";
import { loadGuideCatalogue } from "@/lib/session-guide/catalogue-server";
import { loadGuideContent } from "@/lib/session-guide/content-server";
import { forDisplay } from "@/lib/session-guide/content";
import { readSession, type SessionParams } from "@/lib/session-guide/session";
import Guide from "./Guide";
import "./guide.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Session guide · weOS",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default async function SessionGuide({
  searchParams,
}: {
  searchParams: Promise<SessionParams>;
}) {
  await requireGuideAccess();
  const q = await searchParams;
  if (q.view !== undefined && q.view !== "products" && q.view !== "overview")
    notFound();
  const view =
    q.view === "products"
      ? "products"
      : q.view === "overview"
        ? "overview"
        : "host";
  const [catalogue, content, language] = await Promise.all([
    loadGuideCatalogue(),
    loadGuideContent(view),
    getMemberLanguage(),
  ]);
  const display = forDisplay(catalogue, view);
  return (
    <Guide
      key={view}
      view={view}
      catalogue={display}
      content={content}
      initial={readSession(q, language, display, content, view)}
    />
  );
}

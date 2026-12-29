import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { requireAssignedUser } from "@/lib/app-access";
import { siteSurface } from "@/lib/domain-routing";
import { weosAccess } from "@/lib/weos-role-server";

// Apply the same check to both the guide and its optional HHH handoff.
export const requireGuideAccess = cache(async () => {
  if (
    siteSurface((await headers()).get("host") ?? "") !== "app" ||
    (await weosAccess()).role !== "beacon"
  )
    notFound();
  await requireAssignedUser();
});

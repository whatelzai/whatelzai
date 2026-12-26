"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { adminFeature } from "@/lib/admin-features";

export function AdminFeatureVisit() {
  const feature = adminFeature(usePathname());
  const lastVisit = useRef(new Map<string, number>());

  // Count a visible, settled visit once, even when moving between records.
  useEffect(() => {
    if (!feature) return;
    let timer: number | undefined;
    function schedule() {
      window.clearTimeout(timer);
      if (!feature || document.visibilityState !== "visible") return;
      const last = lastVisit.current.get(feature);
      if (last !== undefined && Date.now() - last < 30_000) return;
      timer = window.setTimeout(() => {
        if (document.visibilityState !== "visible") return;
        document.removeEventListener("visibilitychange", schedule);
        lastVisit.current.set(feature, Date.now());
        void fetch("/api/admin/feature-visit", {
          method: "POST",
          body: feature,
          referrerPolicy: "origin",
          keepalive: true,
        }).catch(() => {});
      }, 2_000);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [feature]);
  return null;
}

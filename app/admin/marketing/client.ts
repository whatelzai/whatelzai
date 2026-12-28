import type { Asset, Command } from "@/lib/studio/model";
export async function api<T>(path: string, body?: Command): Promise<T> {
  const res = await fetch("/api/studio" + path, {
    cache: "no-store",
    redirect: "error",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const result = await res.json().catch(() => null);
  if (!res.ok || !result)
    throw Error(
      result?.error || "Could not reach Content Studio. Try refreshing.",
    );
  return result;
}
export async function media(ids: string[]) {
  if (!ids.length) return [];
  const { assets } = await api<{ assets: Asset[] }>("", {
    action: "media",
    ids,
  });
  if (assets.some((a) => !a.url))
    throw Error("A file is missing. Check the library.");
  return assets;
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function unique<T extends { id: string }>(values: T[]) {
  return [...new Map(values.map((i) => [i.id, i])).values()];
}

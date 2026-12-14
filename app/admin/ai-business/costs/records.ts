import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-server";
export const schema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(90),
  category: z.enum(["AI", "Infrastructure", "Domains", "Other"]),
  status: z.enum(["Active", "Free", "Review", "Ending", "Inactive"]),
  currency: z.enum(["SGD", "USD", "Unknown"]),
  amount: z.union([z.literal(""), z.string().regex(/^\d{1,8}(\.\d{1,2})?$/)]),
  cycle: z.enum(["Monthly", "Yearly", "Two years", "Unknown"]),
  date: z.union([z.iso.date(), z.literal("")]),
  notes: z.string().trim().max(1200),
});
export type RecordItem = z.infer<typeof schema>;
export function bucket() {
  return supabaseAdmin.storage.from("owner-business-costs");
}
export async function readItems() {
  const store = bucket();
  const items: RecordItem[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await store.list("", { limit: 100, offset });
    if (error) throw Error("Could not list costs");
    for (let i = 0; i < data.length; i += 8) {
      items.push(
        ...(await Promise.all(
          data.slice(i, i + 8).map(async (file) => {
            const result = await store.download(
              file.name,
              {},
              { cache: "no-store" },
            );
            if (result.error) throw Error("Could not read cost");
            const row = schema.parse(JSON.parse(await result.data.text()));
            if (file.name !== row.id + ".json")
              throw Error("Invalid cost record");
            return row;
          }),
        )),
      );
    }
    if (data.length < 100) return items;
  }
}

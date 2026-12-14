"use server";
import { dailyOwner } from "@/lib/daily/server";
import { schema, bucket } from "./records";
import { revalidatePath } from "next/cache";
export async function saveCost(_: string, form: FormData) {
  await dailyOwner();
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return "Check the name, amount and date.";
  const row = parsed.data;
  if (
    row.status === "Active" &&
    (!row.amount || row.currency === "Unknown" || row.cycle === "Unknown")
  )
    return "Add an amount, currency and billing cycle or select Review.";
  if (row.status === "Free") row.amount = "0";
  const { error } = await bucket().upload(
    row.id + ".json",
    JSON.stringify(row),
    { contentType: "application/json", upsert: true, cacheControl: "0" },
  );
  if (error) return "Save failed. Please try again.";
  revalidatePath("/admin/ai-business/costs");
  return "Saved";
}

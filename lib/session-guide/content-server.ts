import "server-only";
import { requireGuideAccess } from "./access-server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { planId, productsId, readGuide, type View } from "./content";

export async function loadGuideContent(view: View) {
  await requireGuideAccess();
  const ids = view === "products" ? [productsId] : [planId, productsId];
  let query = supabaseAdmin
    .from("member_knowledge_entries")
    .select(
      "collection_id,title,body,metadata,member_knowledge_collections!inner(published)",
    )
    .in("collection_id", ids)
    .eq("published", true)
    .eq("member_knowledge_collections.published", true)
    .order("position")
    .order("id");
  if (view !== "host") query = query.eq("metadata->>audience", "friend");
  const { data, error } = await query;
  if (error) throw Error("Session guide unavailable.");
  return readGuide(data, view);
}

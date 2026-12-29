import "server-only";
import { requireGuideAccess } from "./access-server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { guideMarket, type GuideCatalogue, type Market } from "./catalogue";

async function loadMarket(market: Market): Promise<GuideCatalogue[Market]> {
  const unavailable = { edition: "", items: [] };
  const { data: source, error } = await supabaseAdmin
    .from("product_catalogue_sources")
    .select("id,market,edition_date,verified_count")
    .eq("market", market)
    .order("edition_date", { ascending: false })
    .order("retrieved_at", { ascending: false })
    .order("id")
    .limit(1)
    .maybeSingle();
  if (error || !source || !source.verified_count) return unavailable;

  const rows = [];
  while (rows.length < source.verified_count) {
    const { data, error, count } = await supabaseAdmin
      .from("product_catalogue_listings")
      .select(
        "source_id,sku,name,brand,category,pack,rp,rp_status,rp_max,pv,pv_status,pv_max,bv,bv_status,bv_max",
        { count: "exact" },
      )
      .eq("source_id", source.id)
      .order("name")
      .order("sku")
      .range(rows.length, rows.length + 999);
    if (error || !data?.length || count !== source.verified_count)
      return unavailable;
    rows.push(...data);
  }
  return guideMarket(market, source, rows);
}

export async function loadGuideCatalogue(): Promise<GuideCatalogue> {
  await requireGuideAccess();
  const [SG, MY] = await Promise.all([loadMarket("SG"), loadMarket("MY")]);
  return { SG, MY };
}

import { communityById } from "./public-events/community";
import { z } from "zod";
import { eventEnds, type CatalogEvent } from "./public-events/catalog";
export function acceptsQuote(e: CatalogEvent, now: number) {
  if (e.cancelled || !(eventEnds(e) <= now)) return false;
  const session = communityById(e.id, now);
  if (!session) return e.listed;
  return (
    !session.cancelled &&
    e.key === session.id &&
    e.date === session.date &&
    Date.parse(session.endsAt) <= now
  );
}
export const quoteInput = z.object({
  author_name: z.string().trim().min(1).max(80),
  quote: z.string().trim().min(10).max(1000),
  consent: z.literal("yes"),
});

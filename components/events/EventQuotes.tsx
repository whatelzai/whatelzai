import { eventQuotes, quoteEvent } from "@/lib/event-quotes";
import EventQuoteForm from "./EventQuoteForm";
export default async function EventQuotes({ id }: { id: string }) {
  try {
    if (!(await quoteEvent(id))) return null;
    const rows = await eventQuotes(id);
    return (
      <section aria-label="Session testimonials" className="my-8 border-t pt-4">
        {rows.length > 0 && <h2>In their own words</h2>}
        {rows.map((t) => (
          <figure key={t.id} className="my-5 border-l-4 border-yellow-400 pl-4">
            <blockquote className="whitespace-pre-wrap break-words">
              {t.quote}
            </blockquote>
            <figcaption className="mt-2 text-sm">— {t.author_name}</figcaption>
          </figure>
        ))}
        <EventQuoteForm id={id} />
      </section>
    );
  } catch {
    console.warn("Session testimonials unavailable");
    return null;
  }
}

"use client";
import { useActionState } from "react";
import { submitEventQuote } from "@/app/feedback/actions";
export default function EventQuoteForm({ id }: { id: string }) {
  const [message, action, busy] = useActionState(
    submitEventQuote.bind(null, id),
    "",
  );
  if (message === "saved")
    return (
      <p role="status">
        Thank you. Edmund will review your testimonial before it appears.
      </p>
    );
  return (
    <details className="my-6">
      <summary className="cursor-pointer font-semibold underline underline-offset-4">
        Leave a testimonial
      </summary>
      <form action={action} className="mt-5 grid max-w-xl gap-4">
        <input hidden name="website" autoComplete="off" />
        <label>
          Public display name
          <input
            name="author_name"
            required
            maxLength={80}
            placeholder="First name or initials"
            className="mt-1 block w-full rounded-lg border p-3"
          />
        </label>
        <label>
          What stayed with you from this session?
          <textarea
            name="quote"
            className="mt-1 block w-full rounded-lg border p-3"
            rows={4}
            required
            minLength={10}
            maxLength={1000}
          />
        </label>
        <label>
          <input type="checkbox" required name="consent" value="yes" /> Edmund
          may publish my words and display name on this event page and elsewhere
          on whatelz.ai.
        </label>
        {message && <span role="alert">{message}</span>}
        <button
          disabled={busy}
          className="justify-self-start rounded-lg bg-yellow-400 px-5 py-3 font-semibold text-black"
        >
          {busy ? "Sending…" : "Send for review"}
        </button>
      </form>
    </details>
  );
}

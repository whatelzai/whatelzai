"use client";
import { useState } from "react";
import { prepareSocialPost, publishSocialPost } from "../actions";
export default function Composer() {
  const [draft, setDraft] = useState({
    destination: "instagram:elz.ming",
    text: "",
    imageUrl: "",
  });
  const [ticket, setTicket] = useState(""),
    [message, status] = useState(""),
    [busy, working] = useState(false);
  function edit(field: keyof typeof draft, value: string) {
    setDraft({ ...draft, [field]: value });
    setTicket("");
    status("");
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        working(true);
        try {
          if (draft.destination === "xiaohongshu") {
            await navigator.clipboard.writeText(draft.text);
            status("Copied. Open Xiaohongshu and paste your draft.");
            return;
          }
          if (ticket) {
            const r = await publishSocialPost(ticket);
            status(r.ok ? "Published · " + r.result.postId : r.message);
            if (r.ok) {
              setTicket("");
              setDraft({ ...draft, text: "", imageUrl: "" });
            }
          } else {
            const r = await prepareSocialPost({
              ...draft,
              imageUrl: draft.imageUrl || undefined,
            });
            if (r.ok && "ticket" in r.result) {
              setTicket(r.result.ticket);
              status(
                "Preview ready. Review the destination and caption before publishing.",
              );
            } else if (!r.ok) status(r.message);
          }
        } catch {
          status(
            "Could not confirm the action. Check your destination before retrying.",
          );
        } finally {
          working(false);
        }
      }}
    >
      <label>
        Destination
        <select
          disabled={busy}
          className="block w-full rounded-xl border p-3"
          value={draft.destination}
          onChange={(e) => edit("destination", e.target.value)}
        >
          {[
            "instagram:elz.ming",
            "instagram:whatelz.ai",
            "threads:elz.ming",
            "xiaohongshu",
          ].map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
      <label>
        Caption
        <textarea
          required
          disabled={busy}
          value={draft.text}
          onChange={(e) => edit("text", e.target.value)}
          rows={6}
          className="block w-full rounded-xl border p-3"
        />
      </label>
      {draft.destination !== "xiaohongshu" && (
        <label>
          Public image URL
          <input
            type="url"
            required={draft.destination.startsWith("instagram")}
            disabled={busy}
            value={draft.imageUrl}
            onChange={(e) => edit("imageUrl", e.target.value)}
            className="block w-full rounded-xl border p-3"
          />
        </label>
      )}
      {ticket && draft.imageUrl && (
        <img
          src={draft.imageUrl}
          alt="Prepared post image"
          referrerPolicy="no-referrer"
          className="max-h-80 rounded-xl object-contain"
        />
      )}
      <button
        disabled={busy}
        className="rounded-full bg-yellow-300 p-3 text-black"
      >
        {busy
          ? "Working…"
          : draft.destination === "xiaohongshu"
            ? "Copy draft"
            : ticket
              ? "Publish to " + draft.destination
              : "Prepare preview"}
      </button>
      <p role="status">{message}</p>
    </form>
  );
}

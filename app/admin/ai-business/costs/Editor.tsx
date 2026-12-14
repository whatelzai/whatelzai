"use client";
import { useState } from "react";
import type { RecordItem } from "./records";
import { saveCost } from "./actions";
export function Editor({ item }: { item?: RecordItem }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const id = item?.id ?? "new";
  function select(key: keyof RecordItem, label: string, options: string[]) {
    return (
      <label>
        {label}
        <select name={key} defaultValue={item?.[key]}>
          {options.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div className="costEdit">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={"edit-" + id}
        onClick={() => {
          setOpen(!open);
          setMessage("");
        }}
        disabled={busy}
      >
        {open ? "Close" : item ? "Edit" : "+ Add expense"}
      </button>
      <span role="status">{message}</span>
      {open && (
        <form
          id={"edit-" + id}
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            data.set("id", item?.id ?? crypto.randomUUID());
            setBusy(true);
            setMessage("");
            try {
              const result = await saveCost("", data);
              setMessage(result);
              if (result === "Saved") setOpen(false);
            } catch {
              setMessage("Could not confirm save. Refresh to check.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Name
            <input
              required
              name="name"
              defaultValue={item?.name}
              maxLength={90}
            />
          </label>
          {select("category", "Category", [
            "AI",
            "Domains",
            "Infrastructure",
            "Other",
          ])}
          {select("status", "Status", [
            "Review",
            "Active",
            "Free",
            "Ending",
            "Inactive",
          ])}
          <label>
            Recurring amount
            <input
              name="amount"
              type="number"
              min="0"
              step="0.01"
              defaultValue={item?.amount}
            />
          </label>
          {select("currency", "Currency", ["Unknown", "SGD", "USD"])}
          {select("cycle", "Billing cycle", [
            "Unknown",
            "Monthly",
            "Yearly",
            "Two years",
          ])}
          <label>
            Next review or renewal
            <input type="date" name="date" defaultValue={item?.date} />
          </label>
          <label className="wide">
            Notes
            <textarea
              name="notes"
              rows={3}
              maxLength={1200}
              defaultValue={item?.notes}
              placeholder="Registrar, auto-renewal status or last purchase"
            />
          </label>
          <button disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        </form>
      )}
    </div>
  );
}

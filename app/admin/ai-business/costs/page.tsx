import { dailyOwner } from "@/lib/daily/server";
import { readItems } from "./records";
import { Editor } from "./Editor";
import "./costs.css";
export const metadata = { title: "Subscriptions & domains — Admin" };
export default async function Costs() {
  await dailyOwner();
  const items = (await readItems()).sort(
    (a, b) =>
      (a.date || "9999").localeCompare(b.date || "9999") ||
      a.name.localeCompare(b.name),
  );
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Singapore",
  });
  const until = new Date(Date.parse(today) + 35 * 86400000)
    .toISOString()
    .slice(0, 10);
  const due = items.filter(
    (r) => r.status !== "Inactive" && r.date && r.date <= until,
  );
  const active = items.filter((r) => r.status === "Active");
  const totals = ["SGD", "USD"].map((currency) => {
    const total = active
      .filter((r) => r.currency === currency)
      .reduce(
        (sum, r) =>
          sum +
          Number(r.amount) /
            (r.cycle === "Yearly" ? 12 : r.cycle === "Two years" ? 24 : 1),
        0,
      );
    return (
      <div key={currency}>
        <small>{currency} / month</small>
        <strong>{total.toFixed(2)}</strong>
      </div>
    );
  });
  return (
    <div className="admin-ledger costs">
      <header className="ledger-title">
        <h1>Subscriptions &amp; domains</h1>
      </header>
      <div className="costStats">
        {totals}
        <div>
          <small>Due within 35 days or overdue</small>
          <strong>{due.length}</strong>
        </div>
      </div>
      <p>
        Monthly estimates include active plans only. Dates are manual reminders.
        Editing a record here won’t change your subscription.
      </p>
      <Editor />
      {["AI", "Infrastructure", "Domains", "Other", "Inactive"].map(
        (category) => {
          const group = items.filter(
            (r) =>
              (r.status === "Inactive" ? "Inactive" : r.category) === category,
          );
          return group.length ? (
            <section key={category}>
              <h2>{category}</h2>
              {group.map((r) => (
                <article key={r.id}>
                  <div className="costLine">
                    <b>{r.name}</b>
                    <span>{r.status}</span>
                    <span>
                      {r.status === "Free"
                        ? "Free"
                        : r.amount
                          ? [
                              r.currency === "Unknown" ? "$" : r.currency,
                              r.amount,
                              r.cycle === "Unknown" ? "" : "· " + r.cycle,
                            ].join(" ")
                          : "Amount pending"}
                    </span>
                    <span>
                      {r.date ? (
                        <time
                          className={due.includes(r) ? "soon" : ""}
                          dateTime={r.date}
                        >
                          {r.date < today && r.status !== "Inactive"
                            ? "Overdue · "
                            : ""}
                          {new Date(r.date).toLocaleDateString("en-GB", {
                            dateStyle: "medium",
                            timeZone: "UTC",
                          })}
                        </time>
                      ) : (
                        "Date pending"
                      )}
                    </span>
                  </div>
                  {r.notes && <p>{r.notes}</p>}
                  <Editor item={r} />
                </article>
              ))}
            </section>
          ) : null;
        },
      )}
    </div>
  );
}

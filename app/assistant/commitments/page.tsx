import Link from "next/link";
import { MemberNav } from "@/components/culture/MemberNav";
import { requireAssignedUser } from "@/lib/app-access";
import { supabaseAdmin } from "@/lib/supabase-server";
import { CompleteTask } from "../CompleteTask";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Commitments · weOS",
  robots: { index: false, follow: false },
};

export default async function Commitments() {
  const user = await requireAssignedUser();
  const { data: tasks, error } = await supabaseAdmin
    .from("daily_tasks")
    .select("id,title,status,revision,due_on")
    .eq("owner_id", user.id)
    .in("status", ["open", "blocked", "waiting"])
    .not("accepted_on", "is", null)
    .order("due_on")
    .limit(100);
  if (error) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-5 py-8">
        <MemberNav current="/resources" />
        <h1 className="text-3xl font-semibold">Commitments</h1>
        <p>Your commitments are unavailable. Please try again.</p>
        <Link href="/resources" className="underline">
          Back to Resources
        </Link>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-5 py-8">
      <MemberNav current="/resources" />
      <Link href="/resources" className="inline-block text-sm underline">
        ← Resources
      </Link>
      <header>
        <h1 className="text-3xl font-semibold">Your commitments</h1>
        <p className="mt-3 text-zinc-600">
          Review your next steps. Only you can accept or complete a commitment.
        </p>
      </header>
      <ul className="space-y-4">
        {tasks.map((task) => (
          <li key={task.id} className="rounded-2xl border border-zinc-200 p-5">
            <h2 className="font-medium">{task.title}</h2>
            <p className="mt-2 text-sm text-zinc-500">
              {task.due_on ? `${task.due_on} · ` : ""}
              {task.status}
            </p>
            {task.status === "open" && (
              <CompleteTask id={task.id} revision={task.revision} />
            )}
          </li>
        ))}
      </ul>
      {!tasks.length && (
        <p className="rounded-2xl bg-zinc-50 p-6 text-zinc-600">
          No active commitments yet.
        </p>
      )}
    </main>
  );
}

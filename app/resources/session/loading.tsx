export default function Loading() {
  return (
    <main
      aria-busy="true"
      aria-label="Loading session guide"
      className="mx-auto max-w-3xl space-y-6 px-5 pt-8"
    >
      <div className="h-10 w-28 rounded-lg bg-zinc-100" />
      <div className="h-12 rounded-lg bg-zinc-50" />
      <div className="h-64 rounded-2xl bg-zinc-100 motion-safe:animate-pulse" />
    </main>
  );
}

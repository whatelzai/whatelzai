import { socialOwner } from "@/lib/social/server";
import Composer from "./Composer";
export default async function Page() {
  await socialOwner();
  return (
    <main className="mx-auto max-w-xl space-y-5 p-5">
      <h1 className="text-2xl font-semibold">Create a post</h1>
      <Composer />
    </main>
  );
}

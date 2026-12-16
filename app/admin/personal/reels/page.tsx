import { dailyOwner } from "@/lib/daily/server";
import { focusWeek } from "@/lib/personal/model";
import Bank from "./Bank";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Reel bank · @elz.ming",
  robots: { index: false, follow: false },
};
export default async function Page() {
  await dailyOwner();
  return <Bank monday={focusWeek(new Date()).start} />;
}

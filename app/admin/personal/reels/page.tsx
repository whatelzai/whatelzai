import { dailyOwner } from "@/lib/daily/server";
import { focusWeek } from "@/lib/personal/model";
import { accountSchema } from "@/lib/reels/model";
import Bank from "./Bank";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Reel bank · WhatELZ",
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    reelAccount?: string | string[];
    connection?: string | string[];
  }>;
}) {
  await dailyOwner();
  const { reelAccount, connection } = await searchParams;
  const account = accountSchema.safeParse(reelAccount);
  return (
    <Bank
      key={account.data}
      initialAccount={account.data}
      monday={focusWeek(new Date()).start}
      connection={
        account.success && (connection === "success" || connection === "error")
          ? { account: account.data, outcome: connection }
          : undefined
      }
    />
  );
}

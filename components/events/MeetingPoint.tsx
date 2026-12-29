import type { CommunitySession } from "@/lib/public-events/community";

export function MeetingPoint({ session }: { session: CommunitySession }) {
  if (!session.meetingPoint) return null;
  return (
    <>
      <strong>Meeting point</strong>
      <br />
      {session.meetingPoint}
      <br />
      {session.meetingPointUrl && (
        <a
          href={session.meetingPointUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <u>Open in Google Maps</u> ↗
        </a>
      )}
    </>
  );
}

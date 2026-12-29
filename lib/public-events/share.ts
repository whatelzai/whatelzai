import {
  communityById,
  gatherings,
  seriesKey,
  type Activity,
  type Kind,
} from "./community";

const origin = "https://whatelz.ai";
export const cardSize = { width: 1200, height: 630 } as const;

export type ShareCard = {
  slug: string;
  activity: Activity | null;
  headline: [string, string];
  when: string;
  where: string;
  price?: string;
  dateLabel?: string;
  title: string;
  description: string;
};

export const communityCard: ShareCard = {
  slug: "events",
  activity: null,
  headline: ["Want some", "company?"],
  when: "Runs, AI sessions & reading picnics",
  where: "Singapore",
  title: "Meet people in Singapore over a run, a project or a book",
  description:
    "What are you reading, building or training for? Join Edmund for a run, a hands-on AI session or a reading picnic.",
};

const headlines: Record<Kind, ShareCard["headline"]> = {
  running: ["Up for a", "night run?"],
  books: ["Read in", "the park?"],
  sharing: ["AI Build", "Table"],
  training: ["Hands-on", "AI training"],
};

const invitations = {
  running:
    "Coming solo? I’m Edmund. Come find me first. Stay for supper if you like. Everyone pays for their own meal.",
  sharing:
    "What are you working on? Bring your laptop and a task you’d like to try with AI.",
  training:
    "What would you like to automate? Bring your laptop for guided practice with AI.",
  books:
    "What are you reading? Bring a book and breakfast. Read under the trees and swap recommendations if you like.",
};

// Both the HTML and the image resolve the same public identifier. Never render
// arbitrary query text, registration data or a participant’s personal link.
export function shareCard(slug: string): ShareCard | undefined {
  if (slug === communityCard.slug) return communityCard;
  const session = communityById(slug, Date.now());
  const activity = session?.key ?? seriesKey(slug);
  if (!activity) return;
  const series = gatherings[activity];
  if (session) {
    const { dateLabel, timeLabel, venue, price, title, kind } = session;
    return {
      slug,
      activity,
      headline: headlines[kind],
      price,
      dateLabel,
      when: dateLabel + " · " + timeLabel,
      where: venue,
      title: title + " · " + venue,
      description:
        [dateLabel, timeLabel, price].join(" · ") +
        ". " +
        (session.meetingPointLabel ? session.meetingPointLabel + ". " : "") +
        invitations[kind],
    };
  }
  if (activity === "training") {
    return {
      slug,
      activity,
      headline: ["Curious", "about AI?"],
      when: "Thursday evenings",
      where: "Bishan or Paya Lebar",
      title: "Thursday AI Sessions in Singapore",
      description:
        "Bring your laptop to a free AI Build Table in Bishan or join S$20 hands-on AI training in Paya Lebar.",
    };
  }
  return {
    slug,
    activity,
    headline: headlines[activity],
    price: "Free",
    when: series.day + "s · " + series.timeLabel,
    where: series.venue,
    title: series.title + " · " + series.venue,
    description: invitations[activity],
  };
}

export function shareMetadata(card: ShareCard, path: string) {
  const { title, description, slug } = card;
  const url = origin + path;
  const images = [
    {
      url:
        origin + "/api/og/community?event=" + encodeURIComponent(slug) + "&v=1",
      ...cardSize,
      alt: [title, card.when, card.price].filter(Boolean).join(" · "),
    },
  ];
  return {
    openGraph: {
      type: "website" as const,
      siteName: "whatelz.ai",
      url,
      title,
      description,
      images,
    },
    twitter: {
      card: "summary_large_image" as const,
      creator: "@whatelzai",
      title,
      description,
      images,
    },
  };
}

// Keep the session-specific privacy settings even if the link came from a date alias.
export function communityEventMetadata(card: ShareCard) {
  const path = "/events/" + card.slug;
  return {
    title: card.dateLabel ? card.title + " · " + card.dateLabel : card.title,
    description: card.description,
    alternates: { canonical: origin + path },
    ...shareMetadata(card, path),
    ...(card.dateLabel && {
      robots: { index: false },
      referrer: "no-referrer" as const,
    }),
  };
}

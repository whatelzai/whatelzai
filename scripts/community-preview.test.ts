import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { GET } from "../app/api/og/community/route";
import { communitySessions, gatherings } from "../lib/public-events/community";
import {
  communityCard,
  communityEventMetadata,
  shareCard,
  shareMetadata,
} from "../lib/public-events/share";

test("each signup shares its public date, time, price, location and canonical URL", () => {
  const urls = new Set<string>();
  for (const session of communitySessions(0)) {
    const card = shareCard(session.id);
    assert.ok(card);
    assert.equal(card.where, session.venue);
    assert.equal(card.when, session.dateLabel + " · " + session.timeLabel);
    assert.equal(card.price, session.price);
    const meta = communityEventMetadata(card);
    assert.equal(meta.openGraph.url, "https://whatelz.ai" + session.path);
    assert.equal(meta.openGraph.url, meta.alternates.canonical);
    assert.ok(meta.openGraph.title.includes(session.title));
    assert.equal(meta.robots?.index, false);
    assert.equal(meta.referrer, "no-referrer");
    assert.equal(meta.twitter.card, "summary_large_image");
    assert.deepEqual(meta.twitter.images, meta.openGraph.images);
    assert.doesNotMatch(JSON.stringify(meta), /Edmund Lin|Zhenming/i);
    const [image] = meta.openGraph.images;
    assert.equal(new URL(image.url).searchParams.get("event"), session.id);
    assert.ok(!urls.has(image.url));
    urls.add(image.url);
  }
});

test("series are evergreen and the homepage and events hub have separate destinations", () => {
  for (const { slug } of Object.values(gatherings)) {
    const card = shareCard(slug);
    assert.ok(card);
    const meta = communityEventMetadata(card);
    assert.equal(meta.openGraph.url, "https://whatelz.ai/events/" + slug);
    assert.equal(meta.robots, undefined);
    assert.doesNotMatch(card.when, /20\d\d/);
  }
  for (const path of ["/", "/events"]) {
    assert.equal(
      shareMetadata(communityCard, path).openGraph.url,
      "https://whatelz.ai" + path,
    );
  }
  assert.match(shareCard("EVT-001")!.description, /I’m Edmund/);
  assert.equal(shareCard("EVT-002")!.price, "Free");
  assert.equal(shareCard("EVT-008")!.price, "S$20");
});

test("render shareable PNGs from approved event IDs only", async () => {
  for (const slug of [
    "EVT-001",
    "EVT-002",
    "EVT-003",
    "EVT-008",
    "ai-sessions",
    "events",
  ]) {
    const [image] = shareMetadata(shareCard(slug)!, "/events").openGraph.images;
    const response = await GET(new Request(image.url));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    const info = await sharp(await response.arrayBuffer()).metadata();
    assert.equal(info.format, "png");
    assert.equal(info.width, 1200);
    assert.equal(info.height, 630);
  }
  assert.equal(
    (
      await GET(
        new Request("https://whatelz.ai/api/og/community?event=unknown"),
      )
    ).status,
    404,
  );
});

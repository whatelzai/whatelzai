import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import {
  commands,
  outputValid,
  planSlots,
  localSlot,
  captionFor,
  type Post,
  type Asset,
} from "../lib/studio/model";
import { calendarFile } from "../lib/studio/plan";
test("Studio slots cross the Singapore year boundary without host timezone dependence", () => {
  const times = planSlots(["photo", "threads"], "2026-12-31T23:30", 60);
  assert.deepEqual(times, [
    "2026-12-31T15:30:00.000Z",
    "2026-12-31T16:30:00.000Z",
  ]);
  assert.equal(localSlot(times[1]), "2027-01-01T00:30");
  assert.deepEqual(planSlots(["story"], "", 30), [null]);
});
test("Plan export uses tentative draft slots, stable IDs, safe Chinese text and no unscheduled or private copy", () => {
  const post = {
    id: randomUUID(),
    state: "draft",
    account: "kingstonshuo",
    campaign: "简单的东西重复做".repeat(6) + "\nBEGIN:VEVENT",
    caption: "private caption",
    format: "carousel",
    scheduled_at: "2027-01-01T00:30:00.000Z",
  } as Post;
  const file = calendarFile([
    post,
    { ...post, state: "cancelled" },
    { ...post, state: "scheduled", id: randomUUID() },
    { ...post, scheduled_at: null },
  ]);
  assert.equal(file.split("\r\nBEGIN:VEVENT\r\n").length, 3);
  assert.ok(
    file.includes("STATUS:TENTATIVE") && file.includes("STATUS:CONFIRMED"),
  );
  assert.ok(file.includes("UID:" + post.id + "@admin.whatelz.ai"));
  assert.ok(!file.includes("private caption"));
  assert.ok(file.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
  assert.equal(
    captionFor("kingstonshuo", "photo", "复杂的东西简单做", "一起吗？"),
    "复杂的东西简单做\n\n一起吗？",
  );
  assert.equal(captionFor("elz.ming", "story", "text", ""), "");
});
test("Validate media and freeze captions before approving explicit versions", () => {
  const base = { batch_id: randomUUID(), action: "draft" },
    id = randomUUID(),
    revision = randomUUID();
  const item = {
    account: "whatelz.ai",
    format: "story",
    caption: "",
    campaign: "Run",
    brief: "",
    asset_ids: [id],
    source_ids: [id],
    shared: false,
    scheduled_at: null,
  };
  const valid = (p: object) =>
    commands.safeParse({ ...base, items: [{ ...item, ...p }] }).success;
  assert.ok(valid({}));
  for (const bad of [
    { shared: true },
    { caption: "abc" },
    { format: "carousel" },
    { format: "threads", asset_ids: [], caption: "a".repeat(501) },
    { format: "photo", source_ids: [] },
    { format: "reel", state: "scheduled" },
    { account: "other" },
  ])
    assert.equal(valid(bad), false);
  assert.ok(
    valid({
      format: "threads",
      caption: "Good morning",
      asset_ids: [],
      source_ids: [],
    }),
  );
  assert.ok(valid({ format: "carousel", asset_ids: [id, randomUUID()] }));
  const asset = {
    mime: "image/jpeg",
    bytes: 500,
    width: 1080,
    height: 1350,
  } as Asset;
  assert.ok(outputValid("carousel", [asset]));
  assert.ok(!outputValid("story", [asset]));
  assert.ok(!outputValid("reel", [asset]));
  const approval = { action: "approve", items: [{ id, revision }] };
  assert.ok(!commands.safeParse(approval).success);
  assert.ok(commands.safeParse({ ...approval, rights: true }).success);
  assert.ok(
    !commands.safeParse({ ...approval, rights: true, items: [{ id }] }).success,
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import { parseQuizAnswers } from "../lib/quizzes";

const questions = [
  { id: "first", choices: [{ id: "a" }, { id: "b" }] },
  { id: "second", choices: [{ id: "c" }] },
];
const first = { q_id: "first", choice_id: "a" };
const second = { q_id: "second", choice_id: "c" };

test("starting a quiz and submitting valid choices preserve player behavior", () => {
  assert.deepEqual(parseQuizAnswers(undefined, questions), []);
  assert.deepEqual(parseQuizAnswers([], questions), []);
  assert.deepEqual(
    parseQuizAnswers([second, { ...first, extra: true }], questions),
    [second, first],
  );
});
test("invalid, mismatched and duplicate choices cannot influence scores", () => {
  for (const input of [
    null,
    {},
    [null],
    [{}],
    [{ ...first, choice_id: "c" }],
    [{ ...first, q_id: "missing" }],
    [first, first],
    [first, { ...first, choice_id: "b" }],
  ]) {
    assert.equal(parseQuizAnswers(input, questions), null);
  }
});

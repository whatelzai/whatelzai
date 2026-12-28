import assert from "node:assert/strict";
import test from "node:test";
import { parseQuizAnswers, scoreAttempt } from "../lib/quizzes";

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

test("quiz scores accumulate only selected weights and break ties by sort order", () => {
  const archetype = (key: string, sort_order: number) => ({
    id: key,
    quiz_id: "quiz",
    key,
    name: key,
    sort_order,
    one_line: "",
    full_report_md: null,
    ebook_url: null,
    ebook_label: "",
  });
  const choices = [
    {
      id: "a",
      question_id: "first",
      sort_order: 1,
      label: "A",
      archetype_weights: { red: 2, blue: 1 },
    },
    {
      id: "b",
      question_id: "first",
      sort_order: 2,
      label: "B",
      archetype_weights: { red: 10, blue: 0 },
    },
    {
      id: "c",
      question_id: "second",
      sort_order: 1,
      label: "C",
      archetype_weights: { red: 1, blue: 2 },
    },
  ];
  const types = [archetype("red", 2), archetype("blue", 1)];
  assert.deepEqual(scoreAttempt([first], choices, types), {
    scores: { red: 2, blue: 1 },
    winner: "red",
  });
  assert.deepEqual(scoreAttempt([first, second], choices, types), {
    scores: { red: 3, blue: 3 },
    winner: "blue",
  });
});

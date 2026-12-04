import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isTopFiveAction,
  normalizeSheet,
  PICK5_SUBJECTS,
  TOP_FIVE_LIMITS,
} from "../netlify/functions/lib/top-five.mjs";

const ALGEBRA = PICK5_SUBJECTS[0];

const problem = (n) => ({
  title: `Problem title ${n}`,
  problem: `Solve 2x + ${n} = 11`,
  steps: [`Subtract ${n} from both sides.`, "Divide both sides by 2."],
  answer: `x = ${(11 - n) / 2}`,
});

test("normalizeSheet: padded text, a block of steps and a blank row return trimmed text, split steps and no blank row", () => {
  assert.deepEqual(
    normalizeSheet(ALGEBRA, {
      intro: " Start here. ",
      problems: [
        {
          title: " Two-step equation ",
          problem: " 2x + 3 = 11 ",
          steps: "Subtract 3.\r\n\r\nDivide by 2.\n",
          answer: "x = 4",
        },
        { title: "", problem: "   ", steps: ["", "  "], answer: "" },
      ],
    }),
    {
      ok: true,
      value: {
        intro: "Start here.",
        problems: [
          {
            title: "Two-step equation",
            problem: "2x + 3 = 11",
            steps: ["Subtract 3.", "Divide by 2."],
            answer: "x = 4",
            video: "",
          },
        ],
      },
    },
  );
});

test("normalizeSheet: math notation and line breaks inside a problem come back unchanged", () => {
  const text = "Solve for x:\n\\(\\frac{1}{2}x + 3 = 7\\)\nand check x² − 4 ≥ 0";
  const result = normalizeSheet(ALGEBRA, { problems: [{ problem: text, steps: ["$$x = 8$$"] }] });
  assert.deepEqual(
    { problem: result.value.problems[0].problem, steps: result.value.problems[0].steps },
    { problem: text, steps: ["$$x = 8$$"] },
  );
});

test("normalizeSheet: text longer than TOP_FIVE_LIMITS comes back cut to each limit", () => {
  const long = "x".repeat(5000);
  const { value } = normalizeSheet(ALGEBRA, {
    intro: long,
    problems: [{ title: long, problem: long, steps: [long], answer: long }],
  });
  const [p] = value.problems;
  assert.deepEqual(
    {
      intro: value.intro.length,
      title: p.title.length,
      problem: p.problem.length,
      step: p.steps[0].length,
      answer: p.answer.length,
    },
    {
      intro: TOP_FIVE_LIMITS.intro,
      title: TOP_FIVE_LIMITS.title,
      problem: TOP_FIVE_LIMITS.problem,
      step: TOP_FIVE_LIMITS.step,
      answer: TOP_FIVE_LIMITS.answer,
    },
  );
});

test("normalizeSheet: exactly five problems are accepted", () => {
  const result = normalizeSheet(ALGEBRA, { problems: [1, 2, 3, 4, 5].map(problem) });
  assert.equal(result.value.problems.length, 5);
});

test("normalizeSheet: a problem with only a title and 26 steps on another return one error each", () => {
  const result = normalizeSheet(ALGEBRA, {
    problems: [
      { title: "Only a title", steps: ["a step"] },
      { problem: "p", steps: Array.from({ length: 26 }, (_, i) => `step ${i}`) },
    ],
  });
  assert.deepEqual(result.errors, [
    "Algebra 1, problem 1 needs the problem itself or a YouTube link.",
    "Algebra 1, problem 2 has 26 steps. The limit is 25.",
  ]);
});

test("normalizeSheet: a problem list holding null and a bare string returns no problems", () => {
  assert.deepEqual(normalizeSheet(ALGEBRA, { problems: [null, "x"] }), {
    ok: true,
    value: { intro: "", problems: [] },
  });
});

test("normalizeSheet: no problems at all returns an empty sheet (the page shows its placeholder)", () => {
  assert.deepEqual(normalizeSheet(ALGEBRA, {}), { ok: true, value: { intro: "", problems: [] } });
});

test("isTopFiveAction only claims the Top Five actions", () => {
  assert.deepEqual(
    ["topFiveLoad", "topFiveSave", "login", "load", "save", "", undefined, "topfivesave"].map(
      isTopFiveAction,
    ),
    [true, true, false, false, false, false, false, false],
  );
});

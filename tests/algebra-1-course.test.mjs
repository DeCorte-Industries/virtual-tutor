// Algebra 1 course page scaffold (/algebra-1-tutor/): the data validator, the pure model the
// page draws, the shipped data file, and the page wiring. All fixture values are fake.
// Test names read: entry point + scenario + expected result.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

import { COURSE_LIMITS, validateCourse } from "../netlify/functions/lib/algebra-course.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// A script from public/js run on its own, the way pick5.test.mjs runs top-five.js.
function runScript(path) {
  const context = { document: {}, window: {} };
  context.globalThis = context;
  vm.runInNewContext(read(path), context);
  return context;
}
const { mwhCourse } = runScript("public/js/course-model.js");
// The script runs in its own realm; a JSON round trip gives plain objects deepEqual can compare.
const buildModel = (data) => JSON.parse(JSON.stringify(mwhCourse.buildCourseModel(data)));
const without = (object, key) => Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));
const { mwhKatex } = runScript("public/js/katex-loader.js");

const fakeProblem = (overrides = {}) => ({
  title: "Fake problem",
  problem: "Solve \\(2x = 8\\).",
  steps: ["Divide both sides by 2."],
  answer: "x = 4",
  video: "",
  ...overrides,
});
const fakeTopic = (id, problems = []) => ({ id, name: `Fake ${id}`, problems });
const fakeCourse = (topics, overrides = {}) => ({
  course: "Fake course",
  intro: "A fake intro line.",
  topics,
  ...overrides,
});
const errorsFor = (data) => validateCourse(data).errors ?? [];

const SHIPPED = JSON.parse(read("public/algebra-1-tutor/topics.json"));

// ---------- validateCourse ----------

test("validateCourse: a course with a full problem and an empty topic passes", () => {
  const data = fakeCourse([fakeTopic("fake-one", [fakeProblem()]), fakeTopic("fake-two")]);
  assert.deepEqual(validateCourse(data), { ok: true });
});

test("validateCourse: a topic with exactly 5 problems passes", () => {
  const data = fakeCourse([
    fakeTopic(
      "fake-one",
      Array.from({ length: 5 }, () => fakeProblem()),
    ),
  ]);
  assert.deepEqual(validateCourse(data), { ok: true });
});

test("validateCourse: a topic with 6 problems is rejected with the limit named", () => {
  const data = fakeCourse([
    fakeTopic(
      "fake-one",
      Array.from({ length: 6 }, () => fakeProblem()),
    ),
  ]);
  assert.deepEqual(errorsFor(data), [
    `topics[0].problems has 6 problems; the limit is ${COURSE_LIMITS.problemsPerTopic}.`,
  ]);
});

test("validateCourse: the per-topic cap is 5, whatever Pick 5! allows", () => {
  assert.equal(COURSE_LIMITS.problemsPerTopic, 5);
});

test("validateCourse: a problem with no steps field is rejected", () => {
  const withoutSteps = without(fakeProblem(), "steps");
  assert.deepEqual(errorsFor(fakeCourse([fakeTopic("fake-one", [withoutSteps])])), [
    "topics[0].problems[0].steps must be a list of text steps.",
  ]);
});

test("validateCourse: a problem with no title field is rejected", () => {
  const withoutTitle = without(fakeProblem(), "title");
  assert.deepEqual(errorsFor(fakeCourse([fakeTopic("fake-one", [withoutTitle])])), [
    "topics[0].problems[0].title must be text.",
  ]);
});

test("validateCourse: a problem with no problem text and no video is rejected", () => {
  const blank = fakeProblem({ problem: "  ", steps: [], answer: "" });
  assert.deepEqual(errorsFor(fakeCourse([fakeTopic("fake-one", [blank])])), [
    "topics[0].problems[0] needs the problem text or a video.",
  ]);
});

test("validateCourse: a video that is not an 11-character YouTube ID is rejected", () => {
  const data = fakeCourse([fakeTopic("fake-one", [fakeProblem({ video: "https://example.test/v" })])]);
  assert.deepEqual(errorsFor(data), [
    "topics[0].problems[0].video must be an 11-character YouTube ID, or empty.",
  ]);
});

test("validateCourse: a video-only problem with an 11-character ID passes", () => {
  const videoOnly = fakeProblem({ problem: "", steps: [], answer: "", video: "abcdefghijk" });
  assert.deepEqual(validateCourse(fakeCourse([fakeTopic("fake-one", [videoOnly])])), { ok: true });
});

test("validateCourse: a misspelled problem field is rejected as unknown", () => {
  const typo = { ...fakeProblem(), step: ["x"] };
  assert.deepEqual(errorsFor(fakeCourse([fakeTopic("fake-one", [typo])])), [
    'topics[0].problems[0] has an unknown field "step".',
  ]);
});

test("validateCourse: a topic with no id is rejected", () => {
  const withoutId = without(fakeTopic("fake-one"), "id");
  assert.deepEqual(errorsFor(fakeCourse([withoutId])), [
    `topics[0].id must be lowercase words joined by hyphens, up to ${COURSE_LIMITS.topicId} characters.`,
  ]);
});

test("validateCourse: a topic id with capitals or spaces is rejected", () => {
  assert.equal(errorsFor(fakeCourse([fakeTopic("Fake One")])).length, 1);
});

test("validateCourse: two topics with the same id are rejected", () => {
  assert.deepEqual(errorsFor(fakeCourse([fakeTopic("fake-one"), fakeTopic("fake-one")])), [
    'topics[1].id "fake-one" is used by two topics.',
  ]);
});

test("validateCourse: an empty topic name is rejected", () => {
  const topic = { ...fakeTopic("fake-one"), name: "   " };
  assert.deepEqual(errorsFor(fakeCourse([topic])), ["topics[0].name must not be empty."]);
});

test("validateCourse: topics that are not a list are rejected", () => {
  assert.deepEqual(errorsFor(fakeCourse("not a list")), [
    "The course data needs a non-empty list of topics.",
  ]);
});

test("validateCourse: a non-object is rejected without throwing", () => {
  assert.deepEqual(validateCourse(null), { ok: false, errors: ["The course data must be an object."] });
});

test("validateCourse: provisional must be true or false when present", () => {
  const topic = { ...fakeTopic("fake-one"), provisional: "yes" };
  assert.deepEqual(errorsFor(fakeCourse([topic])), ["topics[0].provisional must be true or false."]);
});

test("validateCourse: a notes field on the course is rejected as unknown", () => {
  assert.deepEqual(errorsFor(fakeCourse([fakeTopic("fake-one")], { notes: "internal only" })), [
    'The course data has an unknown field "notes".',
  ]);
});

test("validateCourse: a topic with a description of 400 characters or fewer passes", () => {
  const topic = {
    ...fakeTopic("fake-one"),
    description: "A unit blurb.".padEnd(COURSE_LIMITS.maxDescriptionChars, "x"),
  };
  assert.deepEqual(
    { limit: COURSE_LIMITS.maxDescriptionChars, result: validateCourse(fakeCourse([topic])) },
    { limit: 400, result: { ok: true } },
  );
});

test("validateCourse: a non-string description is rejected", () => {
  const topic = { ...fakeTopic("fake-one"), description: ["not text"] };
  assert.deepEqual(errorsFor(fakeCourse([topic])), ["topics[0].description must be text."]);
});

test("validateCourse: a description longer than 400 characters is rejected with the limit named", () => {
  const topic = { ...fakeTopic("fake-one"), description: "x".repeat(401) };
  assert.deepEqual(errorsFor(fakeCourse([topic])), [
    "topics[0].description is 401 characters; the limit is 400.",
  ]);
});

test("validateCourse: an omitted or empty description is accepted", () => {
  const omitted = fakeTopic("fake-one");
  const empty = { ...fakeTopic("fake-two"), description: "   " };
  assert.deepEqual(validateCourse(fakeCourse([omitted, empty])), { ok: true });
});

test("validateCourse: a topic field other than description is still rejected as unknown", () => {
  const topic = { ...fakeTopic("fake-one"), blurb: "internal only" };
  assert.deepEqual(errorsFor(fakeCourse([topic])), ['topics[0] has an unknown field "blurb".']);
});

// ---------- buildCourseModel ----------

const model = (topics) => buildModel(fakeCourse(topics));

test("buildCourseModel: a topic with no problems gets the coming-soon placeholder", () => {
  assert.equal(model([fakeTopic("fake-one")]).topics[0].placeholder, "Worked problems coming soon.");
});

test("buildCourseModel: a topic with a problem has no topic placeholder", () => {
  assert.equal(model([fakeTopic("fake-one", [fakeProblem()])]).topics[0].placeholder, "");
});

test("buildCourseModel: topics keep the order of the data", () => {
  const ids = model([fakeTopic("fake-c"), fakeTopic("fake-a"), fakeTopic("fake-b")]).topics.map((t) => t.id);
  assert.deepEqual(ids, ["fake-c", "fake-a", "fake-b"]);
});

test("buildCourseModel: topic numbers come from position, starting at 1", () => {
  const numbers = model([fakeTopic("fake-c"), fakeTopic("fake-a")]).topics.map((t) => t.number);
  assert.deepEqual(numbers, [1, 2]);
});

test("buildCourseModel: a topic's anchor comes from its id, so renaming does not change it", () => {
  const renamed = { id: "fake-one", name: "A brand new name", problems: [] };
  assert.equal(model([renamed]).topics[0].anchor, "topic-fake-one");
});

test("buildCourseModel: the intro and course name pass through unchanged", () => {
  const built = model([fakeTopic("fake-one")]);
  assert.deepEqual(
    { course: built.course, intro: built.intro },
    { course: "Fake course", intro: "A fake intro line." },
  );
});

test("buildCourseModel: a topic description is trimmed and passed through", () => {
  const topic = { ...fakeTopic("fake-one"), description: "  A unit blurb.  " };
  assert.equal(model([topic]).topics[0].description, "A unit blurb.");
});

test("buildCourseModel: an omitted or empty description is left off the topic", () => {
  const omitted = fakeTopic("fake-one");
  const empty = { ...fakeTopic("fake-two"), description: "   " };
  assert.deepEqual(
    model([omitted, empty]).topics.map((t) => Object.hasOwn(t, "description")),
    [false, false],
  );
});

test("buildCourseModel: an untitled problem is called Problem N", () => {
  const built = model([fakeTopic("fake-one", [fakeProblem({ title: "" }), fakeProblem({ title: "" })])]);
  assert.deepEqual(
    built.topics[0].problems.map((p) => p.title),
    ["Problem 1", "Problem 2"],
  );
});

test("buildCourseModel: a typed problem with no steps, answer or video is marked coming soon", () => {
  const bare = fakeProblem({ steps: [], answer: "", video: "" });
  assert.equal(model([fakeTopic("fake-one", [bare])]).topics[0].problems[0].soon, true);
});

test("buildCourseModel: a problem with steps has a solution and is not coming soon", () => {
  const { soon, hasSolution } = model([fakeTopic("fake-one", [fakeProblem()])]).topics[0].problems[0];
  assert.deepEqual({ soon, hasSolution }, { soon: false, hasSolution: true });
});

test("buildCourseModel: a typed problem with a video but no steps or answer is not coming soon", () => {
  const withVideo = fakeProblem({ steps: [], answer: "", video: "abcdefghijk" });
  assert.equal(model([fakeTopic("fake-one", [withVideo])]).topics[0].problems[0].soon, false);
});

test("buildCourseModel: a problem with an answer but no steps has a solution", () => {
  const answerOnly = fakeProblem({ steps: [], answer: "x = 4", video: "" });
  assert.equal(model([fakeTopic("fake-one", [answerOnly])]).topics[0].problems[0].hasSolution, true);
});

test("buildCourseModel: empty-string steps are dropped", () => {
  const padded = fakeProblem({ steps: ["Divide both sides by 2.", "", "Check the result."] });
  assert.deepEqual(model([fakeTopic("fake-one", [padded])]).topics[0].problems[0].steps, [
    "Divide both sides by 2.",
    "Check the result.",
  ]);
});

test("buildCourseModel: a problem's answer and video pass through unchanged", () => {
  const both = fakeProblem({ answer: "x = 4", video: "abcdefghijk" });
  const problem = model([fakeTopic("fake-one", [both])]).topics[0].problems[0];
  assert.deepEqual(
    { answer: problem.answer, video: problem.video },
    { answer: "x = 4", video: "abcdefghijk" },
  );
});

test("buildCourseModel: data with no topics list returns an error result", () => {
  assert.deepEqual(buildModel({ course: "x" }), {
    ok: false,
    error: "The Algebra 1 topic list is missing from the course data.",
  });
});

// ---------- The shipped data file ----------

test("topics.json: the shipped Algebra 1 data passes the validator", () => {
  assert.deepEqual(validateCourse(SHIPPED), { ok: true });
});

test("topics.json: the shipped data has no email address or phone number (the repo is public)", () => {
  const found = read("public/algebra-1-tutor/topics.json").match(
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\d{3}[-.\s]\d{3,4}[-.\s]\d{4}/gi,
  );
  assert.equal(found, null);
});

// ---------- Page wiring ----------

const page = read("public/algebra-1-tutor/index.html");
const home = read("public/index.html");

test("algebra-1-tutor page: it has one h1 and the canonical URL", () => {
  assert.deepEqual(
    {
      h1: page.match(/<h1[\s>]/g)?.length,
      canonical: page.match(/<link rel="canonical" href="([^"]+)"/)?.[1],
    },
    { h1: 1, canonical: "https://mathwithhenry.com/algebra-1-tutor/" },
  );
});

test("algebra-1-tutor page: its scripts load in dependency order", () => {
  const scripts = [...page.matchAll(/<script src="([^"]+)" defer><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(scripts, [
    "/js/top-five.js",
    "/js/katex-loader.js",
    "/js/course-model.js",
    "/js/course-page.js",
  ]);
});

test("algebra-1-tutor page: KaTeX is not loaded in the page head", () => {
  assert.doesNotMatch(page.slice(0, page.indexOf("</head>")), /katex|jsdelivr/i);
});

test("course-page.js: it fetches the data file the repo ships", () => {
  assert.match(read("public/js/course-page.js"), /const DATA_URL = "\/algebra-1-tutor\/topics\.json";/);
});

test("sitemap.xml: it lists the Algebra 1 page", () => {
  assert.match(read("public/sitemap.xml"), /<loc>https:\/\/mathwithhenry\.com\/algebra-1-tutor\/<\/loc>/);
});

test("the home page nav links to the Algebra 1 page", () => {
  const nav = home.slice(
    home.indexOf('id="navLinks"'),
    home.indexOf("</div>", home.indexOf('id="navLinks"')),
  );
  assert.match(nav, /<a href="\/algebra-1-tutor\/">Algebra 1<\/a>/);
});

test("the home page loads no script from /js/ (course and Pick 5! scripts stay off it)", () => {
  assert.equal((home.match(/<script src="\/js\/[^"]+"/g) || []).length, 0);
});

// ---------- Rendering a topic description ----------

// Enough of a DOM for course-page.js to draw one topic. fetch is the one mock
// (the outgoing request for topics.json). mwhKatex.typeset is a completion
// signal, not something the test asserts on.
class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.className = "";
    this.textContent = "";
    this.id = "";
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) {
    this.children = nodes;
  }
  find(predicate) {
    if (predicate(this)) return this;
    for (const child of this.children) {
      const found = child.find?.(predicate);
      if (found) return found;
    }
    return null;
  }
}

test("course-page.js: a topic description is rendered as text, not HTML", async () => {
  const introEl = new FakeElement("p");
  introEl.id = "courseIntro";
  const listEl = new FakeElement("ol");
  listEl.id = "topicList";
  const elements = { courseIntro: introEl, topicList: listEl };
  let finish;
  const drawn = new Promise((resolve) => {
    finish = resolve;
  });
  const context = {
    document: {
      getElementById: (id) => elements[id] ?? null,
      createElement: (tag) => new FakeElement(tag),
    },
    window: { location: { hash: "" } },
    console: { error() {}, warn() {} },
    fetch: async () => ({
      ok: true,
      json: async () => fakeCourse([{ ...fakeTopic("fake-one"), description: "<b>x</b>" }]),
    }),
  };
  context.globalThis = context;
  vm.runInNewContext(read("public/js/course-model.js"), context);
  context.mwhKatex = { typeset: async () => finish() };
  vm.runInNewContext(read("public/js/course-page.js"), context);
  await drawn;

  const description = listEl.find((el) => el.className === "topic-description");
  const topic = listEl.children[0];
  assert.deepEqual(
    {
      text: description?.textContent,
      hasBoldTag: Boolean(description?.find((el) => el.tagName === "B")),
      order: topic.children.map((el) => el.className),
    },
    {
      text: "<b>x</b>",
      hasBoldTag: false,
      order: ["topic-head", "topic-description", "tf-empty topic-soon"],
    },
  );
});

test("no course script writes HTML strings into the page", () => {
  const files = ["course-model.js", "course-page.js", "katex-loader.js"];
  const offenders = files.filter((f) =>
    /innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(read(`public/js/${f}`)),
  );
  assert.deepEqual(offenders, []);
});

// ---------- KaTeX loader ----------

test("mwhKatex.needsMath: text with a \\( \\) delimiter needs math", () => {
  assert.equal(mwhKatex.needsMath("Solve \\(2x = 8\\)."), true);
});

test("mwhKatex.needsMath: a price with a single dollar sign does not need math", () => {
  assert.equal(mwhKatex.needsMath("It costs $50 per hour."), false);
});

test("mwhKatex loader: its pinned version and SRI hashes match the Pick 5! loader in top-five.js", () => {
  const pick5 = read("public/js/top-five.js");
  const mine = read("public/js/katex-loader.js");
  const facts = (source) => ({
    base: source.match(/const KATEX = "([^"]+)"/)?.[1],
    hashes: [...source.matchAll(/"(sha384-[^"]+)"/g)].map((m) => m[1]),
    files: [...source.matchAll(/"((?:contrib\/)?(?:katex|auto-render)\.min\.(?:css|js))"/g)].map((m) => m[1]),
  });
  assert.deepEqual(facts(mine), facts(pick5));
});

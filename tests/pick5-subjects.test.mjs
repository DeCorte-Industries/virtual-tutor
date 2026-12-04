// Pick 5! per subject (PR #28): the subject registry and slug check, the per-subject blob key,
// and the read fallback to the legacy single "topFive" key for Algebra 1. Pure logic first,
// then the load/save I/O against in-memory stores (fakes, not mocks: tests read their state,
// never their calls), then the read consistency (public eventual, admin strong) against a fake
// that lags like Blobs replicas do.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ADMIN_READ,
  findPick5Subject,
  handlePublicTopFive,
  handleTopFiveAction,
  LEGACY_TOP_FIVE_KEY,
  loadSheet,
  normalizeSheet,
  PICK5_SUBJECTS,
  PUBLIC_READ,
  pick5Key,
  resolveSheet,
  saveSheet,
  shouldReadLegacy,
} from "../netlify/functions/lib/top-five.mjs";

const NOW = new Date("2026-12-03T23:00:00.000Z");
const ALGEBRA = PICK5_SUBJECTS[0];
// A second valid subject, as a future registry entry would look. Pure functions take it directly.
const GEOMETRY = Object.freeze({ slug: "geometry", name: "Geometry", page: "/geometry-tutor/" });

function memoryStore(initial = {}) {
  const data = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    data,
    async get(key, options) {
      if (!data.has(key)) return null;
      return options?.type === "json" ? JSON.parse(data.get(key)) : data.get(key);
    },
    async setJSON(key, value) {
      data.set(key, JSON.stringify(value));
    },
  };
}

const stored = (key, store) => (store.data.has(key) ? JSON.parse(store.data.get(key)) : null);

const problem = (text) => ({ title: "", problem: text, steps: [], answer: "", video: "" });

const legacyRecord = (subjects) => ({ subjects, updatedAt: "2026-11-20T12:00:00.000Z" });
const legacyAlgebra = legacyRecord([
  { id: "algebra-1", name: "Algebra 1", intro: "Old intro", problems: [problem("2x = 8")] },
]);
const newAlgebra = {
  intro: "New intro",
  problems: [problem("3x = 9")],
  updatedAt: "2026-12-03T22:00:00.000Z",
};

// ---------- Registry and slug check ----------

test("findPick5Subject: the algebra-1 slug returns the Algebra 1 registry entry", () => {
  assert.deepEqual(findPick5Subject("algebra-1"), {
    slug: "algebra-1",
    name: "Algebra 1",
    page: "/algebra-1-tutor/",
  });
});

test("findPick5Subject: slugs outside the registry, key-like strings and non-strings return null", () => {
  const tried = ["geometry", "Algebra-1", "algebra-1/../content", "../topFive", "", null, undefined, 7, {}];
  assert.deepEqual(
    tried.map((slug) => findPick5Subject(slug)),
    tried.map(() => null),
  );
});

test("findPick5Subject: a slug in a given registry returns that registry's entry", () => {
  assert.equal(findPick5Subject("geometry", [ALGEBRA, GEOMETRY]), GEOMETRY);
});

test("pick5Key: a subject's blob key is pick5/ plus its slug", () => {
  assert.equal(pick5Key(ALGEBRA), "pick5/algebra-1");
});

test("normalizeSheet: six problems are rejected with the subject's name and the limit", () => {
  const six = Array.from({ length: 6 }, (_, i) => problem(`${i} + 1`));
  assert.deepEqual(normalizeSheet(ALGEBRA, { problems: six }), {
    ok: false,
    errors: ["Algebra 1 has 6 problems. Pick 5! holds up to 5."],
  });
});

test("normalizeSheet: input that is not an object is rejected with a message", () => {
  assert.deepEqual(normalizeSheet(ALGEBRA, undefined), {
    ok: false,
    errors: ["The Pick 5! data is missing."],
  });
});

// ---------- Choosing between the per-subject and legacy records (pure) ----------

test("resolveSheet: new key absent and legacy present returns the legacy Algebra 1 problems", () => {
  assert.deepEqual(resolveSheet(ALGEBRA, null, legacyAlgebra), {
    subject: "algebra-1",
    name: "Algebra 1",
    intro: "Old intro",
    problems: [problem("2x = 8")],
    updatedAt: "2026-11-20T12:00:00.000Z",
  });
});

test("resolveSheet: new key present wins over the legacy record", () => {
  assert.deepEqual(resolveSheet(ALGEBRA, newAlgebra, legacyAlgebra), {
    subject: "algebra-1",
    name: "Algebra 1",
    intro: "New intro",
    problems: [problem("3x = 9")],
    updatedAt: "2026-12-03T22:00:00.000Z",
  });
});

test("resolveSheet: another valid subject with no saved key does not fall back to legacy", () => {
  const legacyWithGeometry = legacyRecord([
    { id: "geometry", name: "Geometry", intro: "", problems: [problem("angle sum")] },
  ]);
  assert.deepEqual(resolveSheet(GEOMETRY, null, legacyWithGeometry), {
    subject: "geometry",
    name: "Geometry",
    intro: "",
    problems: [],
    updatedAt: null,
  });
});

test("resolveSheet: both keys missing returns an empty Algebra 1 sheet", () => {
  assert.deepEqual(resolveSheet(ALGEBRA, null, null), {
    subject: "algebra-1",
    name: "Algebra 1",
    intro: "",
    problems: [],
    updatedAt: null,
  });
});

test("resolveSheet: a malformed legacy record returns an empty sheet", () => {
  const malformed = ["just text", [1, 2], { subjects: "not a list" }, { subjects: [null, 5, "x"] }];
  assert.deepEqual(
    malformed.map((legacy) => resolveSheet(ALGEBRA, null, legacy).problems),
    [[], [], [], []],
  );
});

test("resolveSheet: a legacy record with no algebra-1 entry returns an empty sheet", () => {
  const otherOnly = legacyRecord([{ id: "pre-calculus", name: "Pre-Calculus", problems: [problem("f(x)")] }]);
  assert.deepEqual(resolveSheet(ALGEBRA, null, otherOnly).problems, []);
});

test("resolveSheet: a per-subject value that is not a record falls back to legacy", () => {
  assert.deepEqual(resolveSheet(ALGEBRA, ["not", "a", "record"], legacyAlgebra).problems, [
    problem("2x = 8"),
  ]);
});

test("resolveSheet: a saved record that no longer validates is shown untouched, not hidden", () => {
  const sixSaved = { intro: "", problems: Array.from({ length: 6 }, (_, i) => problem(`p${i}`)) };
  assert.equal(resolveSheet(ALGEBRA, sixSaved, null).problems.length, 6);
});

test("shouldReadLegacy: a saved per-subject record means the legacy key is not read", () => {
  assert.equal(shouldReadLegacy(ALGEBRA, newAlgebra), false);
});

test("shouldReadLegacy: Algebra 1 with no saved record reads the legacy key", () => {
  assert.equal(shouldReadLegacy(ALGEBRA, null), true);
});

// ---------- Load and save (I/O on an in-memory store) ----------

test("loadSheet: only the legacy key stored returns the legacy problems", async () => {
  const store = memoryStore({ [LEGACY_TOP_FIVE_KEY]: legacyAlgebra });
  assert.deepEqual((await loadSheet(store, ALGEBRA, ADMIN_READ)).problems, [problem("2x = 8")]);
});

test("saveSheet: a valid save writes pick5/algebra-1 and leaves the legacy key as it was", async () => {
  const store = memoryStore({ [LEGACY_TOP_FIVE_KEY]: legacyAlgebra });
  await saveSheet(store, ALGEBRA, { intro: "Fresh", problems: [problem("5x = 10")] }, NOW);
  assert.deepEqual(
    { perSubject: stored("pick5/algebra-1", store), legacy: stored(LEGACY_TOP_FIVE_KEY, store) },
    {
      perSubject: { intro: "Fresh", problems: [problem("5x = 10")], updatedAt: NOW.toISOString() },
      legacy: legacyAlgebra,
    },
  );
});

test("saveSheet: an invalid save writes nothing", async () => {
  const store = memoryStore();
  const six = Array.from({ length: 6 }, (_, i) => problem(`${i}`));
  await saveSheet(store, ALGEBRA, { problems: six }, NOW);
  assert.deepEqual([...store.data.keys()], []);
});

test("loadSheet: after a save, the saved sheet is returned instead of legacy", async () => {
  const store = memoryStore({ [LEGACY_TOP_FIVE_KEY]: legacyAlgebra });
  await saveSheet(store, ALGEBRA, { intro: "Fresh", problems: [problem("5x = 10")] }, NOW);
  assert.deepEqual((await loadSheet(store, ALGEBRA, ADMIN_READ)).problems, [problem("5x = 10")]);
});

test("handleTopFiveAction: an unknown subject slug returns 400 and writes no key", async () => {
  const store = memoryStore();
  const result = await handleTopFiveAction(
    store,
    { action: "topFiveSave", subject: "../content", topFive: { problems: [problem("x")] } },
    NOW,
  );
  assert.deepEqual(
    { result, keys: [...store.data.keys()] },
    { result: { status: 400, body: { error: "Unknown Pick 5! subject." } }, keys: [] },
  );
});

test("handleTopFiveAction: a load with no subject returns 400", async () => {
  assert.deepEqual(await handleTopFiveAction(memoryStore(), { action: "topFiveLoad" }), {
    status: 400,
    body: { error: "Unknown Pick 5! subject." },
  });
});

test("handleTopFiveAction: a valid subject with an unknown action returns 400 Unknown action", async () => {
  assert.deepEqual(
    await handleTopFiveAction(memoryStore(), { action: "topFiveDrop", subject: "algebra-1" }),
    {
      status: 400,
      body: { error: "Unknown action" },
    },
  );
});

test("handlePublicTopFive: no subject returns the registry's slugs, names and pages", async () => {
  assert.deepEqual(await handlePublicTopFive(memoryStore(), null), {
    status: 200,
    body: { subjects: [{ slug: "algebra-1", name: "Algebra 1", page: "/algebra-1-tutor/" }] },
  });
});

// ---------- Read consistency ----------

// Models how Blobs replicas behave: a write lands on the primary at once, but an eventual read
// (the default) is served from a replica that still holds the earlier snapshot, and only a read
// that asks for consistency "strong" sees the primary.
function laggingStore({ replica, primary }) {
  const toMap = (obj) => new Map(Object.entries(obj).map(([k, v]) => [k, JSON.stringify(v)]));
  const replicaData = toMap(replica);
  const primaryData = toMap(primary);
  return {
    async get(key, options) {
      const data = options?.consistency === "strong" ? primaryData : replicaData;
      return data.has(key) ? JSON.parse(data.get(key)) : null;
    },
  };
}

const lagging = () =>
  laggingStore({
    replica: { "pick5/algebra-1": { ...newAlgebra, intro: "Before the save" } },
    primary: { "pick5/algebra-1": { ...newAlgebra, intro: "After the save" } },
  });

test("handlePublicTopFive: a save the replicas haven't received yet is not shown (eventual read)", async () => {
  const result = await handlePublicTopFive(lagging(), "algebra-1");
  assert.equal(result.body.intro, "Before the save");
});

test("handleTopFiveAction: the editor's load shows a save the replicas haven't received yet (strong read)", async () => {
  const result = await handleTopFiveAction(lagging(), { action: "topFiveLoad", subject: "algebra-1" });
  assert.equal(result.body.topFive.intro, "After the save");
});

test("handleTopFiveAction: the editor's load follows the legacy key with the same strong read", async () => {
  const store = laggingStore({ replica: {}, primary: { [LEGACY_TOP_FIVE_KEY]: legacyAlgebra } });
  const result = await handleTopFiveAction(store, { action: "topFiveLoad", subject: "algebra-1" });
  assert.equal(result.body.topFive.intro, "Old intro");
});

test("loadSheet: the public read is eventual and the editor read is strong, by name", () => {
  assert.deepEqual({ public: PUBLIC_READ, admin: ADMIN_READ }, { public: "eventual", admin: "strong" });
});

test("loadSheet: a missing or unknown consistency rejects instead of choosing one", async () => {
  const outcomes = [];
  for (const consistency of [undefined, "fast"]) {
    outcomes.push(await loadSheet(memoryStore(), ALGEBRA, consistency).catch((err) => err.message));
  }
  assert.deepEqual(outcomes, ["Unknown read consistency: undefined", "Unknown read consistency: fast"]);
});

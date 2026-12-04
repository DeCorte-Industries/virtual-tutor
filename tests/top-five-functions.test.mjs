// End-to-end tests for Pick 5! (per subject since PR #28) through the real Netlify Functions
// (/api/admin and /api/top-five), backed by @netlify/blobs' local server. Each test that reads
// saved data starts from a clean slate with reset().
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { getStore } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";

const PASSWORD = "fake-password";
const TOKEN = "fake-token";
let server;
let dir;
let admin;
let topFive;
let store;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "top-five-blobs-"));
  server = new BlobsServer({ directory: dir, token: TOKEN });
  const { port } = await server.start();
  const edgeURL = `http://localhost:${port}`;
  const context = { siteID: "fake-site-id", token: TOKEN, edgeURL, uncachedEdgeURL: edgeURL };
  const env = new Map([
    ["ADMIN_PASSWORD", PASSWORD],
    ["NETLIFY_BLOBS_CONTEXT", Buffer.from(JSON.stringify(context)).toString("base64")],
  ]);
  globalThis.Netlify = { env: { get: (key) => env.get(key), has: (key) => env.has(key) } };
  admin = (await import("../netlify/functions/admin.mjs")).default;
  topFive = (await import("../netlify/functions/top-five.mjs")).default;
  store = getStore("site");
});

after(async () => {
  await server.stop();
  await rm(dir, { recursive: true, force: true });
  delete globalThis.Netlify;
});

const post = (body) =>
  admin(new Request("http://localhost/api/admin", { method: "POST", body: JSON.stringify(body) }));

const PUBLIC_URL = "http://localhost/api/top-five?subject=algebra-1";
const getPublic = async (url = PUBLIC_URL) => {
  const res = await topFive(new Request(url));
  return { status: res.status, body: await res.json() };
};

const NEW_KEY = "pick5/algebra-1";
const LEGACY_KEY = "topFive";
const reset = () => Promise.all([store.delete(NEW_KEY), store.delete(LEGACY_KEY), store.delete("content")]);

const algebra = {
  intro: "Linear equations first.",
  problems: [
    {
      title: "Two steps",
      problem: "2x + 3 = 11",
      steps: ["Subtract 3.", "Divide by 2."],
      answer: "x = 4",
    },
  ],
};
const save = (topFive, subject = "algebra-1") =>
  post({ password: PASSWORD, action: "topFiveSave", subject, topFive });

const legacy = {
  subjects: [
    {
      id: "algebra-1",
      name: "Algebra 1",
      intro: "Saved before PR #28",
      problems: [{ title: "Legacy", problem: "4x = 8", steps: ["Divide by 4."], answer: "x = 2", video: "" }],
    },
  ],
  updatedAt: "2026-11-20T12:00:00.000Z",
};

test("GET /api/top-five?subject=algebra-1 with nothing saved returns an empty Algebra 1 sheet", async () => {
  await reset();
  assert.deepEqual(await getPublic(), {
    status: 200,
    body: { subject: "algebra-1", name: "Algebra 1", intro: "", problems: [], updatedAt: null },
  });
});

test("GET /api/top-five with no subject returns the subject list", async () => {
  assert.deepEqual(await getPublic("http://localhost/api/top-five"), {
    status: 200,
    body: { subjects: [{ slug: "algebra-1", name: "Algebra 1", page: "/algebra-1-tutor/" }] },
  });
});

test("GET /api/top-five with an unknown subject returns 400", async () => {
  assert.deepEqual(await getPublic("http://localhost/api/top-five?subject=..%2FadminPassword"), {
    status: 400,
    body: { error: "Unknown Pick 5! subject." },
  });
});

test("GET /api/top-five?subject=algebra-1 with only the legacy key shows the legacy problems", async () => {
  await reset();
  await store.setJSON(LEGACY_KEY, legacy);
  assert.deepEqual((await getPublic()).body.problems, legacy.subjects[0].problems);
});

test("topFiveSave then GET: visitors see the save, and the legacy key is left in place", async () => {
  await reset();
  await store.setJSON(LEGACY_KEY, legacy);
  await save(algebra);
  assert.deepEqual(
    {
      shown: (await getPublic()).body.problems[0].answer,
      legacy: await store.get(LEGACY_KEY, { type: "json", consistency: "strong" }),
    },
    { shown: "x = 4", legacy },
  );
});

test("Pick 5 admin actions without the right password return 401 and save nothing", async () => {
  await reset();
  const statuses = [];
  for (const password of [undefined, "wrong"]) {
    const res = await post({ password, action: "topFiveSave", subject: "algebra-1", topFive: algebra });
    statuses.push(res.status);
  }
  assert.deepEqual(
    { statuses, saved: await store.get(NEW_KEY, { type: "json", consistency: "strong" }) },
    { statuses: [401, 401], saved: null },
  );
});

test("topFiveSave with an unknown subject returns 400 and writes no key for it", async () => {
  const res = await save(algebra, "geometry");
  assert.deepEqual(
    {
      status: res.status,
      written: await store.get("pick5/geometry", { type: "json", consistency: "strong" }),
    },
    { status: 400, written: null },
  );
});

test("topFiveLoad after a save returns the same sheet the save returned", async () => {
  await reset();
  const saved = await (await save(algebra)).json();
  const loaded = await (
    await post({ password: PASSWORD, action: "topFiveLoad", subject: "algebra-1" })
  ).json();
  assert.deepEqual(loaded.topFive, saved.topFive);
});

test("an invalid Pick 5 save returns 400 with Henry-readable errors and keeps the last save", async () => {
  await reset();
  await save(algebra);
  const six = Array.from({ length: 6 }, (_, i) => ({ problem: `${i} + 1`, steps: ["add"] }));
  const res = await save({ problems: six });
  assert.deepEqual(
    { status: res.status, error: (await res.json()).error, kept: (await getPublic()).body.problems.length },
    { status: 400, error: "Algebra 1 has 6 problems. Pick 5! holds up to 5.", kept: 1 },
  );
});

test("saving the verse and notes does not touch Pick 5, and vice versa", async () => {
  await reset();
  await save(algebra);
  await post({ password: PASSWORD, action: "save", verseText: "", mathNote: "Quiz Friday", otherNote: "" });
  await save(algebra);
  const content = await (await post({ password: PASSWORD, action: "load" })).json();
  assert.deepEqual(
    { answer: (await getPublic()).body.problems[0].answer, mathNote: content.content.mathNote },
    { answer: "x = 4", mathNote: "Quiz Friday" },
  );
});

test("unknown admin actions are still rejected", async () => {
  const res = await post({ password: PASSWORD, action: "topFiveDelete", subject: "algebra-1" });
  assert.equal(res.status, 400);
});

test("Pick 5 video links saved in /admin/ reach /api/top-five as video IDs only (#18)", async () => {
  await reset();
  await save({
    problems: [
      { title: "Typed and filmed", problem: "2x + 3 = 11", video: "https://youtu.be/dQw4w9WgXcQ?si=share" },
      { title: "Filmed only", video: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" },
      { title: "Typed only", problem: "3x = 9" },
    ],
  });
  assert.deepEqual(
    (await getPublic()).body.problems.map((p) => [p.title, p.video]),
    [
      ["Typed and filmed", "dQw4w9WgXcQ"],
      ["Filmed only", "aqz-KE-bpKQ"],
      ["Typed only", ""],
    ],
  );
});

test("a Pick 5 save with a link that isn't YouTube returns 400 and keeps the last save", async () => {
  await reset();
  await save(algebra);
  const bad = await save({ problems: [{ problem: "x", video: "https://example.com/v" }] });
  assert.deepEqual(
    { status: bad.status, kept: (await getPublic()).body.problems.length },
    { status: 400, kept: 1 },
  );
});

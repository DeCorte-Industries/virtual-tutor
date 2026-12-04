// Admin password change (issue #20) end to end through the real /api/admin function, backed by
// @netlify/blobs' local server (no mocks). Fake passwords only; each test uses its own client IP.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { getStore } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";

const BOOTSTRAP = "fake-bootstrap-pass";
const NEW = "fake-new-pass";
const TOKEN = "fake-token";
const HASH_KEY = "adminPassword";
let server;
let dir;
let admin;
let store;
let ipCounter = 0;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "admin-password-blobs-"));
  server = new BlobsServer({ directory: dir, token: TOKEN });
  const { port } = await server.start();
  const edgeURL = `http://localhost:${port}`;
  // uncachedEdgeURL is required for consistency: "strong" reads (@netlify/blobs 8.2.0).
  // Production Functions inject it; the local BlobsServer is always strongly consistent, so
  // these tests confirm the strong read is accepted, not that they close a 60s edge lag.
  const context = { siteID: "fake-site-id", token: TOKEN, edgeURL, uncachedEdgeURL: edgeURL };
  const env = new Map([
    ["ADMIN_PASSWORD", BOOTSTRAP],
    ["NETLIFY_BLOBS_CONTEXT", Buffer.from(JSON.stringify(context)).toString("base64")],
  ]);
  globalThis.Netlify = { env: { get: (key) => env.get(key), has: (key) => env.has(key) } };
  const adminModule = await import("../netlify/functions/admin.mjs");
  admin = adminModule.default;
  // Fake sleep so the suite does not spend ~11s in real setTimeout. Never asserted on.
  adminModule.runtime.sleep = async () => {};
  store = getStore("site");
});

beforeEach(async () => {
  await store.delete(HASH_KEY);
});

after(async () => {
  await server.stop();
  await rm(dir, { recursive: true, force: true });
  delete globalThis.Netlify;
});

const newClientIp = () => `198.51.100.${++ipCounter}`;
const post = (body, ip, deploy = { context: "production" }) =>
  admin(new Request("http://localhost/api/admin", { method: "POST", body: JSON.stringify(body) }), {
    ip,
    deploy,
  });
const login = (password, ip = newClientIp()) => post({ password, action: "login" }, ip);
const changeFromBootstrap = (ip = newClientIp()) =>
  post(
    {
      password: BOOTSTRAP,
      action: "changePassword",
      currentPassword: BOOTSTRAP,
      newPassword: NEW,
      confirmPassword: NEW,
    },
    ip,
  );

test("/api/admin login with no stored hash accepts ADMIN_PASSWORD (bootstrap)", async () => {
  assert.equal((await login(BOOTSTRAP)).status, 200);
});

test("/api/admin changePassword from bootstrap returns ok", async () => {
  const res = await changeFromBootstrap();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test("/api/admin changePassword stores a salted hash and never the password", async () => {
  await changeFromBootstrap();
  const raw = await store.get(HASH_KEY);
  assert.equal(raw.includes(NEW), false);
  assert.equal(raw.includes(Buffer.from(NEW).toString("base64")), false);
  const record = JSON.parse(raw);
  assert.equal(record.algorithm, "scrypt");
  assert.ok(Buffer.from(record.salt, "base64").length >= 16);
  assert.ok(Buffer.from(record.hash, "base64").length >= 32);
});

test("/api/admin login after a change accepts the new password with no deploy", async () => {
  await changeFromBootstrap();
  assert.equal((await login(NEW)).status, 200);
});

test("/api/admin login after a change rejects ADMIN_PASSWORD (stored hash wins)", async () => {
  await changeFromBootstrap();
  assert.equal((await login(BOOTSTRAP)).status, 401);
});

test("/api/admin login after a second change rejects the previous password", async () => {
  await changeFromBootstrap();
  const ip = newClientIp();
  const second = { currentPassword: NEW, newPassword: "fake-newer-pass", confirmPassword: "fake-newer-pass" };
  assert.equal((await post({ password: NEW, action: "changePassword", ...second }, ip)).status, 200);
  assert.equal((await login(NEW)).status, 401);
});

test("/api/admin changePassword with a wrong current password returns 403", async () => {
  const res = await post({
    password: BOOTSTRAP,
    action: "changePassword",
    currentPassword: "fake-wrong-pass",
    newPassword: NEW,
    confirmPassword: NEW,
  });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, "Current password is not correct.");
});

test("/api/admin changePassword when the new entries differ returns 400 and stores nothing", async () => {
  const res = await post(
    {
      password: BOOTSTRAP,
      action: "changePassword",
      currentPassword: BOOTSTRAP,
      newPassword: NEW,
      confirmPassword: "fake-new-pasz",
    },
    newClientIp(),
  );
  assert.equal(res.status, 400);
  assert.equal(await store.get(HASH_KEY), null);
});

test("/api/admin after five wrong passwords from one client returns 429 even for the right one", async () => {
  const ip = newClientIp();
  for (let i = 0; i < 5; i++) assert.equal((await login("fake-wrong-pass", ip)).status, 401);
  const res = await login(BOOTSTRAP, ip);
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("Retry-After")) > 0);
});

test("/api/admin lockout of one client does not block another client", async () => {
  const ip = newClientIp();
  for (let i = 0; i < 5; i++) await login("fake-wrong-pass", ip);
  assert.equal((await login(BOOTSTRAP, newClientIp())).status, 200);
});

test("/api/admin after the stored hash blob is deleted accepts ADMIN_PASSWORD again (recovery)", async () => {
  await changeFromBootstrap();
  await store.delete(HASH_KEY);
  assert.equal((await login(BOOTSTRAP)).status, 200);
});

test("/api/admin with a damaged stored record fails closed with 500", async () => {
  await store.setJSON(HASH_KEY, { algorithm: "plaintext", password: "fake-junk" });
  assert.equal((await login(BOOTSTRAP)).status, 500);
});

test("/api/admin changePassword outside production returns 403 and leaves the hash unchanged", async () => {
  const previewIp = newClientIp();
  const branchIp = newClientIp();
  const preview = await post(
    {
      password: BOOTSTRAP,
      action: "changePassword",
      currentPassword: BOOTSTRAP,
      newPassword: NEW,
      confirmPassword: NEW,
    },
    previewIp,
    { context: "deploy-preview" },
  );
  assert.equal(preview.status, 403);
  assert.equal((await preview.json()).error, "Password changes are only allowed on the live site");
  assert.equal(await store.get(HASH_KEY), null);

  const branch = await post(
    {
      password: BOOTSTRAP,
      action: "changePassword",
      currentPassword: BOOTSTRAP,
      newPassword: NEW,
      confirmPassword: NEW,
    },
    branchIp,
    { context: "branch-deploy" },
  );
  assert.equal(branch.status, 403);
  assert.equal(await store.get(HASH_KEY), null);

  const live = await post(
    {
      password: BOOTSTRAP,
      action: "changePassword",
      currentPassword: BOOTSTRAP,
      newPassword: NEW,
      confirmPassword: NEW,
    },
    newClientIp(),
    { context: "production" },
  );
  assert.equal(live.status, 200);
  assert.notEqual(await store.get(HASH_KEY), null);
});

test("/admin/ page has a change-password form with current, new and confirm fields", () => {
  const html = readFileSync(new URL("../public/admin/index.html", import.meta.url), "utf8");
  const form = html.match(/<form id="passwordForm"[\s\S]*?<\/form>/)?.[0] ?? "";
  assert.match(form, /id="currentPassword" type="password" autocomplete="current-password"/);
  assert.match(form, /id="newPassword" type="password" autocomplete="new-password" minlength="10"/);
  assert.match(form, /id="confirmPassword" type="password" autocomplete="new-password" minlength="10"/);
});

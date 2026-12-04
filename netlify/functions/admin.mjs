import { randomBytes } from "node:crypto";
import { getStore } from "@netlify/blobs";

import {
  authenticate,
  lockoutClientId,
  lockoutState,
  planPasswordChange,
  recordFailedAttempt,
  SALT_BYTES,
} from "./lib/admin-password.mjs";
import {
  clearLockout,
  loadHashRecord,
  loadLockout,
  saveHashRecord,
  saveLockout,
} from "./lib/admin-password-store.mjs";
import { handleVideosAction } from "./lib/everyday-videos.mjs";
import { handleTopFiveAction, isTopFiveAction } from "./lib/top-five.mjs";

const LIMITS = { verseText: 600, verseRef: 80, note: 1500 };

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });

// Tests may replace sleep with a no-op. Production always uses this setTimeout.
export const runtime = {
  sleep: (delayMs) => new Promise((r) => setTimeout(r, delayMs)),
};

function lockedOut(retryAfterMs) {
  const minutes = Math.ceil(retryAfterMs / 60000);
  return json(
    { error: `Too many incorrect passwords. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` },
    429,
    { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) },
  );
}

// Counts a failed password for this client, then waits delayMs to slow down guessing.
async function failAttempt(store, clientId, lockRecord, nowMs) {
  const { lockRecord: next, delayMs } = recordFailedAttempt(lockRecord, nowMs);
  await saveLockout(store, clientId, next);
  await runtime.sleep(delayMs);
}

const clean = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");

// POST /api/admin  { password, action: "login" | "load" | "save" | "changePassword" | ..., ...fields }
export default async (req, context) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }

  const store = getStore("site");
  const nowMs = Date.now();
  const clientId = lockoutClientId(context?.ip);
  const lockRecord = await loadLockout(store, clientId);
  const lock = lockoutState(lockRecord, nowMs);
  if (lock.locked) return lockedOut(lock.retryAfterMs);

  // Admin password (#20): a stored salted hash wins; ADMIN_PASSWORD only works while none is stored.
  const envPassword = Netlify.env.get("ADMIN_PASSWORD");
  let hashRecord;
  let auth;
  try {
    hashRecord = await loadHashRecord(store);
    auth = authenticate({ candidate: body.password, hashRecord, envPassword });
  } catch (err) {
    console.error(`Admin sign-in failed closed: ${err.name}: ${err.message}`);
    return json({ error: "The admin password store can't be read. See the README recovery steps." }, 500);
  }

  if (!auth.ok) {
    await failAttempt(store, clientId, lockRecord, nowMs);
    return json({ error: "Incorrect password" }, 401);
  }
  if (lockRecord) await clearLockout(store, clientId);

  if (body.action === "changePassword") {
    // Previews share the production "site" store, so password changes are only allowed in production.
    // Failed-sign-in lockouts still apply on previews; this check is after auth and does not skip them.
    if (context?.deploy?.context !== "production") {
      return json({ error: "Password changes are only allowed on the live site" }, 403);
    }
    const plan = planPasswordChange({
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      confirmPassword: body.confirmPassword,
      hashRecord,
      envPassword,
      saltBuffer: randomBytes(SALT_BYTES),
    });
    if (!plan.ok) return json({ error: plan.error }, plan.reason === "wrongCurrent" ? 403 : 400);
    await saveHashRecord(store, plan.hashRecord);
    return json({ ok: true });
  }

  // Everyday math videos (#12): actions "loadVideos" and "saveVideos".
  const videosResult = await handleVideosAction(store, body);
  if (videosResult) return json(videosResult.body, videosResult.status);

  if (body.action === "login" || body.action === "load") {
    return json({ ok: true, content: (await store.get("content", { type: "json" })) || {} });
  }

  if (body.action === "save") {
    const verseText = clean(body.verseText, LIMITS.verseText);
    const verseRef = clean(body.verseRef, LIMITS.verseRef);
    const content = {
      verse: verseText ? { text: verseText, ref: verseRef } : null,
      mathNote: clean(body.mathNote, LIMITS.note),
      otherNote: clean(body.otherNote, LIMITS.note),
      updatedAt: new Date().toISOString(),
    };
    await store.setJSON("content", content);
    return json({ ok: true, content });
  }

  // Pick 5 (#13, renamed in #18; per subject in PR #28) has its own blob keys and actions; see
  // netlify/functions/lib/top-five.mjs. An unknown subject slug is a 400 there.
  if (isTopFiveAction(body.action)) {
    const result = await handleTopFiveAction(store, body);
    return json(result.body, result.status);
  }

  return json({ error: "Unknown action" }, 400);
};

export const config = { path: "/api/admin" };

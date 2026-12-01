// Pure admin password rules (issue #20): hashing, verify, bootstrap precedence, change, lockout.
// No mocks: every function takes its inputs and returns a decision. Fake passwords only.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  authenticate,
  FAILED_ATTEMPT_DELAY_MS,
  hashPassword,
  InvalidHashRecordError,
  LOCKOUT_MS,
  lockoutClientId,
  lockoutState,
  MAX_FAILED_ATTEMPTS,
  planPasswordChange,
  recordFailedAttempt,
  verifyPassword,
} from "../netlify/functions/lib/admin-password.mjs";

const OLD = "fake-old-pass";
const NEW = "fake-new-pass";
const BOOTSTRAP = "fake-bootstrap-pass";
const SALT_A = Buffer.alloc(16, 0xa1);
const SALT_B = Buffer.alloc(16, 0xb2);
const oldRecord = hashPassword(OLD, SALT_A);

const change = (overrides) =>
  planPasswordChange({
    currentPassword: OLD,
    newPassword: NEW,
    confirmPassword: NEW,
    hashRecord: oldRecord,
    envPassword: undefined,
    saltBuffer: SALT_B,
    ...overrides,
  });

// ---------- hashPassword / verifyPassword ----------

test("verifyPassword with the right password returns true", () => {
  assert.equal(verifyPassword(OLD, oldRecord), true);
});

test("verifyPassword with a wrong password returns false", () => {
  assert.equal(verifyPassword("fake-wrong-pass", oldRecord), false);
});

test("verifyPassword against a record with a different salt returns false", () => {
  const otherSalt = { ...oldRecord, salt: SALT_B.toString("base64") };
  assert.equal(verifyPassword(OLD, otherSalt), false);
});

test("verifyPassword with an unknown algorithm throws InvalidHashRecordError", () => {
  assert.throws(() => verifyPassword(OLD, { ...oldRecord, algorithm: "plaintext" }), InvalidHashRecordError);
});

test("hashPassword with the same password and two salts returns different hashes", () => {
  assert.notEqual(hashPassword(OLD, SALT_A).hash, hashPassword(OLD, SALT_B).hash);
});

test("hashPassword record stores algorithm, params, salt and hash but never the password", () => {
  const record = hashPassword(OLD, SALT_A);
  assert.deepEqual(Object.keys(record).sort(), ["algorithm", "hash", "params", "salt", "version"]);
  assert.equal(record.algorithm, "scrypt");
  assert.equal(Buffer.from(record.salt, "base64").length, 16);
  assert.equal(Buffer.from(record.hash, "base64").length, record.params.keyBytes);
  const stored = JSON.stringify(record);
  assert.equal(stored.includes(OLD), false);
  assert.equal(stored.includes(Buffer.from(OLD).toString("base64")), false);
  assert.equal(stored.includes(Buffer.from(OLD).toString("hex")), false);
});

// ---------- authenticate: bootstrap vs stored hash ----------

test("authenticate with no stored hash accepts ADMIN_PASSWORD as bootstrap", () => {
  assert.deepEqual(authenticate({ candidate: BOOTSTRAP, hashRecord: null, envPassword: BOOTSTRAP }), {
    ok: true,
    source: "bootstrap",
  });
});

test("authenticate with a stored hash rejects ADMIN_PASSWORD even when it matches the candidate", () => {
  assert.deepEqual(authenticate({ candidate: BOOTSTRAP, hashRecord: oldRecord, envPassword: BOOTSTRAP }), {
    ok: false,
    source: "stored",
  });
});

test("authenticate with no stored hash and no ADMIN_PASSWORD rejects everything", () => {
  assert.deepEqual(authenticate({ candidate: "", hashRecord: null, envPassword: undefined }), {
    ok: false,
    source: "none",
  });
});

// ---------- planPasswordChange ----------

test("planPasswordChange success returns a record the new password verifies and the old one does not", () => {
  const plan = change({});
  assert.equal(plan.ok, true);
  assert.equal(verifyPassword(NEW, plan.hashRecord), true);
  assert.equal(verifyPassword(OLD, plan.hashRecord), false);
});

test("planPasswordChange from bootstrap with no stored hash returns a stored record", () => {
  const plan = change({ currentPassword: BOOTSTRAP, hashRecord: null, envPassword: BOOTSTRAP });
  assert.equal(plan.ok, true);
  assert.equal(
    authenticate({ candidate: BOOTSTRAP, hashRecord: plan.hashRecord, envPassword: BOOTSTRAP }).ok,
    false,
  );
});

test("planPasswordChange with a wrong current password is rejected as wrongCurrent", () => {
  assert.equal(change({ currentPassword: "fake-wrong-pass" }).reason, "wrongCurrent");
});

test("planPasswordChange when the two new entries differ is rejected as mismatch", () => {
  assert.equal(change({ confirmPassword: "fake-new-pasz" }).reason, "mismatch");
});

test("planPasswordChange with a too-short new password is rejected as tooShort", () => {
  assert.equal(change({ newPassword: "fake-9chr", confirmPassword: "fake-9chr" }).reason, "tooShort");
});

// ---------- lockout ----------

test("recordFailedAttempt below the limit returns a record that is not locked", () => {
  let lock = null;
  for (let i = 1; i < MAX_FAILED_ATTEMPTS; i++) lock = recordFailedAttempt(lock, 1000 + i).lockRecord;
  assert.deepEqual(lockoutState(lock, 2000), { locked: false, retryAfterMs: 0, delayMs: 0 });
});

test("recordFailedAttempt at the limit locks the client for LOCKOUT_MS", () => {
  let lock = null;
  for (let i = 1; i <= MAX_FAILED_ATTEMPTS; i++) lock = recordFailedAttempt(lock, 1000).lockRecord;
  assert.deepEqual(lockoutState(lock, 1000), { locked: true, retryAfterMs: LOCKOUT_MS, delayMs: 0 });
});

test("lockoutState after LOCKOUT_MS has passed is unlocked", () => {
  let lock = null;
  for (let i = 1; i <= MAX_FAILED_ATTEMPTS; i++) lock = recordFailedAttempt(lock, 1000).lockRecord;
  assert.equal(lockoutState(lock, 1000 + LOCKOUT_MS).locked, false);
});

test("recordFailedAttempt after a quiet LOCKOUT_MS starts counting again from one", () => {
  const { lockRecord } = recordFailedAttempt(
    { failedAttempts: 4, lastFailedAtMs: 0, lockedUntilMs: 0 },
    LOCKOUT_MS,
  );
  assert.equal(lockRecord.failedAttempts, 1);
});

test("recordFailedAttempt returns delayMs 800 on a failure and lockoutState returns delayMs 0 when not delaying", () => {
  assert.equal(recordFailedAttempt(null, 1000).delayMs, FAILED_ATTEMPT_DELAY_MS);
  assert.equal(FAILED_ATTEMPT_DELAY_MS, 800);
  assert.equal(lockoutState(null, 1000).delayMs, 0);
});

test("lockoutClientId never contains the raw IP", () => {
  assert.equal(lockoutClientId("203.0.113.7").includes("203.0.113.7"), false);
  assert.notEqual(lockoutClientId("203.0.113.7"), lockoutClientId("203.0.113.8"));
});

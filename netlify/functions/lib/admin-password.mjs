// Admin password rules for /admin/ (issue #20). Pure: no Blobs, no env, no clock, no randomness.
// Callers pass in the stored hash record, the ADMIN_PASSWORD bootstrap value, the time and the salt,
// and get back a decision. Netlify Blobs I/O lives in admin-password-store.mjs.
//
// Hashing: scrypt from node:crypto. It is memory-hard (harder to brute-force on GPUs than PBKDF2),
// built into Node (no native bcrypt dependency to bundle for Netlify Functions), and on OWASP's list
// of recommended password hashes. Every record carries its algorithm, params and salt, so the params
// can be raised later: old records keep verifying with the params they were made with.
import { createHash, scryptSync, timingSafeEqual } from "node:crypto";

export const HASH_ALGORITHM = "scrypt";
export const HASH_RECORD_VERSION = 1;
export const SCRYPT_PARAMS = Object.freeze({ N: 2 ** 15, r: 8, p: 1, keyBytes: 32 });
export const SALT_BYTES = 16;
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 256;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
export const FAILED_ATTEMPT_DELAY_MS = 800;

// scrypt needs about 128 * N * r bytes; Node's default cap (32 MiB) is exactly that for N = 2^15, r = 8.
const scryptMaxmemBytes = (params) => 256 * params.N * params.r;

export class InvalidHashRecordError extends Error {
  constructor(message) {
    super(`Stored admin password record is invalid: ${message}`);
    this.name = "InvalidHashRecordError";
  }
}

const isPasswordString = (value) =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_PASSWORD_LENGTH;

function deriveKey(password, saltBuffer, params) {
  return scryptSync(password.normalize("NFC"), saltBuffer, params.keyBytes, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: scryptMaxmemBytes(params),
  });
}

// Returns the record to store: { version, algorithm, params, salt, hash } (salt and hash in base64).
export function hashPassword(password, saltBuffer, params = SCRYPT_PARAMS) {
  if (!isPasswordString(password)) throw new TypeError("password must be a non-empty string");
  if (!Buffer.isBuffer(saltBuffer) || saltBuffer.length < SALT_BYTES) {
    throw new TypeError(`salt must be a Buffer of at least ${SALT_BYTES} bytes`);
  }
  return {
    version: HASH_RECORD_VERSION,
    algorithm: HASH_ALGORITHM,
    params: { N: params.N, r: params.r, p: params.p, keyBytes: params.keyBytes },
    salt: saltBuffer.toString("base64"),
    hash: deriveKey(password, saltBuffer, params).toString("base64"),
  };
}

function parseHashRecord(hashRecord) {
  if (typeof hashRecord !== "object" || hashRecord === null)
    throw new InvalidHashRecordError("not an object");
  switch (hashRecord.algorithm) {
    case HASH_ALGORITHM: {
      const { N, r, p, keyBytes } = hashRecord.params ?? {};
      if (![N, r, p, keyBytes].every((n) => Number.isInteger(n) && n > 0)) {
        throw new InvalidHashRecordError("bad scrypt params");
      }
      const saltBuffer = Buffer.from(String(hashRecord.salt ?? ""), "base64");
      const hashBuffer = Buffer.from(String(hashRecord.hash ?? ""), "base64");
      if (saltBuffer.length < SALT_BYTES) throw new InvalidHashRecordError("salt too short");
      if (hashBuffer.length !== keyBytes)
        throw new InvalidHashRecordError("hash length does not match params");
      return { params: { N, r, p, keyBytes }, saltBuffer, hashBuffer };
    }
    default:
      throw new InvalidHashRecordError(`unknown algorithm ${JSON.stringify(hashRecord.algorithm)}`);
  }
}

// True when candidate matches the stored record. Throws InvalidHashRecordError for a damaged record,
// so a bad record fails closed instead of quietly falling back to ADMIN_PASSWORD.
export function verifyPassword(candidate, hashRecord) {
  const { params, saltBuffer, hashBuffer } = parseHashRecord(hashRecord);
  if (!isPasswordString(candidate)) return false;
  return timingSafeEqual(deriveKey(candidate, saltBuffer, params), hashBuffer);
}

const sha256 = (value) => createHash("sha256").update(value).digest();

// Fixed-length digests, so the comparison doesn't leak the bootstrap password's length.
function matchesBootstrap(candidate, envPassword) {
  if (!isPasswordString(candidate) || typeof envPassword !== "string" || envPassword === "") return false;
  return timingSafeEqual(sha256(candidate), sha256(envPassword));
}

// A stored hash always wins. ADMIN_PASSWORD only signs in while no hash is stored (first run, or
// recovery after the hash blob is deleted). source: "stored" | "bootstrap" | "none".
export function authenticate({ candidate, hashRecord, envPassword }) {
  if (hashRecord !== null && hashRecord !== undefined) {
    return { ok: verifyPassword(candidate, hashRecord), source: "stored" };
  }
  if (typeof envPassword === "string" && envPassword !== "") {
    return { ok: matchesBootstrap(candidate, envPassword), source: "bootstrap" };
  }
  return { ok: false, source: "none" };
}

const changeFailure = (reason, error) => ({ ok: false, reason, error });

// Decides a password change. On success returns { ok: true, hashRecord } to store; otherwise
// { ok: false, reason, error } with reason "wrongCurrent" | "mismatch" | "tooShort" | "tooLong".
export function planPasswordChange({
  currentPassword,
  newPassword,
  confirmPassword,
  hashRecord,
  envPassword,
  saltBuffer,
}) {
  if (!authenticate({ candidate: currentPassword, hashRecord, envPassword }).ok) {
    return changeFailure("wrongCurrent", "Current password is not correct.");
  }
  if (typeof newPassword !== "string" || newPassword !== confirmPassword) {
    return changeFailure("mismatch", "The two new passwords don't match.");
  }
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return changeFailure("tooShort", `The new password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (newPassword.length > MAX_PASSWORD_LENGTH) {
    return changeFailure("tooLong", `The new password can be at most ${MAX_PASSWORD_LENGTH} characters.`);
  }
  return { ok: true, hashRecord: hashPassword(newPassword, saltBuffer) };
}

// ---------- Failed sign-in limit ----------
// lockRecord is { failedAttempts, lastFailedAtMs, lockedUntilMs } or null (no recent failures).
// MAX_FAILED_ATTEMPTS failures, each less than LOCKOUT_MS after the previous one, lock that client
// out for LOCKOUT_MS. That is a rolling gap, not a fixed 15-minute window.

export function lockoutState(lockRecord, nowMs) {
  const lockedUntilMs = lockRecord?.lockedUntilMs ?? 0;
  if (lockedUntilMs > nowMs) {
    return { locked: true, retryAfterMs: lockedUntilMs - nowMs, delayMs: 0 };
  }
  return { locked: false, retryAfterMs: 0, delayMs: 0 };
}

// delayMs is the wait for this request (FAILED_ATTEMPT_DELAY_MS). It is not stored in the blob.
export function recordFailedAttempt(lockRecord, nowMs) {
  const recent = lockRecord && nowMs - (lockRecord.lastFailedAtMs ?? 0) < LOCKOUT_MS;
  const failedAttempts = (recent ? lockRecord.failedAttempts : 0) + 1;
  const next =
    failedAttempts >= MAX_FAILED_ATTEMPTS
      ? { failedAttempts: 0, lastFailedAtMs: nowMs, lockedUntilMs: nowMs + LOCKOUT_MS }
      : { failedAttempts, lastFailedAtMs: nowMs, lockedUntilMs: 0 };
  return { lockRecord: next, delayMs: FAILED_ATTEMPT_DELAY_MS };
}

// Blob key suffix for a client's failure count: a hash of its IP, so raw IPs are never stored.
export function lockoutClientId(ip) {
  return sha256(`admin-lockout:${typeof ip === "string" && ip ? ip : "unknown"}`)
    .toString("hex")
    .slice(0, 32);
}

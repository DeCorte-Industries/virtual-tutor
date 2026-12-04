// Netlify Blobs I/O for the admin password (issue #20). Thin on purpose: every decision is in
// admin-password.mjs. Keys live in the same "site" store as the content.
//   adminPassword               the salted scrypt hash record (delete it to fall back to ADMIN_PASSWORD)
//   adminLockout/<client id>    failed sign-in count per client (hashed IP)
//
// Password and lockout reads use strong consistency. getStore("site") defaults to eventual, and a
// write can take up to 60s to reach every edge, so an eventual read could still accept the old
// password after a change. The /admin Pick 5! editor reads are strong too; the public Pick 5! read,
// content and videos are eventual (lib/top-five.mjs).

export const HASH_RECORD_KEY = "adminPassword";
export const LOCKOUT_KEY_PREFIX = "adminLockout/";

const strongJson = { type: "json", consistency: "strong" };

export const loadHashRecord = (store) => store.get(HASH_RECORD_KEY, strongJson);
export const saveHashRecord = (store, hashRecord) =>
  store.setJSON(HASH_RECORD_KEY, { ...hashRecord, updatedAt: new Date().toISOString() });

export const loadLockout = (store, clientId) => store.get(LOCKOUT_KEY_PREFIX + clientId, strongJson);
export const saveLockout = (store, clientId, lockRecord) =>
  store.setJSON(LOCKOUT_KEY_PREFIX + clientId, lockRecord);
export const clearLockout = (store, clientId) => store.delete(LOCKOUT_KEY_PREFIX + clientId);

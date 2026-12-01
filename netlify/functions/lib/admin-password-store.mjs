// Netlify Blobs I/O for the admin password (issue #20). Thin on purpose: every decision is in
// admin-password.mjs. Keys live in the same "site" store as the content.
//   adminPassword               the salted scrypt hash record (delete it to fall back to ADMIN_PASSWORD)
//   adminLockout/<client id>    failed sign-in count per client (hashed IP)

export const HASH_RECORD_KEY = "adminPassword";
export const LOCKOUT_KEY_PREFIX = "adminLockout/";

export const loadHashRecord = (store) => store.get(HASH_RECORD_KEY, { type: "json" });
export const saveHashRecord = (store, hashRecord) =>
  store.setJSON(HASH_RECORD_KEY, { ...hashRecord, updatedAt: new Date().toISOString() });

export const loadLockout = (store, clientId) => store.get(LOCKOUT_KEY_PREFIX + clientId, { type: "json" });
export const saveLockout = (store, clientId, lockRecord) =>
  store.setJSON(LOCKOUT_KEY_PREFIX + clientId, lockRecord);
export const clearLockout = (store, clientId) => store.delete(LOCKOUT_KEY_PREFIX + clientId);

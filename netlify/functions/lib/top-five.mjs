// "Pick 5" (issue #18; first built as "The Top Five" in issue #13): up to five
// worked problems per subject, edited by Henry at /admin/ and shown on each
// subject's own page (Algebra 1 first, at /algebra-1-tutor/). Each problem can
// have a YouTube video of Henry working it, which joins or replaces the typed
// problem. Only the 11-character video ID is stored.
//
// Per subject (PR #28): every subject has its own blob in store "site", under
// key "pick5/<slug>", apart from the verse/notes "content" key, so saving one
// editor never overwrites another. Slugs come only from PICK5_SUBJECTS below;
// anything else is rejected before a key is built. The old single key
// "topFive" (every subject in one record) is read-only legacy: Algebra 1 falls
// back to it until its first per-subject save, and nothing deletes it.
//
// The internal names (/api/top-five, topFiveLoad/topFiveSave) keep their
// original names so links keep working. Everything here is pure or takes the
// blob store as an argument, so it can be tested without the Netlify runtime.

import { parseYouTubeId } from "./everyday-videos.mjs";

// The one list of Pick 5! subjects. To add a subject: add it here, and give its page a
// <section id="pick-5" data-subject="<slug>"> plus /js/top-five.js. The admin editor and
// /api/top-five read this list, so no other code changes.
export const PICK5_SUBJECTS = Object.freeze([
  Object.freeze({ slug: "algebra-1", name: "Algebra 1", page: "/algebra-1-tutor/" }),
]);

// Not "topFive/<slug>": the local Blobs server (netlify dev, tests) stores keys as file paths, so a
// "topFive/" folder can't sit next to the legacy "topFive" file (it fails with a 500).
export const PICK5_KEY_PREFIX = "pick5/";
// Read-only. Written by every save before PR #28; never written or deleted now.
export const LEGACY_TOP_FIVE_KEY = "topFive";
// The only subject that existed under the legacy key, so the only one that falls back to it.
export const LEGACY_FALLBACK_SLUG = "algebra-1";

export const TOP_FIVE_LIMITS = Object.freeze({
  subjects: 12,
  problemsPerSubject: 5,
  stepsPerProblem: 25,
  subjectName: 60,
  intro: 400,
  title: 120,
  problem: 2000,
  step: 800,
  answer: 400,
});

// "Algebra 1" -> "algebra-1". Used as the subject's stable id and link anchor.
export function slugify(name) {
  const slug = String(name)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug || "subject";
}

// Same trimming and length cap as the verse/notes editor, plus Windows line endings.
const text = (value, max) =>
  typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim().slice(0, max) : "";

// Steps arrive as an array, or as one block of text with one step per line.
function steps(value) {
  let list = [];
  if (Array.isArray(value)) list = value;
  else if (typeof value === "string") list = value.split(/\r\n?|\n/);
  return list.map((step) => text(step, TOP_FIVE_LIMITS.step)).filter(Boolean);
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// The video arrives as whatever Henry pasted (a youtube.com or youtu.be link, or
// a stored ID). It is reduced to the video ID; anything else is flagged invalid,
// so a bad link is reported instead of silently dropped.
function normalizeProblem(raw) {
  const source = isObject(raw) ? raw : {};
  const link = typeof source.video === "string" ? source.video.trim() : source.video;
  const hasLink = link !== undefined && link !== null && link !== "";
  const video = hasLink ? parseYouTubeId(link) : "";
  return {
    problem: {
      title: text(source.title, TOP_FIVE_LIMITS.title),
      problem: text(source.problem, TOP_FIVE_LIMITS.problem),
      steps: steps(source.steps),
      answer: text(source.answer, TOP_FIVE_LIMITS.answer),
      video: video || "",
    },
    badVideo: hasLink && !video,
  };
}

const problemIsBlank = ({ problem: p, badVideo }) =>
  !p.title && !p.problem && p.steps.length === 0 && !p.answer && !p.video && !badVideo;

// Validates and cleans what the admin sends. Blank rows are dropped, text is
// trimmed and capped, and anything that would publish a confusing page is
// rejected with a message Henry can act on.
// Returns { ok: true, value: { subjects } } or { ok: false, errors: [string] }.
export function normalizeTopFive(input) {
  if (!isObject(input) || !Array.isArray(input.subjects)) {
    return { ok: false, errors: ["The Pick 5! data is missing its list of subjects."] };
  }

  const errors = [];
  const subjects = [];
  const seen = new Map();

  input.subjects.forEach((rawSubject, index) => {
    const source = isObject(rawSubject) ? rawSubject : {};
    const name = text(source.name, TOP_FIVE_LIMITS.subjectName);
    const intro = text(source.intro, TOP_FIVE_LIMITS.intro);
    const rows = (Array.isArray(source.problems) ? source.problems : [])
      .map(normalizeProblem)
      .filter((row) => !problemIsBlank(row));
    const problems = rows.map((row) => row.problem);

    if (!name && !intro && problems.length === 0) return; // an empty, unnamed row
    const label = name || `Subject ${index + 1}`;

    if (!name) errors.push(`${label} needs a name.`);
    if (problems.length > TOP_FIVE_LIMITS.problemsPerSubject) {
      errors.push(
        `${label} has ${problems.length} problems. Pick 5! holds up to ${TOP_FIVE_LIMITS.problemsPerSubject}.`,
      );
    }
    rows.forEach(({ problem: p, badVideo }, i) => {
      if (badVideo) {
        errors.push(
          `${label}, problem ${i + 1}: that video link isn't a YouTube video. Paste a youtube.com or youtu.be link.`,
        );
      } else if (!p.problem && !p.video) {
        errors.push(`${label}, problem ${i + 1} needs the problem itself or a YouTube link.`);
      }
      if (p.steps.length > TOP_FIVE_LIMITS.stepsPerProblem) {
        errors.push(
          `${label}, problem ${i + 1} has ${p.steps.length} steps. The limit is ${TOP_FIVE_LIMITS.stepsPerProblem}.`,
        );
      }
    });

    const id = slugify(name);
    if (name && seen.has(id)) {
      errors.push(`There are two subjects named "${seen.get(id)}". Give each subject its own name.`);
    }
    if (name) seen.set(id, name);

    subjects.push({ id, name, intro, problems });
  });

  if (subjects.length > TOP_FIVE_LIMITS.subjects) {
    errors.push(`There are ${subjects.length} subjects. The limit is ${TOP_FIVE_LIMITS.subjects}.`);
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: { subjects } };
}

// ---------- Per-subject Pick 5! (PR #28) ----------
// A "sheet" is one subject's Pick 5!, as visitors and the editor see it:
//   { subject: slug, name, intro, problems: [...], updatedAt: ISO string or null }
// The blob itself stores only { intro, problems, updatedAt }; the slug and name come from
// PICK5_SUBJECTS, so renaming a subject there never needs a data migration.

// Returns the PICK5_SUBJECTS entry for this exact slug, or null. Blob keys are only ever
// built from a returned entry, so a request can't name an arbitrary key.
export function findPick5Subject(slug, registry = PICK5_SUBJECTS) {
  if (typeof slug !== "string") return null;
  return registry.find((entry) => entry.slug === slug) ?? null;
}

export const pick5Key = (subject) => `${PICK5_KEY_PREFIX}${subject.slug}`;

export const emptySheet = (subject) => ({
  subject: subject.slug,
  name: subject.name,
  intro: "",
  problems: [],
  updatedAt: null,
});

// Validates and cleans one subject's { intro, problems } with the same rules and
// messages as before (normalizeTopFive), named after the registry's subject.
// Returns { ok: true, value: { intro, problems } } or { ok: false, errors }.
export function normalizeSheet(subject, input) {
  if (!isObject(input)) return { ok: false, errors: ["The Pick 5! data is missing."] };
  const result = normalizeTopFive({
    subjects: [{ name: subject.name, intro: input.intro, problems: input.problems }],
  });
  if (!result.ok) return result;
  const [{ intro, problems }] = result.value.subjects;
  return { ok: true, value: { intro, problems } };
}

// Stored data always passed validation; if it somehow doesn't now, show it untouched
// rather than hide (and later overwrite) Henry's work.
function sheetFrom(subject, record) {
  const result = normalizeSheet(subject, record);
  const fallback = {
    intro: typeof record.intro === "string" ? record.intro : "",
    problems: Array.isArray(record.problems) ? record.problems : [],
  };
  const { intro, problems } = result.ok ? result.value : fallback;
  const updatedAt = typeof record.updatedAt === "string" ? record.updatedAt : null;
  return { subject: subject.slug, name: subject.name, intro, problems, updatedAt };
}

// True when the per-subject blob is missing (or not a record) and this subject is the one
// that lived under the legacy key. Only then is the legacy key read at all.
export const shouldReadLegacy = (subject, storedRecord) =>
  !isObject(storedRecord) && subject.slug === LEGACY_FALLBACK_SLUG;

// Picks what to show from the two reads. The per-subject blob always wins. Without it,
// Algebra 1 shows its entry from the legacy record (matched by the saved id); any other
// subject, or a legacy record that is missing or malformed, shows an empty sheet.
export function resolveSheet(subject, storedRecord, legacyRecord) {
  if (isObject(storedRecord)) return sheetFrom(subject, storedRecord);
  if (!shouldReadLegacy(subject, storedRecord)) return emptySheet(subject);
  const legacySubjects =
    isObject(legacyRecord) && Array.isArray(legacyRecord.subjects) ? legacyRecord.subjects : [];
  const legacyEntry = legacySubjects.find((entry) => isObject(entry) && entry.id === subject.slug);
  if (!legacyEntry) return emptySheet(subject);
  return sheetFrom(subject, { ...legacyEntry, updatedAt: legacyRecord.updatedAt });
}

// Strong reads, like the admin password (#20): getStore("site") defaults to eventual, and
// an update can take up to 60s to reach every edge, so the editor could load stale problems
// right after a save and then save over them.
const strongJson = { type: "json", consistency: "strong" };

export async function loadSheet(store, subject) {
  const storedRecord = await store.get(pick5Key(subject), strongJson);
  const legacyRecord = shouldReadLegacy(subject, storedRecord)
    ? await store.get(LEGACY_TOP_FIVE_KEY, strongJson)
    : null;
  return resolveSheet(subject, storedRecord, legacyRecord);
}

// Writes only the per-subject key. Nothing is read first, so there is no read-modify-write.
export async function saveSheet(store, subject, input, now = new Date()) {
  const result = normalizeSheet(subject, input);
  if (!result.ok) return result;
  const record = { ...result.value, updatedAt: now.toISOString() };
  await store.setJSON(pick5Key(subject), record);
  return { ok: true, value: sheetFrom(subject, record) };
}

// ---------- Hooks for the functions ----------

const UNKNOWN_SUBJECT = Object.freeze({ status: 400, body: { error: "Unknown Pick 5! subject." } });

// GET /api/top-five                      -> { subjects: [{ slug, name, page }] } (the registry)
// GET /api/top-five?subject=<slug>       -> the sheet, or 400 for a slug not in the registry
export async function handlePublicTopFive(store, slug) {
  if (slug === null) {
    return {
      status: 200,
      body: { subjects: PICK5_SUBJECTS.map(({ slug: s, name, page }) => ({ slug: s, name, page })) },
    };
  }
  const subject = findPick5Subject(slug);
  if (!subject) return UNKNOWN_SUBJECT;
  return { status: 200, body: await loadSheet(store, subject) };
}

// admin.mjs checks the password first, then hands these actions here:
//   { action: "topFiveLoad", subject }                          -> { ok, topFive: sheet }
//   { action: "topFiveSave", subject, topFive: { intro, problems } } -> { ok, topFive: sheet } or 400
const ACTIONS = new Set(["topFiveLoad", "topFiveSave"]);

export const isTopFiveAction = (action) => ACTIONS.has(action);

export async function handleTopFiveAction(store, body, now = new Date()) {
  const subject = findPick5Subject(body.subject);
  if (!subject) return UNKNOWN_SUBJECT;
  switch (body.action) {
    case "topFiveLoad":
      return { status: 200, body: { ok: true, topFive: await loadSheet(store, subject) } };
    case "topFiveSave": {
      const result = await saveSheet(store, subject, body.topFive, now);
      if (!result.ok) return { status: 400, body: { error: result.errors.join(" "), errors: result.errors } };
      return { status: 200, body: { ok: true, topFive: result.value } };
    }
    default:
      return { status: 400, body: { error: "Unknown action" } };
  }
}

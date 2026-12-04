// Algebra 1 course page: the validator for its static data file,
// public/algebra-1-tutor/topics.json (Option A: content lives in the repo, so a
// content change is a reviewed pull request, not an admin edit).
//
// Each topic holds up to 5 worked problems in the same shape as Pick 5!:
// { title, problem, steps[], answer, video }. The text and video rules are shared with
// Pick 5! (TOP_FIVE_LIMITS and isYouTubeId). The 5-per-topic cap is this page's own number
// on purpose: changing the Pick 5! cap must never silently change this page, and the other
// way round.
//
// Pure: no I/O, no clock. It never throws on bad data; it returns every problem it finds.
// Not bundled into any function. The tests run it over the shipped file on every `npm run check`.

import { isYouTubeId } from "./everyday-videos.mjs";
import { TOP_FIVE_LIMITS } from "./top-five.mjs";

export const COURSE_LIMITS = Object.freeze({
  topics: 30,
  problemsPerTopic: 5,
  topicId: 60,
  maxDescriptionChars: 400,
});

// Lowercase words joined by single hyphens: "linear-equations". An id is a topic's stable
// identity (it becomes the link anchor), so a topic can be renamed without breaking links.
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Course-level fields only. Internal notes (provisional topic names, open questions) belong in
// the README, not in the served topics.json — an unknown field such as "notes" is rejected.
const COURSE_KEYS = ["course", "intro", "topics"];
const TOPIC_KEYS = ["id", "name", "description", "provisional", "problems"];
const PROBLEM_KEYS = ["title", "problem", "steps", "answer", "video"];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string";

function unknownKeys(object, allowed, label, errors) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) errors.push(`${label} has an unknown field "${key}".`);
  }
}

function checkText(object, key, label, { max, required }, errors) {
  const value = object[key];
  if (!isText(value)) {
    errors.push(`${label}.${key} must be text.`);
    return;
  }
  if (required && value.trim() === "") errors.push(`${label}.${key} must not be empty.`);
  if (value.length > max) errors.push(`${label}.${key} is ${value.length} characters; the limit is ${max}.`);
}

function checkProblem(problem, label, errors) {
  if (!isObject(problem)) {
    errors.push(`${label} must be an object.`);
    return;
  }
  unknownKeys(problem, PROBLEM_KEYS, label, errors);
  checkText(problem, "title", label, { max: TOP_FIVE_LIMITS.title, required: false }, errors);
  checkText(problem, "problem", label, { max: TOP_FIVE_LIMITS.problem, required: false }, errors);
  checkText(problem, "answer", label, { max: TOP_FIVE_LIMITS.answer, required: false }, errors);

  if (!Array.isArray(problem.steps)) {
    errors.push(`${label}.steps must be a list of text steps.`);
  } else {
    if (problem.steps.length > TOP_FIVE_LIMITS.stepsPerProblem) {
      errors.push(
        `${label}.steps has ${problem.steps.length} steps; the limit is ${TOP_FIVE_LIMITS.stepsPerProblem}.`,
      );
    }
    problem.steps.forEach((step, i) => {
      if (!isText(step) || step.trim() === "") errors.push(`${label}.steps[${i}] must be non-empty text.`);
      else if (step.length > TOP_FIVE_LIMITS.step) {
        errors.push(
          `${label}.steps[${i}] is ${step.length} characters; the limit is ${TOP_FIVE_LIMITS.step}.`,
        );
      }
    });
  }

  if (!isText(problem.video)) {
    errors.push(`${label}.video must be text: an 11-character YouTube ID, or empty.`);
  } else if (problem.video !== "" && !isYouTubeId(problem.video)) {
    errors.push(`${label}.video must be an 11-character YouTube ID, or empty.`);
  }

  const hasProblemText = isText(problem.problem) && problem.problem.trim() !== "";
  if (!hasProblemText && problem.video === "") {
    errors.push(`${label} needs the problem text or a video.`);
  }
}

function checkTopic(topic, index, seenIds, errors) {
  const label = `topics[${index}]`;
  if (!isObject(topic)) {
    errors.push(`${label} must be an object.`);
    return;
  }
  unknownKeys(topic, TOPIC_KEYS, label, errors);

  if (!isText(topic.id) || !SLUG.test(topic.id) || topic.id.length > COURSE_LIMITS.topicId) {
    errors.push(
      `${label}.id must be lowercase words joined by hyphens, up to ${COURSE_LIMITS.topicId} characters.`,
    );
  } else if (seenIds.has(topic.id)) {
    errors.push(`${label}.id "${topic.id}" is used by two topics.`);
  } else {
    seenIds.add(topic.id);
  }

  checkText(topic, "name", label, { max: TOP_FIVE_LIMITS.subjectName, required: true }, errors);

  // Optional unit blurb. Omitted or blank is fine; if present it must be text, at most
  // maxDescriptionChars after trimming (the page shows the trimmed text).
  if (topic.description !== undefined) {
    if (!isText(topic.description)) {
      errors.push(`${label}.description must be text.`);
    } else {
      const length = topic.description.trim().length;
      if (length > COURSE_LIMITS.maxDescriptionChars) {
        errors.push(
          `${label}.description is ${length} characters; the limit is ${COURSE_LIMITS.maxDescriptionChars}.`,
        );
      }
    }
  }

  if (topic.provisional !== undefined && typeof topic.provisional !== "boolean") {
    errors.push(`${label}.provisional must be true or false.`);
  }

  if (!Array.isArray(topic.problems)) {
    errors.push(`${label}.problems must be a list.`);
    return;
  }
  if (topic.problems.length > COURSE_LIMITS.problemsPerTopic) {
    errors.push(
      `${label}.problems has ${topic.problems.length} problems; the limit is ${COURSE_LIMITS.problemsPerTopic}.`,
    );
  }
  topic.problems.forEach((problem, i) => {
    checkProblem(problem, `${label}.problems[${i}]`, errors);
  });
}

// Returns { ok: true } or { ok: false, errors: [string] }.
export function validateCourse(data) {
  if (!isObject(data)) return { ok: false, errors: ["The course data must be an object."] };

  const errors = [];
  unknownKeys(data, COURSE_KEYS, "The course data", errors);
  checkText(data, "course", "The course data", { max: TOP_FIVE_LIMITS.subjectName, required: true }, errors);
  checkText(data, "intro", "The course data", { max: TOP_FIVE_LIMITS.intro, required: true }, errors);

  if (!Array.isArray(data.topics) || data.topics.length === 0) {
    errors.push("The course data needs a non-empty list of topics.");
  } else {
    if (data.topics.length > COURSE_LIMITS.topics) {
      errors.push(`There are ${data.topics.length} topics; the limit is ${COURSE_LIMITS.topics}.`);
    }
    const seenIds = new Set();
    data.topics.forEach((topic, i) => {
      checkTopic(topic, i, seenIds, errors);
    });
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true };
}

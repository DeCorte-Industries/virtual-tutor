// Algebra 1 course page: turns the course data (/algebra-1-tutor/topics.json) into the
// model the page draws. Pure: no DOM, no network, no clock, so tests run it on its own
// through globalThis.mwhCourse (the same way they run globalThis.pick5Video).
//
// The data is checked in tests (netlify/functions/lib/algebra-course.mjs) before it ships,
// so this only has to be careful, not strict: a bad shape returns { ok: false, error }
// for the page to show, and is never swallowed.
globalThis.mwhCourse = (() => {
  const TOPIC_PLACEHOLDER = "Worked problems coming soon.";
  const PROBLEM_PLACEHOLDER = "Henry's worked solution is coming soon.";

  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const text = (value) => (typeof value === "string" ? value : "");

  // One Pick 5!-shaped problem. "soon" is true only for a typed problem with no steps, no
  // answer and no video, matching the Pick 5! cards.
  function problemModel(raw, index) {
    const source = isObject(raw) ? raw : {};
    const steps = (Array.isArray(source.steps) ? source.steps : []).filter(
      (step) => typeof step === "string" && step !== "",
    );
    const answer = text(source.answer);
    const video = text(source.video);
    return {
      number: index + 1,
      title: text(source.title) || `Problem ${index + 1}`,
      statement: text(source.problem),
      steps,
      answer,
      video,
      hasSolution: steps.length > 0 || answer !== "",
      soon: steps.length === 0 && answer === "" && video === "",
      soonText: PROBLEM_PLACEHOLDER,
    };
  }

  // A topic's number is its position in the list, so reordering topics is a data-only
  // change. Its anchor comes from its id, so renaming a topic never breaks a link to it.
  function topicModel(raw, index) {
    const source = isObject(raw) ? raw : {};
    const problems = (Array.isArray(source.problems) ? source.problems : []).map(problemModel);
    const description = text(source.description).trim();
    const topic = {
      id: text(source.id),
      anchor: `topic-${text(source.id)}`,
      number: index + 1,
      name: text(source.name),
      problems,
      placeholder: problems.length === 0 ? TOPIC_PLACEHOLDER : "",
    };
    if (description) topic.description = description;
    return topic;
  }

  // Returns { ok: true, course, intro, topics } or { ok: false, error }.
  function buildCourseModel(data) {
    if (!isObject(data) || !Array.isArray(data.topics)) {
      return { ok: false, error: "The Algebra 1 topic list is missing from the course data." };
    }
    return {
      ok: true,
      course: text(data.course),
      intro: text(data.intro),
      topics: data.topics.map(topicModel),
    };
  }

  return { buildCourseModel, TOPIC_PLACEHOLDER };
})();

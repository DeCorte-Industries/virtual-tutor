// Algebra 1 course page (/algebra-1-tutor/): the DOM glue. It fetches the course data, asks
// course-model.js (pure) for the model, and draws it. All of Henry's text is inserted with
// textContent, never as HTML. Problems reuse the Pick 5! card classes (top-five.css), the
// Pick 5! video slot (globalThis.pick5Video, from top-five.js) and the KaTeX loader
// (katex-loader.js), so a problem looks and works the same here as on the home page.
(() => {
  const DATA_URL = "/algebra-1-tutor/topics.json";
  const introEl = document.getElementById("courseIntro");
  const listEl = document.getElementById("topicList");
  if (!introEl || !listEl) return;

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  function renderProblem(problem) {
    const card = make("li", "tf-problem");
    card.append(globalThis.pick5Video.slot(document, problem.video, problem.title));
    const body = make("div", "tf-body");
    card.append(body);
    const head = make("p", "tf-label");
    head.append(make("span", "tf-num", String(problem.number)));
    head.append(make("span", "tf-title", problem.title));
    body.append(head);
    if (problem.statement) body.append(make("p", "tf-statement", problem.statement));

    if (problem.soon) {
      body.append(make("p", "tf-soon", problem.soonText));
      return card;
    }
    if (problem.hasSolution) {
      const details = make("details", "tf-solution");
      details.append(make("summary", "", "Show the worked solution"));
      if (problem.steps.length > 0) {
        const steps = make("ol", "tf-steps");
        for (const step of problem.steps) steps.append(make("li", "", step));
        details.append(steps);
      }
      if (problem.answer) {
        const answer = make("p", "tf-answer");
        answer.append(make("strong", "", "Answer: "));
        answer.append(document.createTextNode(problem.answer));
        details.append(answer);
      }
      body.append(details);
    }
    return card;
  }

  function renderTopic(topic) {
    const item = make("li", "topic");
    item.id = topic.anchor;
    const head = make("h3", "topic-head");
    head.append(make("span", "tf-num", String(topic.number)));
    head.append(make("span", "topic-name", topic.name));
    item.append(head);
    if (topic.description) item.append(make("p", "topic-description", topic.description));

    if (topic.problems.length === 0) {
      item.append(make("p", "tf-empty topic-soon", topic.placeholder));
    } else {
      const problems = make("ol", "tf-problems");
      for (const problem of topic.problems) problems.append(renderProblem(problem));
      item.append(problems);
    }
    return item;
  }

  function showError(message) {
    listEl.replaceChildren(make("li", "tf-empty", message));
  }

  function render(data) {
    const model = globalThis.mwhCourse.buildCourseModel(data);
    if (!model.ok) {
      showError(model.error);
      return;
    }
    introEl.textContent = model.intro;
    listEl.replaceChildren(...model.topics.map(renderTopic));
    globalThis.mwhKatex.typeset(listEl).catch((err) => {
      console.warn("KaTeX did not load; the math stays as plain text.", err);
    });
    // A link like /algebra-1-tutor/#topic-linear-equations lands on the topic only after the
    // list is drawn, so jump to it now.
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }

  fetch(DATA_URL, { headers: { Accept: "application/json" } })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(render)
    .catch((err) => {
      console.error("The Algebra 1 topics did not load.", err);
      showError("The topic list didn't load. Please refresh the page, or contact Henry.");
    });

  // Same menu toggle as the home page.
  const menuToggle = document.getElementById("menuToggle");
  const navLinks = document.getElementById("navLinks");
  menuToggle?.addEventListener("click", () => {
    const isOpen = navLinks.classList.toggle("open");
    menuToggle.setAttribute("aria-expanded", String(isOpen));
  });
})();

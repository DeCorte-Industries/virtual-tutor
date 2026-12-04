// "Pick 5" editor (issue #13, renamed and given video links in #18, per subject in PR #28). Loaded by
// /admin/ next to the verse and notes editor. It waits for that page's sign-in, reads the subject list
// from GET /api/top-five, then loads and saves one subject at a time through /api/admin with the
// actions "topFiveLoad" and "topFiveSave", each carrying the subject's slug. The server
// (netlify/functions/lib/top-five.mjs) checks the slug and validates everything again.
(() => {
  const root = document.getElementById("topFiveEditor");
  if (!root) return;

  const MAX_PROBLEMS = 5;
  const SYMBOLS = [
    "²",
    "³",
    "√",
    "π",
    "±",
    "×",
    "÷",
    "−",
    "≤",
    "≥",
    "≠",
    "≈",
    "½",
    "⅓",
    "¼",
    "→",
    "∞",
    "°",
    "θ",
  ];

  const list = document.getElementById("tfSubjects");
  const subjectSelect = document.getElementById("tfSubject");
  const viewLink = document.getElementById("tfView");
  const saveBtn = document.getElementById("tfSave");
  const msg = document.getElementById("tfMsg");

  let password = null;
  let registry = []; // [{ slug, name, page }] from GET /api/top-five
  let slug = null; // the subject being edited
  let sheet = { name: "", intro: "", problems: [] };
  let dirty = false;
  let lastField = null;

  async function api(payload) {
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ password }, payload)),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong"), { status: res.status });
    return data;
  }

  function setMsg(kind, text) {
    msg.className = kind ? `msg ${kind}` : "msg";
    msg.textContent = text;
  }

  function markDirty() {
    dirty = true;
    setMsg("", "You have unsaved changes.");
  }

  const blankProblem = () => ({ title: "", problem: "", steps: [], answer: "", video: "" });

  // Saved videos come back as just the YouTube ID; show Henry a normal link.
  const videoLink = (id) => (id ? `https://www.youtube.com/watch?v=${id}` : "");

  function make(tag, attrs, text) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (key === "className") el.className = value;
      else el.setAttribute(key, value);
    }
    if (text) el.textContent = text;
    return el;
  }

  function field(id, labelText, value, max, onInput, multiline, hint) {
    const wrap = make("div", { className: "tf-field" });
    wrap.append(make("label", { for: id }, labelText));
    if (hint) wrap.append(make("p", { className: "hint" }, hint));
    const input = make(multiline ? "textarea" : "input", { id, maxlength: String(max) });
    if (multiline) input.rows = multiline;
    input.value = value;
    input.addEventListener("input", () => {
      onInput(input.value);
      markDirty();
    });
    input.addEventListener("focus", () => {
      lastField = input;
    });
    wrap.append(input);
    return wrap;
  }

  function smallButton(text, onClick, disabled) {
    const btn = make("button", { type: "button", className: "tf-small" }, text);
    btn.disabled = Boolean(disabled);
    btn.addEventListener("click", onClick);
    return btn;
  }

  function move(array, from, to) {
    const [item] = array.splice(from, 1);
    array.splice(to, 0, item);
  }

  function renderProblem(subject, s, p) {
    const problem = subject.problems[p];
    const box = make("fieldset", { className: "tf-problem" });
    box.append(make("legend", {}, `Problem ${p + 1}`));
    const id = `tf-${s}-${p}`;
    box.append(
      field(`${id}-title`, "Short title (optional)", problem.title, 120, (v) => {
        problem.title = v;
      }),
    );
    box.append(
      field(
        `${id}-video`,
        "YouTube link (optional)",
        problem.video,
        300,
        (v) => {
          problem.video = v;
        },
        0,
        "Paste the youtube.com or youtu.be link to your video of this problem. Leave it blank until the video is up.",
      ),
    );
    box.append(
      field(
        `${id}-problem`,
        "The problem (optional if there's a video)",
        problem.problem,
        2000,
        (v) => {
          problem.problem = v;
        },
        3,
      ),
    );
    box.append(
      field(
        `${id}-steps`,
        "Worked solution, one step per line",
        problem.steps.join("\n"),
        20000,
        (v) => {
          problem.steps = v.split("\n");
        },
        7,
        "Each line becomes a numbered step. Students open the solution when they're ready.",
      ),
    );
    box.append(
      field(`${id}-answer`, "Final answer (optional)", problem.answer, 400, (v) => {
        problem.answer = v;
      }),
    );

    const row = make("div", { className: "tf-row" });
    row.append(
      smallButton(
        "Move up",
        () => {
          move(subject.problems, p, p - 1);
          markDirty();
          render();
        },
        p === 0,
      ),
      smallButton(
        "Move down",
        () => {
          move(subject.problems, p, p + 1);
          markDirty();
          render();
        },
        p === subject.problems.length - 1,
      ),
      smallButton("Remove problem", () => {
        const hasText = problem.problem || problem.steps.join("").trim() || problem.video.trim();
        if (hasText && !window.confirm(`Remove problem ${p + 1}? This can't be undone after you save.`))
          return;
        subject.problems.splice(p, 1);
        markDirty();
        render();
      }),
    );
    box.append(row);
    return box;
  }

  function render() {
    const s = 0;
    const subject = sheet;
    const count = subject.problems.length;
    const box = make("div", { className: "tf-subject" });
    box.append(
      make("h3", { className: "tf-subject-label" }, `${subject.name} (${count} of ${MAX_PROBLEMS} problems)`),
    );
    box.append(
      field(
        `tf-${s}-intro`,
        "Short intro (optional)",
        subject.intro,
        400,
        (v) => {
          subject.intro = v;
        },
        2,
        "One or two lines shown above this subject's problems.",
      ),
    );
    subject.problems.forEach((_, p) => {
      box.append(renderProblem(subject, s, p));
    });
    const row = make("div", { className: "tf-row" });
    row.append(
      smallButton(
        count >= MAX_PROBLEMS
          ? "This subject has all 5 problems"
          : `Add problem ${count + 1} of ${MAX_PROBLEMS}`,
        () => {
          subject.problems.push(blankProblem());
          markDirty();
          render();
          document.getElementById(`tf-${s}-${count}-problem`)?.focus();
        },
        count >= MAX_PROBLEMS,
      ),
    );
    box.append(row);
    list.replaceChildren(box);
  }

  function load(loaded) {
    sheet = {
      name: loaded.name || "",
      intro: loaded.intro || "",
      problems: (loaded.problems || []).map((p) => ({
        title: p.title || "",
        problem: p.problem || "",
        steps: Array.isArray(p.steps) ? p.steps.slice() : [],
        answer: p.answer || "",
        video: videoLink(p.video),
      })),
    };
    dirty = false;
    render();
  }

  function payload() {
    return {
      intro: sheet.intro,
      problems: sheet.problems.map((p) => ({
        title: p.title,
        problem: p.problem,
        steps: p.steps,
        answer: p.answer,
        video: p.video,
      })),
    };
  }

  function showSubjectChoice() {
    subjectSelect.replaceChildren(
      ...registry.map((entry) => {
        const option = make("option", { value: entry.slug }, entry.name);
        option.selected = entry.slug === slug;
        return option;
      }),
    );
    const entry = registry.find((e) => e.slug === slug);
    viewLink.href = `${entry.page}#pick-5`;
  }

  async function loadSubject(nextSlug) {
    slug = nextSlug;
    showSubjectChoice();
    list.replaceChildren();
    setMsg("", "Loading…");
    const data = await api({ action: "topFiveLoad", subject: slug });
    load(data.topFive);
    setMsg("", "");
  }

  async function loadRegistry() {
    const res = await fetch("/api/top-five", { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`the subject list answered ${res.status}`);
    registry = (await res.json()).subjects;
    if (registry.length === 0) throw new Error("there are no Pick 5! subjects");
  }

  function showLoadError(err) {
    if (err.status === 401) return expired();
    setMsg("err", `Pick 5! didn't load: ${err.message}`);
  }

  function signedOut() {
    password = null;
    root.hidden = true;
  }

  function expired() {
    signedOut();
    document.dispatchEvent(new CustomEvent("admin:expired"));
  }

  function signedIn(pw) {
    password = pw;
    root.hidden = false;
    setMsg("", "Loading…");
    loadRegistry()
      .then(() => loadSubject(registry.some((e) => e.slug === slug) ? slug : registry[0].slug))
      .catch(showLoadError);
  }
  // Checks for a sign-in that already happened and listens for later ones (see top-five-session.js).
  window.tfConnectSession(window, document, signedIn, signedOut);
  // Changing the password on /admin/ (#20) keeps the session, so later saves use the new password.
  document.addEventListener("admin:passwordchanged", (e) => {
    if (password && e.detail?.password) password = e.detail.password;
  });

  // Signing out drops unsaved Pick 5 edits, so ask first. Listening on document in the capture phase
  // runs this before the page's own sign-out handler on the button, so cancelling stops it.
  document.addEventListener(
    "click",
    (e) => {
      if (!e.target.closest?.("#signOut") || !dirty || !password) return;
      if (!window.confirm("Sign out and lose your unsaved Pick 5! changes?")) e.stopPropagation();
    },
    { capture: true },
  );

  // Switching subjects drops unsaved edits to the current one, so ask first.
  subjectSelect.addEventListener("change", () => {
    const next = subjectSelect.value;
    if (dirty && !window.confirm("Switch subjects and lose your unsaved Pick 5! changes?")) {
      subjectSelect.value = slug;
      return;
    }
    loadSubject(next).catch(showLoadError);
  });

  saveBtn.addEventListener("click", async () => {
    saveBtn.disabled = true;
    setMsg("", "Saving…");
    try {
      const data = await api({ action: "topFiveSave", subject: slug, topFive: payload() });
      load(data.topFive);
      setMsg("ok", `Saved. Pick 5! is live on the ${sheet.name} page.`);
    } catch (err) {
      if (err.status === 401) return expired();
      setMsg("err", `Not saved. ${err.message}`);
    } finally {
      saveBtn.disabled = false;
    }
  });

  // Symbol buttons type into whichever Pick 5 box was used last.
  const bar = document.getElementById("tfSymbols");
  for (const symbol of SYMBOLS) {
    const btn = make(
      "button",
      { type: "button", className: "tf-symbol", "aria-label": `Insert ${symbol}` },
      symbol,
    );
    btn.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the text box
    btn.addEventListener("click", () => {
      if (!lastField?.isConnected) return;
      lastField.focus();
      lastField.setRangeText(symbol, lastField.selectionStart, lastField.selectionEnd, "end");
      lastField.dispatchEvent(new Event("input"));
    });
    bar.append(btn);
  }

  window.addEventListener("beforeunload", (e) => {
    if (dirty && password) e.preventDefault();
  });
})();

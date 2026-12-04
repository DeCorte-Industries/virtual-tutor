// Loads KaTeX for pages that show Henry's math (the Algebra 1 course page). Same pinned
// version, files and SRI hashes, and the same settings, as the loader inside top-five.js
// (Pick 5!). A test keeps the two in step. A follow-up can make top-five.js use this file
// once the home page is allowed a second script.
//
// KaTeX is only fetched when the text uses LaTeX delimiters: \( \), \[ \] or $$ $$. A single
// $ is not a delimiter, so prices like "$50" are never treated as math. If KaTeX can't load,
// the LaTeX source stays visible as plain text.
globalThis.mwhKatex = (() => {
  const KATEX = "https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/";
  const KATEX_FILES = {
    css: ["katex.min.css", "sha384-WwGtaC6ywCHxA5cstpj/3+xIZvTez8dq2IcBQaXRkenHZ7FVVq1ZROtURwfbtTlG"],
    js: ["katex.min.js", "sha384-a1WQdjRj162i159OYq041X6I4K8NenkrI09LlPmiHg0YOb7CR+wJOraXwK9abpnE"],
    auto: [
      "contrib/auto-render.min.js",
      "sha384-bjyGPfbij8/NDKJhSGZNP/khQVgtHUE5exjm4Ydllo42FwIgYsdLO2lXGmRBf5Mz",
    ],
  };
  const MATH_PATTERN = /\\\(|\\\[|\$\$/;
  let katexLoading = null;

  const needsMath = (value) => typeof value === "string" && MATH_PATTERN.test(value);

  function loadAsset(tag, [file, integrity]) {
    return new Promise((resolve, reject) => {
      const el = document.createElement(tag);
      if (tag === "link") {
        el.rel = "stylesheet";
        el.href = KATEX + file;
      } else {
        el.src = KATEX + file;
      }
      el.integrity = integrity;
      el.crossOrigin = "anonymous";
      el.onload = resolve;
      el.onerror = reject;
      document.head.appendChild(el);
    });
  }

  function loadKatex() {
    if (!katexLoading) {
      katexLoading = Promise.all([
        loadAsset("link", KATEX_FILES.css),
        loadAsset("script", KATEX_FILES.js),
      ]).then(() => loadAsset("script", KATEX_FILES.auto));
    }
    return katexLoading;
  }

  // Renders any math inside el. Resolves to true when KaTeX ran, false when there was no math
  // to render, and rejects when KaTeX could not load (the caller decides what to show).
  function typeset(el) {
    if (!needsMath(el.textContent)) return Promise.resolve(false);
    return loadKatex().then(() => {
      window.renderMathInElement(el, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "\\[", right: "\\]", display: true },
          { left: "\\(", right: "\\)", display: false },
        ],
        throwOnError: false,
        // trust: false blocks \href, \url, \includegraphics and \html* commands. strict: "ignore"
        // lets KaTeX accept harmless non-standard input quietly. Set explicitly so a change in
        // KaTeX's defaults can't loosen them.
        trust: false,
        strict: "ignore",
      });
      return true;
    });
  }

  return { needsMath, typeset, KATEX_BASE_URL: KATEX, KATEX_FILES };
})();

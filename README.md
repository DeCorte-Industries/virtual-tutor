# Math with Henry

[![Netlify Status](https://api.netlify.com/api/v1/badges/5be8146a-4a07-483e-90f1-7f04dfbb3c51/deploy-status)](https://app.netlify.com/projects/mathwithhenry/deploys)

Website for Henry Oglesby's private virtual math tutoring business: https://mathwithhenry.com

Static single-page site (HTML/CSS/JS, no build step). The published site lives in `public/`.

## License

All rights reserved — see `LICENSE`. This is proprietary code for a small business, not an open-source project.

## Fonts

Bevan (headings) and Source Serif 4 (text) are self-hosted in `public/fonts/` instead of loaded from Google Fonts, so the first paint doesn't wait on another site (issue #16). The `@font-face` rules use `font-display: swap`, and the `<style>` block in `public/index.html` also defines Georgia fallbacks sized to match each font, so text barely moves when the web fonts arrive. The two latin files above the fold are preloaded.

- The woff2 files are the latin and latin-ext subsets Google Fonts served on 2026-11-02 (Bevan v26, Source Serif 4 v15). Source Serif 4 was cut down with fontTools to its text optical size and weights 400–700 (`instantiateVariableFont(font, {"opsz": 20, "wght": (400, 400, 700)})`), which took each file from about 120 KB to about 34 KB.
- Both fonts use the SIL Open Font License 1.1, which is unlike the rest of this repo: see `public/fonts/OFL-Bevan.txt` and `public/fonts/OFL-SourceSerif4.txt`.
- `/fonts/*` is cached for a year (`netlify.toml`), so a changed font file needs a new filename.

## Owner-edited content

Henry edits the verse of the day and two notes (Math, Other topics) at `/admin/`. Content is stored in Netlify Blobs and served by two Netlify Functions in `netlify/functions/` (`/api/content` public read, `/api/admin` password-protected write). Set the `ADMIN_PASSWORD` environment variable in Netlify (Site configuration → Environment variables) before deploying. If no verse is saved, the site falls back to the built-in rotating list.

Local testing: `ADMIN_PASSWORD=something npx netlify-cli dev`.

### Pick 5!

Pick 5! (issue #18) is the section first built as "The Top Five" (issue #13); its title gained the exclamation point before launch. The home page section is `#pick-5`; an alias anchor keeps old `#top-five` links working, and subject links work as `#pick-5-algebra-1` or `#top-five-algebra-1`. Internal names (`topFive` blob key, `/api/top-five`, `topFiveLoad`/`topFiveSave`, `top-five.*` files) keep the original name so saved data and links don't break.

Henry also edits Pick 5! at `/admin/`: up to five worked problems (problem, one solution step per line, optional answer) for each subject, starting with Algebra 1. He can add, rename, reorder, and remove subjects there. It is stored under its own blob key (`topFive`) so it never overwrites the verse and notes. The home page reads it from `/api/top-five`; the admin uses the `topFiveLoad` and `topFiveSave` actions on `/api/admin`. Validation lives in `netlify/functions/lib/top-five.mjs`. Math can be typed plainly (x², √, ≤) or as LaTeX inside `\(` `\)` or `\[` `\]`, which the page typesets with KaTeX (loaded only when needed).

#### Adding Henry's Pick 5! videos

Each worked problem can have one YouTube video of Henry working it. The video shows with the typed problem, or replaces it if the problem text is left blank. Until a problem has a video, the page shows a "video coming soon" box of the same 16:9 size, so adding videos later doesn't move the page.

1. Henry uploads the video to YouTube (public or unlisted; embedding must be allowed, which is YouTube's default).
2. Sign in at `/admin/`, open the subject under **Pick 5!**, and paste the video's link into the problem's **YouTube link** box. `youtube.com/watch?v=…`, `youtu.be/…`, `youtube.com/shorts/…` and `youtube-nocookie.com/embed/…` links all work. To add a video-only problem, click **Add problem**, paste the link, and give it a short title.
3. Click **Save Pick 5!**. The change is live right away; no deploy is needed.

Only the 11-character video ID is saved (validated in `netlify/functions/lib/top-five.mjs` with the same `parseYouTubeId` as the everyday math videos). Any other link is rejected with a message, and the page builds every YouTube URL itself. On the page, a video is a click-to-load facade (`pick5Video` in `public/js/top-five.js`): a lazy-loaded thumbnail and a play button. The `youtube-nocookie.com` player only loads when a visitor clicks, so videos don't slow the first load.

## Algebra 1 course page

`/algebra-1-tutor/` (`public/algebra-1-tutor/index.html`) lists Henry's Algebra 1 topics in his order, each with worked problems or a "Worked problems coming soon." placeholder. It is linked from the home page nav and Algebra 1 card and listed in `sitemap.xml`.

The content is a static data file in the repo, `public/algebra-1-tutor/topics.json`, not an admin editor. Adding a topic or a problem is a data-only change, and it ships with the next deploy.

- `topics` is an ordered list of `{ id, name, problems[] }`. The page numbers topics by position. `id` is a stable lowercase slug (it becomes the link anchor, `#topic-<id>`), so a topic can be renamed by changing only its `name`. A topic may carry `"provisional": true` while its name or scope is still being confirmed. Topic names are provisional: topics 5, 6, 10 and 11 are marked that way, and topic 2's punctuation and the intro wording may also change. Do not put internal notes in `topics.json`; it is served publicly. Keep that kind of note here or in a code comment.
- Each topic holds up to 5 problems in the Pick 5! shape: `{ title, problem, steps[], answer, video }`. Text may use `\(` `\)` or `$$` for math (KaTeX loads only when needed). `video` is an 11-character YouTube ID, or empty for the "coming soon" box.
- `netlify/functions/lib/algebra-course.mjs` validates the file (5-problem cap per topic, required fields, unique slug ids, text and video rules shared with Pick 5!). `tests/algebra-1-course.test.mjs` runs it over the shipped file on every `npm run check`, so bad data fails the gate before it ships. The Pick 5! cap (`TOP_FIVE_LIMITS`) is separate and unchanged.
- `public/js/course-model.js` is the pure data-to-model step (tested on its own), `public/js/course-page.js` is the DOM glue, and `public/js/katex-loader.js` is the KaTeX loader (same pinned version and hashes as the one in `top-five.js`; a test keeps them in step). `public/css/course.css` holds the shared course-page styles.
- The page draws its topics with JavaScript, like Pick 5!. Server-side prerendering (so crawlers see the topics without running JS) is a possible follow-up.

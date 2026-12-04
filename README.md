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

Henry edits the verse of the day and two notes (Math, Other topics) at `/admin/`. Content is stored in Netlify Blobs and served by two Netlify Functions in `netlify/functions/` (`/api/content` public read, `/api/admin` password-protected write). If no verse is saved, the site falls back to the built-in rotating list.

Local testing: `ADMIN_PASSWORD=something npx netlify-cli dev`.

### Admin password

Henry changes the `/admin/` password himself, under **Change password** on `/admin/` (issue #20). He enters the current password and the new one twice (at least 10 characters). The new password works right away and the old one stops working. No deploy is needed.

- **Where it is stored:** only as a salted hash, in Netlify Blobs (store `site`, key `adminPassword`). The record holds the algorithm (`scrypt`), its parameters, a random 16-byte salt and the hash, never the password. The rules live in `netlify/functions/lib/admin-password.mjs` (pure, unit-tested) and the Blobs reads and writes in `netlify/functions/lib/admin-password-store.mjs`.
- **`ADMIN_PASSWORD` is bootstrap and recovery only.** Set it in Netlify (Site configuration → Environment variables) before the first deploy. It signs in only while no stored hash exists. The first password change stores a hash, and from then on `ADMIN_PASSWORD` no longer signs in, even if it matches. Netlify Functions only see a new env value after a deploy, so changing the env var is not how the password is changed.
- **Failed sign-ins:** each wrong password waits 800 ms. Five wrong passwords from one client, each less than 15 minutes after the last, lock that client out for 15 minutes (HTTP 429). That is a rolling gap, not a fixed 15-minute window. Counts are kept in Blobs under `adminLockout/<hashed IP>`; raw IPs are not stored. A successful sign-in clears the count.
- **Recovery (forgotten password):** delete the `adminPassword` blob, then sign in with the current `ADMIN_PASSWORD` value and set a new password under **Change password**. No deploy is needed. Delete the blob in the Netlify dashboard (Data & Storage → Blobs → store `site`) or with the CLI from a linked checkout: `npx netlify-cli blobs:delete site adminPassword`. To clear a lockout early, delete the matching `adminLockout/…` keys the same way. If nobody knows the `ADMIN_PASSWORD` value either, set a new one in Netlify and redeploy before signing in (that path does need a deploy).
- **Deploy previews share this store.** `site` is a site-wide Blobs store, so a lockout on a deploy preview also applies to production. Password changes are rejected outside production (`Password changes are only allowed on the live site`) and do not write the hash; failed-sign-in lockouts still apply on previews.
- Never put a real password in the repo, an issue, a PR, a test or a log. Tests use obviously fake values.

### Pick 5!

Pick 5! (issue #18) is the section first built as "The Top Five" (issue #13); its title gained the exclamation point before launch. Since PR #28 it lives on each subject's own page, not the home page: Algebra 1's is `#pick-5` on `/algebra-1-tutor/`. Old home page links (`/#pick-5`, `/#top-five`, `/#pick-5-algebra-1`, `/#top-five-algebra-1`) are sent there by a one-line script in the home page head. Internal names (`/api/top-five`, `topFiveLoad`/`topFiveSave`, `top-five.*` files) keep the original name so links don't break.

Henry edits Pick 5! at `/admin/`: pick the subject (it shows as "Algebra 1"), then up to five worked problems (problem, one solution step per line, optional answer) and a short intro. Each subject saves on its own. Validation lives in `netlify/functions/lib/top-five.mjs`. Math can be typed plainly (x², √, ≤) or as LaTeX inside `\(` `\)` or `\[` `\]`, which the page typesets with KaTeX (loaded only when needed).

#### Subjects, blob keys and the old key

- **One registry.** `PICK5_SUBJECTS` in `netlify/functions/lib/top-five.mjs` lists each subject's slug, name and page (`algebra-1`, "Algebra 1", `/algebra-1-tutor/` today). The public function, the admin actions and the admin's subject picker all read it.
- **Adding a subject** is a registry entry plus its page: copy the `<section id="pick-5" data-subject="<slug>">` block from `/algebra-1-tutor/` and load `/css/top-five.css` and `/js/top-five.js`. A test checks that each registry subject's page carries its slug. No other code changes.
- **Keys.** Each subject is its own blob in store `site`: `pick5/<slug>` (so `pick5/algebra-1`), holding `{ intro, problems, updatedAt }`. The slug is checked against the registry before a key is built, so an unknown slug gets HTTP 400 and can't name any other key. (Not `topFive/<slug>`: the local Blobs server used by `netlify dev` and the tests stores keys as file paths, and a `topFive/` folder can't sit next to the old `topFive` file.)
- **API.** `GET /api/top-five?subject=<slug>` returns `{ subject, name, intro, problems, updatedAt }`; `GET /api/top-five` with no subject returns the registry. The admin sends `{ action: "topFiveLoad" | "topFiveSave", subject: "<slug>" }` to `/api/admin`.
- **Migration, no manual step.** Before PR #28 every subject was saved together under the single key `topFive`. Until Algebra 1's first save under `pick5/algebra-1`, its reads fall back to the `algebra-1` entry in `topFive`. The first save writes only the new key; nothing deletes `topFive`, which stays as a read-only backup. No other subject ever reads it. The /admin Pick 5! editor reads with strong consistency, like the admin password, so it never loads a stale copy right after a save. The public `/api/top-five` read is eventual (named `PUBLIC_READ` in the code), so a visitor can see a save up to a minute late.
- **Previews share this store.** Saving Pick 5! on a deploy preview writes production data, so test it locally, not on a preview.

#### Adding Henry's Pick 5! videos

Each worked problem can have one YouTube video of Henry working it. The video shows with the typed problem, or replaces it if the problem text is left blank. Until a problem has a video, the page shows a "video coming soon" box of the same 16:9 size, so adding videos later doesn't move the page.

1. Henry uploads the video to YouTube (public or unlisted; embedding must be allowed, which is YouTube's default).
2. Sign in at `/admin/`, choose the subject under **Pick 5!**, and paste the video's link into the problem's **YouTube link** box. `youtube.com/watch?v=…`, `youtu.be/…`, `youtube.com/shorts/…` and `youtube-nocookie.com/embed/…` links all work. To add a video-only problem, click **Add problem**, paste the link, and give it a short title.
3. Click **Save Pick 5!**. The change is live right away; no deploy is needed.

Only the 11-character video ID is saved (validated in `netlify/functions/lib/top-five.mjs` with the same `parseYouTubeId` as the everyday math videos). Any other link is rejected with a message, and the page builds every YouTube URL itself. On the page, a video is a click-to-load facade (`pick5Video` in `public/js/top-five.js`): a lazy-loaded thumbnail and a play button. The `youtube-nocookie.com` player only loads when a visitor clicks, so videos don't slow the first load.

## Algebra 1 course page

`/algebra-1-tutor/` (`public/algebra-1-tutor/index.html`) lists Henry's Algebra 1 topics in his order, each with worked problems or a "Worked problems coming soon." placeholder. It is linked from the home page nav and Algebra 1 card and listed in `sitemap.xml`. It also carries the Algebra 1 Pick 5! (see above), above the topic list.

The content is a static data file in the repo, `public/algebra-1-tutor/topics.json`, not an admin editor. Adding a topic or a problem is a data-only change, and it ships with the next deploy.

- `topics` is an ordered list of `{ id, name, description?, problems[] }`. `description` is an optional unit blurb (at most 400 characters), shown under the topic heading. The page numbers topics by position. `id` is a stable lowercase slug (it becomes the link anchor, `#topic-<id>`), so a topic can be renamed by changing only its `name`. A topic may carry `"provisional": true` while its name or scope is still being confirmed. The only provisional topic is topic 16 (Graphing Systems of Inequalities). Do not put internal notes in `topics.json`; it is served publicly. Keep that kind of note here or in a code comment.
- Each topic holds up to 5 problems in the Pick 5! shape: `{ title, problem, steps[], answer, video }`. Text may use `\(` `\)` or `$$` for math (KaTeX loads only when needed). `video` is an 11-character YouTube ID, or empty for the "coming soon" box.
- `netlify/functions/lib/algebra-course.mjs` validates the file (5-problem cap per topic, required fields, unique slug ids, text and video rules shared with Pick 5!). `tests/algebra-1-course.test.mjs` runs it over the shipped file on every `npm run check`, so bad data fails the gate before it ships. The Pick 5! cap (`TOP_FIVE_LIMITS`) is separate and unchanged.
- `public/js/course-model.js` is the pure data-to-model step (tested on its own), `public/js/course-page.js` is the DOM glue, and `public/js/katex-loader.js` is the KaTeX loader (same pinned version and hashes as the one in `top-five.js`; a test keeps them in step). `public/css/course.css` holds the shared course-page styles.
- The page draws its topics with JavaScript, like Pick 5!. Server-side prerendering (so crawlers see the topics without running JS) is a possible follow-up.

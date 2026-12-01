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

Pick 5! (issue #18) is the section first built as "The Top Five" (issue #13); its title gained the exclamation point before launch. The home page section is `#pick-5`; an alias anchor keeps old `#top-five` links working, and subject links work as `#pick-5-algebra-1` or `#top-five-algebra-1`. Internal names (`topFive` blob key, `/api/top-five`, `topFiveLoad`/`topFiveSave`, `top-five.*` files) keep the original name so saved data and links don't break.

Henry also edits Pick 5! at `/admin/`: up to five worked problems (problem, one solution step per line, optional answer) for each subject, starting with Algebra 1. He can add, rename, reorder, and remove subjects there. It is stored under its own blob key (`topFive`) so it never overwrites the verse and notes. The home page reads it from `/api/top-five`; the admin uses the `topFiveLoad` and `topFiveSave` actions on `/api/admin`. Validation lives in `netlify/functions/lib/top-five.mjs`. Math can be typed plainly (x², √, ≤) or as LaTeX inside `\(` `\)` or `\[` `\]`, which the page typesets with KaTeX (loaded only when needed).

#### Adding Henry's Pick 5! videos

Each worked problem can have one YouTube video of Henry working it. The video shows with the typed problem, or replaces it if the problem text is left blank. Until a problem has a video, the page shows a "video coming soon" box of the same 16:9 size, so adding videos later doesn't move the page.

1. Henry uploads the video to YouTube (public or unlisted; embedding must be allowed, which is YouTube's default).
2. Sign in at `/admin/`, open the subject under **Pick 5!**, and paste the video's link into the problem's **YouTube link** box. `youtube.com/watch?v=…`, `youtu.be/…`, `youtube.com/shorts/…` and `youtube-nocookie.com/embed/…` links all work. To add a video-only problem, click **Add problem**, paste the link, and give it a short title.
3. Click **Save Pick 5!**. The change is live right away; no deploy is needed.

Only the 11-character video ID is saved (validated in `netlify/functions/lib/top-five.mjs` with the same `parseYouTubeId` as the everyday math videos). Any other link is rejected with a message, and the page builds every YouTube URL itself. On the page, a video is a click-to-load facade (`pick5Video` in `public/js/top-five.js`): a lazy-loaded thumbnail and a play button. The `youtube-nocookie.com` player only loads when a visitor clicks, so videos don't slow the first load.

# Site template, build and delivery

Stage: LIVE · Commit: 22d30fc · Tier: 1 · Facts as of 16 December 2026
Manifest: [superstructure/site-template-and-build/component.toml](../../superstructure/site-template-and-build/component.toml)
Open defects: one High (old pages are still being published, see [B4](#b4-verified-defects-and-runtime-uncertainties)).

This document describes one part of the site for the map, the internal view of Post Fiat's products that reads the manifest above. "Stage: LIVE" means the part is serving the public. "Tier: 1" means it is a read-only surface, so the sections a transactional surface would need are left out on purpose: A4 (controls), A6 (workflows), B2 (API and persistence) and B3 (prompts).

**Contents**
- [Section A: User Guide](#section-a-user-guide)
- [Section B: Technical Reference](#section-b-technical-reference)

## Section A: User Guide

### A1. Purpose, Non-Goals, Key Terms

goodalexander.com is a publication. A reader arrives from the @goodalexander X account or a search, reads a commentary piece or looks up a market, and may subscribe by email. This component is the frame most pages sit in: the main layouts, the home page, the shared type and colours, the build that turns the repository into a website, and the delivery of that website to the reader.

Not every page uses the frame. The model API page and the five scroll-format commentary pieces are finished HTML files that bypass the layouts. The home page and the market pages each carry their own header. A page type can also add its own scripts and data, and that cost belongs to its component.

This component owns how fast and how reliably a page arrives. It does not own what a page says. Each content area has its own component:

| Area | How it is produced | Component |
| --- | --- | --- |
| Commentary, essays, the Doom Thesis text, routine and trading pages | A person writes and edits it | `commentary`, `doom-thesis`, `standing-pages` |
| Market profiles, earnings call briefings, the on-chain stocks directory, trade ideas, the Doom Index panel | A job generates it from data or from a language model | `markets`, `earnings-briefings`, `market-directory-tools`, `trade-ideas`, `doom-index` |
| The X account, newsletter sign-up, traffic counts | Partly by hand, partly by a build step | `x-account`, `newsletter-and-api-signup`, `traffic-measurement` |
| The NAVCoin panel on a trade idea | Rendered by its own partial from its own data file. No idea has a coin attached, so no buy control is shown | `navcoin-checkout` |

Key terms:

- **Static site.** Every page is a finished file made ahead of time. No server builds a page when a reader asks for it.
- **Build.** The step that turns the repository into the finished files.
- **Deploy.** Publishing a finished build to the public address.
- **Template.** The shared layout files that give each kind of page its structure.
- **Publisher.** Anything that pushes to the `master` branch, the only branch the site is built from in practice. A person is one. The daily market history job is another.
- **Feed.** A data file that a page draws from and that some job is expected to keep current.

### A2. What Happens Automatically vs. On Request

Automatically, when someone pushes to `master`: the site is rebuilt, two checks run, a traffic tag is added to each page that is not a redirect, and the result replaces the public site. Nobody presses a button. A push that fails the build or a check leaves the previous site in place. Several pushes close together are not each guaranteed their own deploy: a newer run in the same queue can replace one that is still waiting, and any run can fail.

Automatically, in the reader's browser: the page loads two font families from Google, and a traffic tag reports the visit to Google Analytics. On the home page a script takes today's date from the reader's clock, and the follower count and video list from a data file shipped with the site. The video cards show thumbnail images loaded from YouTube's image servers.

Only on request: an email address is sent to the newsletter forwarder when the reader submits the form. A video player loads from YouTube only after the reader clicks a card.

There is no sign-in anywhere on the site. Every page is the same for every reader.

**Warning for readers and the owner.** The public site still serves pages that a clean build no longer produces, including a page titled "Positions" last built in 2023. They are not linked from anywhere, but anyone with the address can open them. See the High-severity defect in B4.

### A3. User Stories

1. **First visit from X.** A reader taps a link in a post and lands on a commentary piece. The text is readable as soon as the page file arrives, because the article is in the page itself and does not wait for a script.
2. **Returning reader.** A reader opens the home page, sees one lead commentary piece and three more beneath it, and follows the Archive link to the older posts. A build check fails the deploy unless the archive page lists each post from Hugo's own post index exactly once. The four pieces on the home page are written into the layout itself, so they change only when someone edits that block.
3. **Reader on a phone with a poor connection.** The page file for the home page is about 3 KB compressed and a market profile is about 7 KB. The font request asks for swap display, which tells the browser to show text in its own font first and switch when the web font arrives. If the fonts never arrive, the browser's own fonts stay. No test in this repository measures how long that takes on a phone.
4. **Subscriber.** A reader types an email address and submits. The form shows success when the forwarder answers with a success status, and a plain error when it answers with a failure or cannot be reached. The request has no time limit of its own, and the page cannot tell whether an unanswered request was recorded.
5. **Author publishing.** The author pushes a post to `master`. The build and deploy take a few minutes. A reader who loaded a page just before the deploy can keep seeing the old copy for up to ten minutes more, because of the edge cache. If the build breaks, the old site stays up and the failed run is visible in the repository's Actions tab.

### A5. Data Feeds and Visible States

The pages this component owns draw on one feed, the home page data file. Feeds that belong to other components, including the data file behind the NAVCoin panel, are covered by those components.

| What the reader sees | Where it comes from | How it is refreshed | If it is missing or old |
| --- | --- | --- | --- |
| Latest commentary on the home page | A block of four links written into the home page layout between two marker comments | By hand, or by a tool outside this repository. No script here writes it | The block keeps showing the last pieces placed there. A newer post reaches the archive but not the home page |
| Follower count on the home page | `data.js`, a data file committed to the repository | By hand. The script that writes it is not in this repository | With no data, the figure written into the layout, "175K", stays. Old data is shown with no age check and no date |
| Video list on the home page | The same data file | By hand | With no data the grid is empty. With scripts off, a link to the YouTube channel appears in its place |
| Today's date in the top bar | The reader's own clock | On load | The layout contains a fixed date that shows if scripts are off |
| Fonts | Google Fonts | On load | The browser falls back to its own fonts |

The home page data file was last generated on 6 November 2026, which makes the follower figure 40 days old on the date of this document. The newest piece in the commentary block is dated 8 November 2026; whether the block is behind depends on whether a newer piece has been published, which the block itself cannot show. The page script can print the date of the figure, but the layout has no place for it, so the reader sees no date. Both are listed as defects in B4.

A page that fails to build is never half-published. The reader sees the last good site.

### A7. Privacy, Retention, External Providers

The site stores nothing about a reader on its own. It makes these calls from the reader's browser:

| Feature | Data sent | Provider | Retention | When |
| --- | --- | --- | --- | --- |
| Fonts | The reader's network address and browser details | Google Fonts | Under Google's policy | Every page load |
| Traffic tag | Page address, referrer, browser details, a Google visitor identifier | Google Analytics | Under Google's policy, in the publication's Analytics property | Every page load, except on redirect pages |
| Newsletter sign-up | The email address, a label naming which form was used, and a hidden field that only automated senders fill | The publication's forwarder, which passes the address to Beehiiv | Until the reader unsubscribes | Only on submit |
| Video thumbnails | The reader's network address and browser details | YouTube's image servers | Under Google's policy | As a video card nears view on the home page; the browser decides exactly when |
| Video player | Whatever YouTube collects from an embedded player | YouTube, through its no-cookie address | Under Google's policy | Only after a click |

With scripts off, the home page forms have no address to send to. Submitting one reloads the page with the email address in the page address and in the browser history. The traffic tag does not run with scripts off, but it would report that address if the same link were opened later with scripts on. This is listed in B4.

Market pages and the model API page make further calls to a trading venue and a pricing endpoint. Those are described in the `markets` and `newsletter-and-api-signup` components.

## Section B: Technical Reference

### B1. Limits, Timeouts, Quotas, Pricing

The site is free to read. Hosting is GitHub Pages.

| Item | Value | Consequence |
| --- | --- | --- |
| Hugo version | 0.121.1 extended, pinned in the deploy workflow | A newer Hugo is not used until the pin changes |
| Theme | PaperMod, as a git submodule | The home page and market pages use their own layouts and do not depend on it |
| Deploy trigger | Push to `master`, or a manual run. The workflow also names `main`, a branch this repository does not have | Runs share one concurrency group and a running deploy is never cancelled. A push that arrives while another is waiting can replace the waiting one |
| Second deploy path | The telemetry workflow, started by hand, also builds and deploys | It runs the traffic tag step but not the archive check |
| Build destination | `./public`, which is also a tracked folder with 455 files | The build does not empty it first. See B4 |
| Edge cache | `max-age=600` | A reader may see a page up to ten minutes old after a deploy |
| Repository size | 1,446 tracked files at the pinned commit; about 166 MB under `static` and `content` | About one sixth of GitHub Pages' 1 GB published-site limit |

Measured performance on 16 December 2026, from a data-centre host in the United States, compressed transfer:

| Page | Time to first byte | Page file size |
| --- | --- | --- |
| Home | 0.30 s | 3.4 KB |
| Markets directory | 0.29 s | 6.0 KB |
| A market profile (NVDA) | 0.29 s | 7.4 KB, plus a 99 KB data file loaded after |
| Trade ideas | 0.30 s | 4.4 KB |
| Doom Thesis | 0.30 s | 29.9 KB |
| A scroll-format commentary piece | 0.30 s | 25.4 KB |

These are single readings from one location. They are a baseline, not a guarantee. They do not measure render time on a phone, which no test in this repository measures.

The manifest declares two health measurements with these bounds: home page time to first byte, normal at 500 ms or less and red at 1,500 ms or more; failed deploys among the last five, normal at zero and red at one. The bounds were chosen when this spec was written, from the baseline above. No job collects either measurement yet, so the map shows both as gaps and not as healthy.

### B4. Verified Defects and Runtime Uncertainties

Verified from the repository at the pinned commit, most severe first. The owner named in the manifest owns each fix. Categories: Privacy/security is a flaw that exposes something; UX/design is a flaw a reader meets; Deployment is a flaw in how the site is built or run; Code-vs-code is two files in this repository that disagree.

| Category | Severity | Affected surface | User impact | Exact cause | Workaround | Recommended fix |
| --- | --- | --- | --- | --- | --- | --- |
| Deployment | High | Whole site | Pages that a clean build no longer produces are still public. On 16 December 2026 twelve such files answered on the live site, among them `/positions/` (last built in 2023), `/dashboard/`, `/ux/` and `/page/1/` to `/page/4/`. The source files for the dashboard and layout test pages are still tracked; the build no longer writes them to those addresses | 455 files of an old build are tracked under `public/`. Both workflows check the repository out, build into that same folder without emptying it, and upload the folder. Any tracked file the new build does not overwrite is published as it was | None for a reader. An operator can list them by building into an empty folder and comparing | Delete `public/` from the repository, ignore it, and build with a clean destination |
| Privacy/security | Medium | Home page sign-up forms with scripts off | The reader's email address is placed in the page address on submit | The two forms in `layouts/index.html` have no `action` or `method`; only the script in `static/app.js` stops the browser's default submit | None | Give the forms a real destination or disable them without scripts |
| UX/design | Medium | Home page follower count and video list | A reader sees an audience figure that may be weeks old, with no date | `static/data.js` is committed by hand and its builder is not in this repository. `static/app.js` writes the date into an element with id `dataNote`, and `layouts/index.html` has no such element | None for the reader | Bring the builder into a tracked repository, run it on a schedule, and print the date beside the figure |
| UX/design | Medium | Home page commentary block | A new commentary piece can be published and never appear on the home page | The four links sit between `commentary:start` and `commentary:end` comments in `layouts/index.html`; nothing in this repository regenerates them | Edit the block when publishing | Render the block from the post list at build time |
| Deployment | Medium | Whole site | A change that slows every page would deploy without any warning | The main workflow has two checks, described in B5. Nothing measures page weight or response time | Measure by hand after a template change | Add a page-weight check to the build and a collector for the two declared measurements |
| Deployment | Medium | Archive | A post left out of both of Hugo's post lists, or one of the standalone commentary pieces, could go missing without failing the deploy | `scripts/test_homepage_index.py` compares the archive page with Hugo's own `/archives/` page. It does not read the source folder, and it only recognises addresses under `/posts/` or `/post/` | Check a new piece by hand after publishing | Compare against the source files, and include the standalone commentary addresses |
| Code-vs-code | Low | Telemetry workflow | A manual run would write follower counts into a folder the site no longer has, and would deploy without the archive check | `.github/workflows/update-the-merge-telemetry.yml` and its scripts target `static/the-merge/`, which was removed | Do not run it | Repoint the script at the home page data file or delete the workflow |

Not provable from source:

- Whether the Google Analytics property is receiving data.
- Whether the newsletter forwarder is up at any given moment.
- Real render time on phones and in regions other than the one measured.
- Which of the tracked `public/` files are stale. The count of twelve comes from one clean build compared with the folder on 16 December 2026.

### B5. Code, Schema, Route, Test Map

| Responsibility | Authoritative file |
| --- | --- |
| Site settings, menus, base address | `config.toml` |
| Home page | `layouts/index.html`, `static/app.js`, `static/data.js`, `static/styles.css` |
| Default page frame for posts and standing pages | `layouts/_default/baseof.html`, `single.html`, `list.html`; `layouts/partials/header.html`, `footer.html`, `extend_head.html`, `home_info.html`, `toc.html` |
| Publication header and footer shared with market pages | `layouts/partials/publication/` |
| Archive and search pages | `layouts/_default/ga-archive.html`, `archives.html`, `search.html` |
| Build and deploy | `.github/workflows/hugo.yml` |
| Check 1, archive | `scripts/test_homepage_index.py`. Requires a link from the home page to the archive, and requires the archive page to list each post address found on Hugo's `/archives/` page exactly once |
| Check 2, traffic tag | `scripts/add_google_analytics.py` (owned by `traffic-measurement`). For every HTML file in which it does not detect a meta-refresh redirect, it requires a page head and stops the deploy if it finds one of the Google tracking patterns it knows, other than one exact copy of its own tag. Detected redirects are left unchanged |
| Map manifests and their checker | `superstructure/`, `scripts/check-superstructure` |

Templates that sit in the shared folders but belong to other components: `layouts/_default/doom.html` and `doom-checklist.html` (`doom-index`), `layouts/_default/routine.html` (`standing-pages`), `layouts/partials/markets/` (`markets`, `earnings-briefings`), `layouts/partials/trade-ideas/` (`navcoin-checkout`), `layouts/shortcodes/subscribe.html` (`newsletter-and-api-signup`), and `assets/css/extended/doom-thesis.css` (`doom-index`).

Building locally, from the repository root with the pinned Hugo version:

```sh
git submodule update --init
hugo --gc --minify --baseURL https://goodalexander.com/ --destination /tmp/ga-check
python3 scripts/test_homepage_index.py /tmp/ga-check
```

Use an empty destination. The deploy workflow does not, which is the cause of the High-severity defect.

Rolling back a bad deploy that passed both checks: revert the commit on `master` and push. The revert is built and deployed like any other push. There is no faster path, and the edge cache can keep serving the bad page for up to ten minutes after the revert is live.

Tests: both checks run in the main workflow. The telemetry workflow runs only the second. There is no test for the home page script, for the fallback values, or for page weight.

Adjacent specs: [Market profiles and total return charts](market-profiles-v1.md).

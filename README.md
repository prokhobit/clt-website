# CLT website code

Source of truth for the custom CSS and JS on commonwealthlyrictheater.com (Webflow).
Anything that runs on the site should match a file here.

## Global

| File | Used by |
| --- | --- |
| `global/clt-master.css` | Design system. Site settings → Head code, via jsDelivr |
| `global/clt-core.js` | Curtain, Lenis, reveals, dialogs, lighting. Site settings → Footer code, via jsDelivr |
| `global/clt-mainnav.js` | Inline in the Main Nav component |
| `global/clt-mainnav-group.{css,js}` | Inline in the Main Nav component, in its own Code Embed before the main one. The "Booking / Touring" item |
| `global/clt-form-tracking.js` | Site settings → Footer code, via jsDelivr |
| `global/clt-form-guard.js` | Spam traps + phone/state checks for every form. **Built, not loaded by the site yet.** Goes in Site settings → Footer code, via jsDelivr (after clt-core) |

## Pages

| File | Used by |
| --- | --- |
| `pages/<page>/<page>.css` | That page's Code Embeds |
| `pages/<page>/<page>.js` | That page → Before `</body>`, via jsDelivr pinned to the release tag (`.min.js`) |
| `pages/shared/performances.js` | Site settings → Footer code, via jsDelivr (Home + Events). One CMS item per showtime, merged back into one row per date. Tickets buttons go to `/tickets` only when `window.CLT_TICKETS_URL` is set |
| `pages/tickets/tickets.{js,css}` | /tickets → page head (CSS) and Before `</body>` (JS), via jsDelivr pinned to the release tag. Markup of its embeds: `pages/tickets/tickets.sections.html` |
| `pages/pinocchio-tour-booking/pinocchio-tour-booking.{css,js}` | /pinocchio-tour-booking → page head (CSS) and Before `</body>` (JS), via jsDelivr pinned to the release tag |
| `pages/about-us/about-team-cms.js` | Inline in About → Before `</body>` |

## Tests and checks

- `node tools/check-publish.mjs [--live] [--known <file>] [--shots <dir>]` — **run before every publish.** Opens every page of
  the staging site (`--live`: the real one) at four screen sizes and lists past dates, dead links, placeholder text, script
  errors, files that don't load, sideways scrolling and a missing heading. It only looks: no form is sent and no cookie choice is
  made. Exit code 0 = nothing new, 1 = something to fix, 2 = it could not finish. The rules are in `tools/lib/publish-rules.mjs`.
- `node --test` — unit tests for the pure helpers (`tests/`). GitHub runs them on every push (`.github/workflows/tests.yml`).
- `node tools/check-tickets.mjs [--cdn] [--shots <dir>]` — staging /tickets: picker, desktop choice, deep link, phone sheet.
- `node tools/check-forms.mjs [--cdn]` — live /contact and /pinocchio-for-schools: fills each form as the Oct 2026 bot
  and as a person, prints what would reach Webflow (the form endpoint is answered locally, nothing is submitted).
- `node tools/check-checkout-consent.mjs [--cdn]` — live /tickets under each cookie choice: the checkout frame's
  `trackingConsent` and every Meta event (event requests are blocked, so no test data reaches the pixel).
- `node tools/check-performances.mjs [--tickets] [--cdn] [--shots <dir>]` — loads staging Home and Events in headless Chrome
  with the local `performances.js` / `clt-master.css` swapped in (or as served with `--cdn`) and prints each date row.

## Hosting

Code is served by jsDelivr straight from this repo's release tags, so the repo must stay public.
GitHub Pages is turned off. Possible future move: Cloudflare Pages on our own subdomain
(works with a private repo, adds branch preview links and control over caching).

## Media

Videos and poster images live in Webflow Assets (`cdn.prod.website-files.com`), not in this repo.

## Releasing

Webflow loads global files from a pinned tag, so pushing alone changes nothing on the site.

1. Commit and push.
2. Tag a new version: `git tag v1.0.1 && git push --tags`.
3. Update the version in the Webflow site head/footer code and in each page's Before `</body>` code, then publish.

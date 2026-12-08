# AGENTS.md

Guidance for working on Omledt, distilled from actually testing it.

## What this repo is

Omledt (**O**ptimized **M**obile **L**andscape **E**ntity **D**etail **T**weak,
pronounced "omlet") is a Home Assistant custom integration that fixes the entity
**more-info** dialog on short landscape screens. The Echo Show 5's 960×480 is
the motivating case: there HA's dialog is broken — the brightness slider
compresses to 216px tall, the content overflows its container by 93px, and the
power button lands below the fold so you must scroll to reach it.

Omledt ships a frontend module that, on viewports at or below a configurable
height, flips linear controls horizontal (left = 0%, right = 100%) and resizes
the controls that cannot be flipped.

**Zero effect on viewports taller than the threshold is a hard requirement** —
tested, not incidental. A regression there silently degrades the normal desktop
and portrait-phone experience.

### Architecture in one paragraph

The Python side deliberately does almost nothing: `__init__.py` registers a
static path and calls `add_extra_js_url()`, and the config/options flow writes
`frontend/config.json`. All behaviour lives in `frontend/omledt.js`, which the
browser fetches at startup alongside `config.json`. Options therefore take
effect on the **next page load**, never immediately. The module observes the
DOM (piercing shadow roots), patches the controls listed in a `TARGETS`
registry, and reverts everything when the viewport grows past the threshold.

**When a Home Assistant update breaks a control, the fix is almost always a
single `TARGETS` entry.** That registry is deliberately the one place that
describes what to patch, so version drift is a one-line change.

### Structure

```
custom_components/omledt/
├── __init__.py            # static path + add_extra_js_url + config.json writer
├── config_flow.py         # one-step setup, options flow
├── const.py               # URL_BASE, VERSION, DEFAULTS
├── manifest.json          # dependencies: frontend, http
├── translations/
├── frontend/
│   ├── omledt.js          # ← all the behaviour lives here
│   └── config.json        # options served to the module (rewritten at runtime)
└── brand/icon.png
dev/                       # docker-compose + seeded HA config, live-mounted
scripts/                   # setup_dev.py (onboard+mint token), verify_seed.py
tests/                     # pytest (Python) + tests/frontend/ (Playwright)
docs/                      # how-it-works.md, testing.md, screenshots/
.github/                   # CI (hassfest, HACS action, ruff+pytest), issue/PR templates
```

### Where to find things

| I want to know… | Read |
|---|---|
| What it does, how to install | `README.md` |
| **Why it works** — the three root causes | `docs/how-it-works.md` |
| Manual test matrix (viewports × entities) | `docs/testing.md` |
| Dev setup, adding a `TARGETS` entry | `CONTRIBUTING.md` |
| Original design, measurements, open questions | `PLAN.md` |
| How to test without one-shotting yourself | this file |
| Release history | `CHANGELOG.md` |

Start with `docs/how-it-works.md` when diagnosing breakage after a HA update —
it exists so nobody has to rediscover the root causes from scratch.

## The feedback cycle

**Do not one-shot a test.** Write a script, run it once, and you get one data
point and no way to follow up when something unexpected appears. Use a
persistent session instead so each observation can inform the next query.

`playwright-cli` is installed and keeps a browser alive across commands:

```bash
playwright-cli open "http://localhost:8123/"
playwright-cli resize 960 480
playwright-cli snapshot                 # get element refs
playwright-cli click f3e213             # act on a ref
playwright-cli eval "() => ..."         # query the DOM
playwright-cli screenshot               # look at it
```

Refs expire on navigation — re-run `snapshot` or `find` after any navigation.

Work in sequence: discover structure → assert → act → re-assert → screenshot.
Let each result decide the next command.

## Read the DOM *and* the pixels

Both are needed; each catches what the other misses.

- **DOM assertions are authoritative.** Geometry, attributes, and injected
  styles are precise and scriptable. Use these for pass/fail.
- **Screenshots catch what you did not think to assert** — overlapping
  elements, wrong gradient direction, content hidden behind a fixed bar.

### Piercing shadow DOM

HA renders essentially everything inside nested shadow roots. A plain
`document.querySelector` returns `null` for anything interesting, and
`document.elementFromPoint` stops at the `HOME-ASSISTANT` host. Use a recursive
walker everywhere:

```js
function find(root, pred, out = [], d = 0) {
  if (d > 25) return out;
  root.querySelectorAll("*").forEach((el) => {
    if (pred(el)) out.push(el);
    if (el.shadowRoot) find(el.shadowRoot, pred, out, d + 1);
  });
  return out;
}
```

Probe incrementally. Querying several unknowns in one expression fails with an
unhelpful `Cannot read properties of null` — walk the tree one level at a time
until you know what exists.

### Screenshots go stale — verify before trusting one

Headed Chrome that is occluded or minimized stops repainting, so the capture
returns an old frame. The file writes, its byte size changes, and the image is
frozen. This cost real time: I asserted against screenshots showing a page I
had already navigated away from.

**Do not inject a marker div and eyeball it.** That approach is flawed twice
over:

1. Eyeballing is subjective and easy to get wrong on a busy frame.
2. HA's dialog is an overlay that can sit *above* a `position:fixed` marker
   appended to `body`. A perfectly **live** capture can therefore hide the
   marker, and "stale" becomes indistinguishable from "occluded".

**Do not use `visibility:hidden` on `<home-assistant>` either.** HA's own
descendants set `visibility: visible` to escape ancestor hiding, so the dialog
stays painted and the check silently reports "stale" on a live capture. Measured
here: the center pixel stayed `(250,163,93)` after hiding.

**Use a differential capture** — destroy the page content, which no CSS
override can rescue:

```bash
playwright-cli screenshot --filename a.png
playwright-cli eval "() => { document.body.innerHTML=''; document.documentElement.style.background='#ff00ff'; return 1 }"
playwright-cli screenshot --filename b.png
```

Then **sample pixels** rather than eyeballing or trusting the image viewer:

```bash
python3 -c "
from PIL import Image
b=Image.open('b.png').convert('RGB')
n=len(b.getcolors(maxcolors=1000000) or [])
print('distinct colours:', n, '->', 'LIVE' if n==1 else 'STALE')"
```

Do **not** compare against an expected RGB value — the blank colour came back
as `(243,44,248)` where I'd hard-coded `(246,45,247)`, so exact matching
reported STALE on a perfectly live capture. "Exactly one distinct colour" is
the property that actually matters: the page was destroyed, so nothing but the
background can be in the frame.

Two further traps this avoids:

- **Hashes alone are ambiguous.** Matching `md5sum` output means either "stale"
  or "my change had no visual effect". Confirm the blank actually happened
  before believing it.
- **The image viewer can serve you a stale render too.** I read back a
  screenshot that showed a full dialog while the file's own pixels were solid
  magenta. Trust pixel values from PIL, not what the image appears to show.

Reload to restore state afterwards. If it reports `STALE`, the window is not
repainting: `playwright-cli close`, `playwright-cli open`, re-login, and
re-run the observation.

## Frontend iteration: bust the cache

`omledt.js` is served as `/omledt/omledt.js?v={VERSION}` and the browser caches
it hard. Editing the file changes nothing until the URL changes:

1. Bump `VERSION` in `custom_components/omledt/const.py`
2. Bump `version` in `manifest.json` and `frontend/config.json`
3. `docker compose -f dev/docker-compose.yml restart`
4. Wait for `GET /` to return 200
5. `playwright-cli reload`, then confirm via
   `performance.getEntriesByType('resource')` that the new `?v=` loaded

Always verify the served bytes match the file (`curl ... | wc -c` vs `wc -c`)
before blaming the code.

**A version string only busts cache once.** Bumping 1.0.0 → 1.0.5 and then
setting it *back* to 1.0.0 re-serves the original cached module to any browser
that already saw 1.0.0 — the URL is identical. Either keep moving forward, or
start a fresh browser profile.

### Dev mode hot reload (no version bump, no restart)

The dev container sets `OMLEDT_DEV=1`, which makes `_write_config_sync` write
`"dev": true` into `config.json`. When `config.dev` is true, `omledt.js`
polls `/omledt/omledt.js` and `/omledt/config.json` every second and calls
`location.reload()` when either ETag changes. So in dev:

1. Edit `custom_components/omledt/frontend/omledt.js` (or change an option).
2. Save — the browser reloads itself within ~1s.

No `VERSION` bump, no `docker compose restart`, no `playwright-cli reload`
needed for the module itself. Keep the version-bump flow above for releases and
for any browser running with `dev: false`.

## What to assert

At **787x393** (the motivating device):

- slider has no `vertical` attribute, `aria-orientation="horizontal"`,
  `width > height` **and `width > 0`**
- `ha-more-info-info`: `scrollHeight - clientHeight === 0` (no overflow)
- power button bounding box `bottom <= 480`
- injected `style[data-omledt]` count > 0, and every one of them is a
  `target-*` key (any `phase2-*` key means a reverted change crept back)
- layout is HA's own: `more-info-light` and its `.controls` are both
  `flex-direction: column`, **no element has `order !== 0`**, and the state
  header sits above `.controls`
- `.state` computes to `36px` (HA's default) and `.time-row` is visible with
  non-empty text

The `width > 0` and `order === 0` checks are the two that catch regressions
the others miss: the host collapses to 0px if the `:host` rule loses its
definite width, and a leftover `order` means phase 2 is still being applied.

At **1920×1080** and **393×852** — the over-application guard:

- slider stays `vertical`, box `130×320`
- **zero** `style[data-omledt]` elements exist

This guard matters as much as the fix. Tall viewports are untouched by
construction, and a regression there silently degrades the normal desktop
experience.

Also worth covering: close/reopen re-applies; `enabled: false` and a lowered
`threshold` leave the DOM untouched; resizing across the threshold re-applies.

## Driving interactions

**Stub `callService` before dragging** — never let a test hit a real entity:

```js
const h = document.querySelector("home-assistant").hass;
window.__calls = [];
h.callService = function (...a) {
  window.__calls.push(JSON.parse(JSON.stringify(a)));
  return Promise.resolve();
};
```

Take the stub from `document.querySelector("home-assistant").hass`, not from
`window.hassConnection` (which only exposes `auth` and `conn`). Re-check the
stub is still in place if a drag yields nothing — HA replaces `hass` on state
updates.

Dragging must be **real mouse movement in small steps**. Hammer.js needs a
10px pan threshold, and a synthetic `pointerdown`/`pointerup` pair dispatched
on the host does not reach the inner `.slider` element:

```bash
playwright-cli mousemove 250 246
playwright-cli mousedown
for x in 300 350 400 450 500 550; do playwright-cli mousemove $x 246; done
playwright-cli mouseup
```

## Driving HA's APIs

The REST config-entry route is `/api/config/config_entries/options/flow`
(two calls: POST to start with `{"handler": ENTRY_ID}` returning a `flow_id`,
then POST to that flow's URL with `user_input`). Getting the path wrong returns
`404` or `Invalid flow specified`.

For entity and entry listings, the websocket API is easier than guessing REST
routes — connect, `{"type":"auth","access_token":...}`, then
`{"id":1,"type":"config_entries/get","domain":"omledt"}`.

Options take effect on the **next page load** (the module fetches `config.json`
once at startup), so always reload after changing them.

## Console is a signal

`playwright-cli` writes per-page-load logs to `.playwright-cli/console-*.log`.
Grep them for `Omledt:` to see whether a pass ran, failed, or was skipped —
absence of a warning is itself evidence. Note the logs are per page load and
WebSocket errors during a container restart are expected noise.

## Running the suite

```bash
ruff check . && ruff format --check .   # lint
node --check custom_components/omledt/frontend/omledt.js
python -m pytest tests/ -q              # 7 tests
```

Keep `AGENTS.md`, `CONTRIBUTING.md`, and `docs/testing.md` in sync when a
strategy here changes.

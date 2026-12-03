# AGENTS.md

Guidance for working on Omledt, distilled from actually testing it.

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

### Verifying screenshots are live

Screenshots silently go stale (window occluded): the file writes, the size
changes, the content is an old frame. Before trusting any capture, inject an
unmistakable marker and confirm it appears:

```js
const d = document.createElement("div");
d.style.cssText = "position:fixed;left:0;top:0;width:300px;height:60px;background:red;z-index:999999";
d.textContent = "LIVE";
document.body.appendChild(d);
```

If `LIVE` is missing from the image, the capture is stale — restart the
browser (`playwright-cli close` then `open`) and re-login.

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

## What to assert

At **960×480** (the motivating device):

- slider has no `vertical` attribute, `aria-orientation="horizontal"`,
  `width > height`
- `ha-more-info-info`: `scrollHeight - clientHeight === 0` (no overflow)
- power button bounding box `bottom <= 480`
- injected `style[data-omledt]` count > 0

At **1920×1080** and **393×852** — the over-application guard:

- slider stays `vertical`, box `130×320`
- **zero** `style[data-omledt]` elements exist

This guard matters as much as the fix. Tall viewports are untouched by
construction, and a regression here silently degrades the normal desktop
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

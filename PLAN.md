# PLAN — Omledt

**O**ptimized **M**obile **L**andscape **E**ntity **D**etail **T**weak
*Pronounced "omlet", like the breakfast food.*

**Status:** Planned — not yet implemented
**Target:** Home Assistant 2026.12+
**Packaging:** Marketplace (HACS) **Integration** type

---

## 1. Summary

Home Assistant's entity **more-info** dialog degrades badly on short landscape
screens (the Echo Show 5's 960×480 being the motivating case). The vertical
brightness slider compresses to 216px, the drawer content overflows its
container by 93px, and the power button lands below the fold — so users must
scroll to reach it, and dragging the slider often scrolls the page instead.

Omledt is a small Home Assistant integration that ships a frontend module. On
viewports at or below a configurable height it flips linear controls
horizontal (left = 0%, right = 100%) and resizes the controls that cannot be
flipped, restoring usable touch targets and eliminating the overflow.

It installs from the **Marketplace** in two clicks, uninstalls cleanly, and is
scoped so that tall viewports (desktop, phones in portrait) are untouched.

### Goals

- Fix every reported symptom at 960×480: slider usability, overflow, power
  button reachability, scroll-vs-drag conflict.
- Apply the fix to **all** Home Assistant controls that use the `45vh`
  sizing pattern, not just lights.
- Zero effect on viewports taller than the threshold — verified by test.
- Two-click install, one-click uninstall, no `configuration.yaml` editing, no
  restart on install.
- Ship as a public repository others can install directly.

### Non-goals

- Changing Home Assistant's dialog *mode* (drawer vs. centred modal). That is
  driven by HA's own media query and works acceptably; we only fix what is
  *inside* the dialog.
- Patching controls that are already usable at 480px height.
- Supporting HA < 2026.12 (before the Marketplace / current dialog internals).

---

## 2. Problem analysis (verified against HA 2026.12.0)

All measurements below were taken from a live instance with Playwright at
three viewports, and source references are from the `home-assistant/frontend`
`dev` branch.

### 2.1 Measured behaviour

| Viewport | Dialog mode | Slider `ha-control-slider` | Content vs. container | Power button |
|---|---|---|---|---|
| 1920×1080 | centred modal | 130×**320** | 513 / 561 ✅ | y=573 ✅ |
| 393×852 | bottom-sheet drawer | 130×**320** | 688 / 736 ✅ | y=668 ✅ |
| 960×480 | bottom-sheet drawer | 130×**216** ⚠️ | 409 / 364 → **93px overflow** ⚠️ | y=477, bottom edge **525 > 480** ⚠️ |

The 960×480 dialog reports `class="drawer bottom open"` with
`HA-MORE-INFO-INFO` at `scrollHeight 457 / clientHeight 364`.

### 2.2 Root cause 1 — dialog mode

`src/components/ha-adaptive-dialog.ts`:

```ts
export const ADAPTIVE_DIALOG_MEDIA_QUERY =
  "(max-width: 870px), (max-height: 500px)";
```

At 960×480 the **height** half trips, so HA renders `ha-bottom-sheet` instead
of `ha-dialog`. Confirmed by fresh-load sweeps: 960×520 → centred dialog,
960×500 → bottom-sheet.

The mode is decided **once at mount** (`_modeSet`) and then held stable, so it
does not respond to later resizes unless `allow-mode-change` is set.

> We do **not** change this. A drawer at 960×480 is a reasonable choice; only
> its contents are broken.

### 2.3 Root cause 2 — hardcoded `45vh` + `min-height: 200px`

`src/state-control/light/ha-state-control-light-brightness.ts` lines 104–115:

```css
ha-control-slider {
  position: relative;
  height: 45vh;
  max-height: 320px;
  min-height: 200px;
  --control-slider-thickness: 130px;
  ...
}
```

45% of 480 = **216px**, versus 320px on desktop. This single rule is the
compression. The `min-height: 200px` floor is what guarantees overflow on
screens shorter than ~490px regardless of orientation — this is a genuine
upstream bug worth reporting separately (see §10).

### 2.4 Root cause 3 — hardcoded `vertical` attribute

Same file, line 81 — a bare attribute in the Lit template:

```ts
return html`
  <ha-control-slider
    touch-action="none"
    vertical          <-- unconditional
    .value=${this.value}
    ...
```

It is not conditional, not configurable, and not exposed as a CSS variable.
`ha-control-slider` branches on it in **both** CSS (`:host([vertical])`) and
JS (`_getPercentageFromEvent` reads `this.vertical` to choose the Y axis).

> **Consequence:** CSS alone cannot fix this. A `transform: rotate(90deg)`
> would look horizontal but drag vertically, because `getBoundingClientRect()`
> returns the axis-aligned box while `clientHeight` stays untransformed. The
> fix must remove the attribute, i.e. JavaScript.

### 2.5 The full inventory — 12 sites

`grep -r "45vh" src/` returns 12 matches. They are **not** all flippable, and
the plan treats them in three groups.

**Group A — linear controls with `vertical` → flip horizontal**

| Host component | Inner control | Source |
|---|---|---|
| `ha-state-control-light-brightness` | `ha-control-slider` | `:81`, `:106` |
| `ha-state-control-fan-speed` | `ha-control-slider` | `:154`, `:181` |
| `ha-state-control-fan-speed` | `ha-control-select` | `:131`, `:192` |
| `ha-state-control-valve-position` | `ha-control-slider` | `:70`, `:94` |
| `ha-state-control-valve-buttons` | `ha-control-button-group` | `:118`, `:130` |
| `ha-state-control-alarm_control_panel-modes` | `ha-control-select` | `:101`, `:118` |
| `light-color-temp-picker` | `ha-control-slider` | `:89`, `:214` |

**Group B — switch + button column → flip**

| Host component | What | Source |
|---|---|---|
| `ha-state-control-toggle` | `ha-control-switch` | `state-control-styles.ts:9` |
| `ha-state-control-lock-toggle` | `ha-control-switch` | same |
| `ha-state-control-valve-toggle` | `ha-control-switch` | same |
| (same three) | `.buttons` column, `width:130px; height:45vh` | `state-control-styles.ts:22` |

**Group C — 2D / square → cannot flip, only shrink**

| Host component | What | Why it can't flip |
|---|---|---|
| `ha-state-control-cover` | `.control`, `width: clamp(200px,45vh,300px)` + `aspect-ratio:1/1` | Explicitly square circular slider |
| `light-color-rgb-picker` | `ha-hs-color-picker` | `<canvas>` colour wheel |
| `more-info-lock` | `.status`, big lock icon | Not directional |

> **Design consequence:** the patch has two treatments, `flip` and `fit`.
> An implementation that assumes "everything becomes horizontal" will stall on
> Group C.

### 2.6 Confirmed mechanism

A live proof-of-concept against the instance, with `hass.callService` stubbed
so no real service call was made:

- Removed the `vertical` attribute → `aria-orientation` became `horizontal`,
  element persisted across re-render.
- Injected `<style>` into the two relevant shadow roots.
- Result: slider went **130×216 → 842×130**.
- Dragged left→right: value **22 → 99**, `callService` recorded
  `light.turn_on { brightness_pct: 99 }` ✅

This validates the entire approach before a line of the integration is written.

---

## 3. Architecture

### 3.1 Why a Marketplace Integration

| Requirement | How it is met |
|---|---|
| Easy install | Marketplace → add repo → Download. Config flow loads immediately, **no restart** (Marketplace loads integrations with a config flow right away). |
| Easy uninstall | Marketplace → Uninstall removes `custom_components/omledt/`. The `add_extra_js_url` registration dies with the process. |
| Easy toggle | Options flow → disable without uninstalling. |
| Share publicly | Public GitHub repo + `hacs.json` + README badge → others add it as a custom repository, or it enters the catalog. |

A "Dashboard" (plugin) type was considered and rejected: it only loads on
dashboards, has no place to put options, and offers no runtime toggle.

### 3.2 Delivery of the frontend module

Standard pattern used by `custom_icons`, `browser_mod`, and others:

```python
# custom_components/omledt/__init__.py
from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig


async def async_setup_entry(hass, entry):
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(URL_BASE, str(FRONTEND_DIR), False),
        ]
    )
    add_extra_js_url(hass, f"{URL_BASE}/omledt.js?v={VERSION}")
    return True
```

Static paths may only be registered once, so registration is guarded by a
`hass.data` flag and is idempotent across reloads.

**Known caveat:** `add_extra_js_url` is fire-and-forget, unlike Lovelace
resources which are awaited. Issue
[frontend#53890](https://github.com/home-assistant/frontend/issues/53890)
documents a race — but it only affects `customElements.define()`, which we do
**not** call. Our module only observes and mutates the DOM, so it is
unaffected. This is documented in `docs/how-it-works.md`.

### 3.3 Configuration delivery

The JS module must learn the user's options (enabled, threshold, layout mode)
without re-registering the module URL on every change.

**Approach:** the integration serves `config.json` next to `omledt.js`. The
module fetches it once at startup; on failure it falls back to defaults.
Changing options therefore takes effect on the next page load — documented in
the README.

```json
{ "enabled": true, "threshold": 500, "layout": true, "version": "1.0.0" }
```

### 3.4 Frontend module design

```
omledt.js
├── loadConfig()              fetch config.json, fall back to defaults
├── shouldApply()             matchMedia(`(max-height: ${threshold}px)`)
├── walkShadowRoots()         depth-first generator piercing shadow DOM
├── apply()                   called on startup + MutationObserver
│   ├── flipPass()            Group A + B: remove [vertical], inject sizing
│   └── fitPass()             Group C: inject sizing only
├── revert()                  on matchMedia change → restore attributes,
│                             remove every <style data-omledt>
└── phase2Layout()            light dialog: row layout (§3.5)
```

**Re-application is mandatory.** HA recreates the more-info element on every
open, so a one-shot patch reverts on the next open. A `MutationObserver` on
`document.body` with `subtree: true, childList: true` re-applies whenever a
target host appears. Injected styles carry `data-omledt` so they are trivially
findable and removable.

**Safety rails:**

- Gate everything behind `shouldApply()`. Tall viewports never see a mutation.
- Read `localStorage["ha-version"]`; if it is outside the tested range, log a
  console warning (`Omledt: untested HA version X.Y.Z`) rather than failing
  silently. This turns future HA breakage into an actionable bug report.
- Wrap each pass in `try/catch` so one broken component cannot abort the rest.
- Never call `callService` or touch entity state — the module is presentational
  only.

**Target discovery** uses an explicit registry rather than a heuristic, so
HA-version drift is a one-file fix:

```js
const TARGETS = [
  { host: "ha-state-control-light-brightness", sel: "ha-control-slider", mode: "flip" },
  { host: "ha-state-control-fan-speed",        sel: "ha-control-slider", mode: "flip" },
  { host: "ha-state-control-fan-speed",        sel: "ha-control-select", mode: "flip" },
  // ... Group A and B ...
  { host: "ha-state-control-cover",            sel: ".control",          mode: "fit"  },
  { host: "light-color-rgb-picker",            sel: "ha-hs-color-picker",mode: "fit"  },
  { host: "more-info-lock",                    sel: ".status",           mode: "fit"  },
];
```

### 3.5 Phase 2 — light dialog layout

Requested layout: **[power] [—— slider ——] [22%]**

Requires coordinated CSS in **three** shadow roots, using flex `order` — no
DOM moves, which would fight Lit's re-rendering.

| Shadow root | Change |
|---|---|
| `more-info-light` | `:host` → row + wrap; `.controls` → `order:1`, row; `ha-icon-button-group` → `order:-1` (power first); `ha-more-info-state-header` → `order:2`; effects `div` → `order:3`, `flex-basis:100%` |
| `ha-more-info-state-header` | hide `.time-row` ("13 hours ago"); reduce `.state` font-size from 36px so it sits beside the slider |
| `ha-state-control-light-brightness` | (Group A sizing, already covered) |

The percentage lives in `ha-more-info-state-header`, a **sibling** of
`.controls` — this is why Phase 2 needs three injections instead of two, and
why it is scheduled after Phase 1 (§9).

Hiding `.time-row` is the default; an option exposes it for users who want it.

---

## 4. Repository structure

```
ha-omledt/
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml          # requires HA version + viewport
│   │   ├── feature_request.yml
│   │   └── config.yml
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/
│       ├── validate.yml            # hassfest + hacs action
│       ├── test.yml                # ruff + pytest
│       └── frontend.yml            # playwright (docker-backed)
├── custom_components/omledt/
│   ├── __init__.py                 # static path + add_extra_js_url
│   ├── manifest.json
│   ├── config_flow.py              # one-step setup → no restart
│   ├── const.py                    # URL_BASE, DEFAULTS, VERSION
│   ├── strings.json
│   ├── translations/en.json
│   ├── frontend/
│   │   ├── omledt.js               # the patch
│   │   └── config.json             # defaults; overwritten at runtime
│   └── brand/
│       └── icon.png                # required by Marketplace
├── dev/
│   ├── docker-compose.yml
│   ├── config/                     # gitignored except *.yaml
│   │   ├── configuration.yaml      # seed — see §6
│   │   └── .gitignore
│   └── README.md
├── scripts/
│   ├── setup_dev.py                # wait for HA, onboard, mint token
│   └── verify_seed.py              # assert expected entities exist
├── tests/
│   ├── conftest.py
│   ├── test_config_flow.py
│   ├── test_init.py
│   └── frontend/
│       ├── playwright.config.ts
│       └── specs/
│           ├── viewports.spec.ts   # the 3-viewport matrix
│           └── layout.spec.ts      # phase 2 assertions
├── docs/
│   ├── how-it-works.md             # root causes + mechanism (§2)
│   ├── testing.md                  # manual test matrix
│   └── screenshots/                # before/after per viewport
├── .gitignore
├── hacs.json
├── LICENSE                         # MIT
├── README.md
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── CHANGELOG.md
└── PLAN.md                         # this file
```

### Key files

**`hacs.json`**
```json
{
  "name": "Omledt",
  "homeassistant": "2026.12.0",
  "render_readme": true
}
```

**`custom_components/omledt/manifest.json`**
```json
{
  "domain": "omledt",
  "name": "Omledt",
  "codeowners": ["@<owner>"],
  "config_flow": true,
  "dependencies": ["frontend", "http"],
  "documentation": "https://github.com/<owner>/ha-omledt",
  "issue_tracker": "https://github.com/<owner>/ha-omledt/issues",
  "iot_class": "calculated",
  "requirements": [],
  "single_config_entry": true,
  "version": "1.0.0"
}
```

Shape confirmed against `thomasloven/hass-custom_icons`, the closest existing
frontend-only integration. `iot_class: "calculated"` is correct — Omledt
touches no devices. `dependencies` guarantees `frontend` and `http` are up
before we register the static path.

---

## 5. Options

Exposed via an options flow, served to the module through `config.json`.

| Option | Type | Default | Purpose |
|---|---|---|---|
| `enabled` | bool | `true` | Master switch — revert without uninstalling |
| `threshold` | int (px) | `500` | Apply when viewport height ≤ this. Matches HA's own `(max-height: 500px)` breakpoint. |
| `layout` | bool | `true` | Phase 2: power-left / percentage-right row |
| `hide_time_row` | bool | `true` | Phase 2: hide "13 hours ago" |

`threshold` is exposed because "short" is device-dependent — an Echo Spot
(480×480) and a phone in landscape (852×393) may want different cutoffs.

---

## 6. Development environment

### 6.1 Why Docker, not a HAOS image

A HAOS `.ova` is ~1GB, needs a hypervisor, cannot run in CI, and takes minutes
to boot. A container gives the identical frontend build (both serve the same
`hass_frontend` package), starts in seconds, is fully scriptable, and is what
`integration_blueprint` and most integration repos use. The config directory is
plain files — trivially seedable and gitignorable.

**This is a deliberate deviation from the original request for a HAOS image.**
If production parity is ever needed (add-ons, supervisor), the same
`dev/config/` mounts into a HAOS VM unchanged — documented as an appendix in
`CONTRIBUTING.md`.

### 6.2 `dev/docker-compose.yml`

```yaml
services:
  homeassistant:
    image: ghcr.io/home-assistant/home-assistant:2026.12.0   # pinned for reproducibility
    ports:
      - "8123:8123"
    volumes:
      - ./config:/config
      - ../custom_components:/config/custom_components         # live-mount for dev
    environment:
      TZ: ${TZ:-UTC}
    restart: unless-stopped
```

Pinning the tag keeps tests reproducible; bumping it is an explicit,
reviewable act. The live mount means Python edits need only an HA restart and
JS edits only a browser reload.

### 6.3 Seeded entities

`dev/config/configuration.yaml` — one `demo:` line yields the bulk of the
coverage, plus explicit groups and template lights for the cases demo does not
provide:

```yaml
default_config:

demo:            # lights, fans, covers, valves, locks, alarm panel, climate…

light:
  - platform: group            # grouped lights (the reported entity was a group)
    name: "Omledt Group"
    entities:
      - light.bed_light
      - light.kitchen_lights

  - platform: group
    name: "Omledt RGB Group"
    entities:
      - light.office_rgbw_lights
      - light.living_room_rgbww_lights

template:
  - light:                     # brightness only → plain slider, no colour UI
      - name: "Omledt Dimmer Only"
        state: "{{ states('input_boolean.omledt_dimmer') == 'on' }}"
        level: "{{ (states('input_number.omledt_level') | float(0)) | round(0) }}"
        turn_on:  [{ service: input_boolean.turn_on, target: { entity_id: input_boolean.omledt_dimmer } }]
        turn_off: [{ service: input_boolean.turn_off, target: { entity_id: input_boolean.omledt_dimmer } }]

  - light:                     # no brightness → ha-state-control-toggle (Group B)
      - name: "Omledt On Off Only"
        state: "{{ states('input_boolean.omledt_onoff') == 'on' }}"
        turn_on:  [{ service: input_boolean.turn_on, target: { entity_id: input_boolean.omledt_onoff } }]
        turn_off: [{ service: input_boolean.turn_off, target: { entity_id: input_boolean.omledt_onoff } }]
```

**Coverage this produces:**

| Need | Source |
|---|---|
| Multicolour lights (HS, RGBW, RGBWW, colour-temp, effects) | `demo:` → `light.bed_light`, `light.office_rgbw_lights`, `light.living_room_rgbww_lights`, `light.entrance_color_white_lights` |
| Grouped lights | `light: platform: group` |
| Fans (percentage + preset) | `demo:` → `fan.living_room_fan`, `fan.percentage_full_fan`, `fan.preset_only_limited_fan` |
| Covers (square control, Group C) | `demo:` → `cover.living_room_window`, `cover.garage_door`, `cover.pergola_roof` |
| Valves (position + buttons) | `demo:` → `valve.back_garden`, `valve.front_garden` |
| Locks (switch + `.status`) | `demo:` → `lock.front_door`, `lock.openable_lock` |
| Alarm modes (`ha-control-select`) | `demo:` → alarm control panel |
| Brightness-only light | `template:` above |
| On/off-only light (Group B) | `template:` above |

> **Entity IDs marked above are expected, not assumed.** `scripts/verify_seed.py`
> runs after first boot, queries `/api/states`, and asserts the full expected
> set exists — printing a table of any that differ. This is a required step in
> `CONTRIBUTING.md`, not an optional nicety, because demo entity IDs derive
> from device names and can change upstream.

### 6.4 `scripts/setup_dev.py`

1. Poll `GET /api/` until HA responds.
2. Complete onboarding via `POST /api/onboarding` (admin user).
3. Mint a long-lived access token for Playwright.
4. Write credentials to `dev/config/.storage`-adjacent `.env.test` (gitignored).
5. Run `verify_seed.py`.

`CONTRIBUTING.md` documents both the scripted path and the manual path.

### 6.5 `.gitignore`

```
dev/config/.storage/
dev/config/home-assistant_v2.db
dev/config/*.log
dev/config/deps/
dev/config/tts/
dev/config/.env.test
__pycache__/
*.pyc
.pytest_cache/
node_modules/
test-results/
playwright-report/
```

Runtime state is ignored; the seed YAMLs are committed in place, so editing the
seed requires no copy step.

---

## 7. Testing

### 7.1 Automated — Playwright (`tests/frontend/`)

The core regression guard. Three viewports, asserted on every PR:

| Viewport | Assertion |
|---|---|
| 1920×1080 | slider **vertical**; no `[data-omledt]` elements exist |
| 393×852 | slider **vertical**; no `[data-omledt]` elements exist ← *the over-application guard* |
| 960×480 | slider **horizontal** (width > height); no vertical overflow in the dialog; power button fully within viewport; drag left→right increases brightness |

Additional specs:

- **Drag correctness** — stub `callService`, drag, assert `brightness_pct`
  increases. (Never asserts against a real entity: no live service calls.)
- **Re-application** — close and reopen the dialog, assert the patch reapplied.
- **Toggle** — set `enabled: false`, reload, assert untouched.
- **Threshold** — set `threshold: 400`, reload at 960×480, assert untouched.
- **Phase 2 layout** — assert power button is leftmost and percentage text is
  rightmost in `.controls` row.

Screenshots are captured per viewport into `docs/screenshots/` for the README
and for visual review.

### 7.2 Automated — Python (`tests/`)

`pytest-homeassistant-custom-component`:

- config flow creates an entry; single-instance enforced
- options flow persists and rewrites `config.json`
- `async_setup_entry` registers the static path exactly once (idempotency)
- `async_setup_entry` calls `add_extra_js_url` with the expected URL
- unload removes the registration

### 7.3 CI

| Workflow | Runs |
|---|---|
| `validate.yml` | `home-assistant/actions/hassfest` + `hacs/action` (`category: integration`) on push/PR/nightly |
| `test.yml` | `ruff check` + `ruff format --check` + `pytest` |
| `frontend.yml` | docker-compose up → `setup_dev.py` → Playwright (nightly + manual dispatch; PRs if runtime proves stable) |

`hassfest` and the HACS action are both **required** before catalog submission
(§9).

### 7.4 Manual matrix (`docs/testing.md`)

A contributor-facing table of viewports × entities, including the real device
sizes:

| Device | Viewport |
|---|---|
| Echo Show 5 | 960×480 |
| Echo Show 8 | 1280×800 |
| Echo Spot | 480×480 |
| iPhone (portrait) | 393×852 |
| Desktop | 1920×1080 |

**On-device testing with KioskSatellite is explicitly called out** — its Android
WebView may differ from desktop Chromium in touch handling, and that is the
actual deployment target. This cannot be covered by Playwright.

---

## 8. Documentation & community health

The bar: a stranger should be able to install it, report a useful bug, and
open a mergeable PR without asking a question.

### `README.md`

- Badges: build, validation, latest release, HACS/Marketplace
- One-line description + **before/after screenshots** at 960×480
- `my.home-assistant.io` install badge:
  `https://my.home-assistant.io/redirect/marketplace_repository/?owner=<owner>&repository=ha-omledt&category=integration`
- Install (Marketplace), Configure, Uninstall — each a short numbered list
- Options table (§5)
- Compatibility table (HA version × status)
- "How it works" link, "Why not upstream?" link
- License

### `CONTRIBUTING.md`

- **Dev setup**: prerequisites (Docker), `docker compose up`, `setup_dev.py`,
  `verify_seed.py`, first-run onboarding
- How to test your change (automated + manual matrix)
- Code style (ruff), commit conventions, PR process
- **"Adding a target"**: how to extend `TARGETS` when HA adds a new `45vh`
  control — the single most likely contribution
- HAOS-in-a-VM appendix for those wanting production parity

### `docs/how-it-works.md`

The root-cause analysis from §2, written for contributors. Its purpose is to
let someone diagnose breakage after an HA update **without** rediscovering the
three root causes from scratch.

### Issue templates

`bug_report.yml` makes the two fields that determine diagnosability
**required**:

- `ha_version` (prefilled hint: check Settings → About)
- `viewport` (width × height)
- plus: entity domain, screenshot, browser/WebView

`feature_request.yml` asks for the target component tag name, which is what a
`TARGETS` entry needs.

### `PULL_REQUEST_TEMPLATE.md`

Checklist: tested at all three viewports, screenshots included, `TARGETS`
updated if adding a control, docs updated, `hassfest` + HACS action pass.

### Also

- `CODE_OF_CONDUCT.md` (Contributor Covenant)
- `LICENSE` (MIT — required for catalog submission; OSI-approved)
- `CHANGELOG.md` (Keep a Changelog format)
- `SECURITY.md` (private reporting path)

---

## 9. Milestones

| # | Milestone | Contents | Depends |
|---|---|---|---|
| **M0** | Scaffold | Repo structure, `LICENSE`, `hacs.json`, `manifest.json`, CI workflows, issue/PR templates | — |
| **M1** | Dev environment | `docker-compose.yml`, seed config, `setup_dev.py`, `verify_seed.py`, `CONTRIBUTING.md` dev section | M0 |
| **M2** | Integration core | `__init__.py`, config flow, options flow, `config.json` serving | M1 |
| **M3** | **Phase 1 patch** | `omledt.js`: flip pass (Groups A+B), fit pass (Group C), MutationObserver, revert | M2 |
| **M4** | **Phase 2 layout** | Light dialog row: power left, percentage right | M3 |
| **M5** | Tests | Playwright viewport matrix + Python tests, all green in CI | M3, M4 |
| **M6** | Docs & assets | `README.md` with screenshots, `docs/*`, brand icon | M5 |
| **M7** | Release | v1.0.0 GitHub release, custom-repo install verified end-to-end | M6 |
| **M8** | Catalog | PR to `hacs/default` → `./integration`, My-badge live | M7 |

**M3 is the critical milestone** — it delivers every symptom the user
reported. M4 is cosmetic and deliberately sequenced after it so Phase 1 can be
shipped and validated independently.

---

## 10. Risks & open questions

### Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| HA internals change each release (tag renames, Lit re-render changes) | **High** | Explicit `TARGETS` registry = one-file fix; version guard logs a console warning outside the tested range; `docs/how-it-works.md` explains the mechanism; nightly CI catches drift |
| Shadow-root injection blocked by future HA sandboxing | Low | Precedent: card-mod has done this for years |
| `add_extra_js_url` load race ([#53890](https://github.com/home-assistant/frontend/issues/53890)) | Low | Only affects `customElements.define()`, which we never call |
| Phase 2 CSS fights Lit re-rendering | Medium | `!important` + MutationObserver re-apply; assert in Playwright |
| Group C "fit" treatment looks wrong on cover / colour wheel | Medium | Visual iteration against screenshots; per-target opt-out flag |
| KioskSatellite WebView behaves differently from desktop Chromium | Medium | Explicit on-device test step in `docs/testing.md` — **cannot be covered by CI** |
| `demo:` entity IDs change upstream | Medium | `verify_seed.py` fails loudly rather than tests passing vacuously |

### Open questions

1. **Should this be submitted upstream?** The `min-height: 200px` overflow
   (§2.3) is a genuine bug affecting *any* screen under ~490px tall and is
   worth a standalone upstream issue/PR. The orientation change (§2.4) is a
   **design** change — HA's contributor docs explicitly specify "a vertical
   slider" as the main control, so expect pushback. Recommendation: file the
   overflow bug separately, keep Omledt as the community solution for the
   orientation change.
2. **Phase 2 default** — is power-left/percentage-right right for *all* users,
   or should `layout` default to `false` and be opt-in? Currently planned as
   `true`.
3. **License** — MIT assumed (catalog requires OSI-approved).
4. **Repository visibility** — must be public for Marketplace install by others.

### Out of scope, noted for the future

- Fixing the equivalent overflow in **cards** (tile, etc.) that also embed
  these controls outside a dialog.
- A generic "short screen" theme for the rest of the HA UI.

---

## Appendix A — Verified source references

| Fact | Location |
|---|---|
| Dialog mode media query | `src/components/ha-adaptive-dialog.ts` → `ADAPTIVE_DIALOG_MEDIA_QUERY` |
| `45vh` inventory (12 sites) | `grep -rn "45vh" src/` |
| Hardcoded `vertical` (lights) | `src/state-control/light/ha-state-control-light-brightness.ts:81` |
| `45vh`/`min-height` (lights) | same file, lines 104–115 |
| Shared switch/button styles | `src/resources/state-control-styles.ts` |
| Slider drag math branches on `vertical` | `src/components/ha-control-slider.ts` → `_getPercentageFromEvent` |
| Light dialog structure (`.controls`, siblings) | `src/dialogs/more-info/controls/more-info-light.ts` |
| State header (`.state`, `.time-row`) | `src/dialogs/more-info/components/ha-more-info-state-header.ts` |
| `add_extra_js_url` API | `homeassistant/components/frontend/__init__.py` |
| Frontend-only manifest precedent | `thomasloven/hass-custom_icons/manifest.json` |

## Appendix B — Measured evidence

```
1920x1080  dialog=580x629 centred   slider=130x320  content=513/561   overflow=0
393x852    dialog=393x804 drawer    slider=130x320  content=688/736   overflow=0
960x480    dialog=960x432 drawer    slider=130x216  content=409/364   overflow=93px
                                                        power button bottom edge = 525 > 480

Breakpoint sweep @ width 960: 520px → ha-dialog (centred)
                              500px → bottom-sheet (drawer)

Proof of concept @ 960x480 (callService stubbed, no real service call):
  remove [vertical] + inject CSS → slider 130x216 → 842x130
  drag left→right                → value 22 → 99
                                → light.turn_on { brightness_pct: 99 }  ✅
```

/* Omledt frontend module */
const DEFAULTS = { enabled: true, threshold: 500, layout: true, hide_time_row: true };

let config = { ...DEFAULTS, version: "1.0.0" };

async function loadConfig() {
  try {
    const res = await fetch("/omledt/config.json", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      config = { ...DEFAULTS, ...data };
    }
  } catch (e) {
    console.warn("Omledt: failed to load config, using defaults", e);
  }
}

function shouldApply() {
  return window.matchMedia(`(max-height: ${config.threshold}px)`).matches;
}

const TARGETS = [
  { host: "ha-state-control-light-brightness", sel: "ha-control-slider", mode: "flip" },
  { host: "ha-state-control-fan-speed", sel: "ha-control-slider", mode: "flip" },
  { host: "ha-state-control-fan-speed", sel: "ha-control-select", mode: "flip" },
  { host: "ha-state-control-valve-position", sel: "ha-control-slider", mode: "flip" },
  { host: "ha-state-control-valve-buttons", sel: "ha-control-button-group", mode: "flip" },
  { host: "ha-state-control-alarm_control_panel-modes", sel: "ha-control-select", mode: "flip" },
  { host: "light-color-temp-picker", sel: "ha-control-slider", mode: "flip" },
  { host: "ha-state-control-toggle", sel: "ha-control-switch", mode: "flip" },
  { host: "ha-state-control-lock-toggle", sel: "ha-control-switch", mode: "flip" },
  { host: "ha-state-control-valve-toggle", sel: "ha-control-switch", mode: "flip" },
  { host: "ha-state-control-toggle", sel: ".buttons", mode: "flip" },
  { host: "ha-state-control-lock-toggle", sel: ".buttons", mode: "flip" },
  { host: "ha-state-control-valve-toggle", sel: ".buttons", mode: "flip" },
  { host: "ha-state-control-cover", sel: ".control", mode: "fit" },
  { host: "light-color-rgb-picker", sel: "ha-hs-color-picker", mode: "fit" },
  { host: "more-info-lock", sel: ".status", mode: "fit" },
];

function allRoots() {
  const roots = [document];
  const seen = new Set([document]);
  const stack = [document];
  // collect shadow roots recursively
  function collect(root) {
    try {
      const els = root.querySelectorAll ? root.querySelectorAll("*") : [];
      els.forEach((el) => {
        if (el.shadowRoot && !seen.has(el.shadowRoot)) {
          seen.add(el.shadowRoot);
          roots.push(el.shadowRoot);
          collect(el.shadowRoot);
        }
      });
    } catch (e) {}
  }
  collect(document);
  return roots;
}

function findAll(selector) {
  const out = [];
  for (const root of allRoots()) {
    try {
      root.querySelectorAll(selector).forEach((el) => out.push(el));
    } catch (e) {}
  }
  return out;
}

function injectStyle(root, key, cssText) {
  try {
    let style = root.querySelector(`style[data-omledt="${key}"]`);
    if (!style) {
      style = document.createElement("style");
      style.setAttribute("data-omledt", key);
      root.appendChild(style);
    }
    style.textContent = cssText;
  } catch (e) {
    console.warn("Omledt: inject failed", e);
  }
}

let scheduled = false;
let followUps = 0;
const observedRoots = new WeakSet();
const observers = [];

// HA renders the more-info dialog progressively: the host element is inserted
// first, then its shadow root is attached, then its children render. A single
// MutationObserver pass therefore runs before the targets exist. Re-run a few
// times with a short delay to catch the later passes.
const FOLLOW_UP_DELAYS = [150, 400, 900];

function scheduleApply() {
  if (scheduled) return;
  scheduled = true;
  const run = () => {
    scheduled = false;
    try {
      applyAll();
    } catch (e) {
      console.warn("Omledt: apply failed", e);
    }
    if (followUps < FOLLOW_UP_DELAYS.length) {
      const delay = FOLLOW_UP_DELAYS[followUps++];
      scheduled = true;
      setTimeout(run, delay);
    } else {
      followUps = 0;
    }
  };
  if (window.requestAnimationFrame) window.requestAnimationFrame(run);
  else setTimeout(run, 16);
}

// MutationObserver does not descend into shadow DOM, and HA renders the
// more-info dialog inside HOME-ASSISTANT's shadow root. Observe every shadow
// root we can reach, and re-scan for new ones after each apply.
function observeAll() {
  for (const root of allRoots()) {
    if (observedRoots.has(root)) continue;
    observedRoots.add(root);
    try {
      const obs = new MutationObserver(() => scheduleApply());
      obs.observe(root, { childList: true, subtree: true });
      observers.push(obs);
    } catch (e) {
      /* root may not be observable */
    }
  }
}

function flipCssFor(sel) {
  // The host's own `min-height: 200px` would otherwise win over `height`, and
  // `align-items: center` parents leave the host content-sized (width 0), so we
  // clear the min sizes and give the host a definite flex basis.
  if (sel === "ha-control-slider") {
    return (
      ":host { flex: 1 1 0 !important; min-width: 0 !important; } " +
      "ha-control-slider { height: var(--control-slider-thickness, 130px) !important; " +
      "min-height: 0 !important; max-height: none !important; width: 100% !important; }"
    );
  }
  if (sel === "ha-control-select") {
    return (
      ":host { flex: 1 1 0 !important; min-width: 0 !important; } " +
      "ha-control-select { height: var(--control-select-thickness, 130px) !important; " +
      "min-height: 0 !important; max-height: none !important; width: 100% !important; }"
    );
  }
  if (sel === "ha-control-button-group") {
    return (
      ":host { flex: 1 1 0 !important; min-width: 0 !important; } " +
      "ha-control-button-group { height: var(--control-button-group-thickness, 100px) !important; " +
      "min-height: 0 !important; max-height: none !important; width: 100% !important; }"
    );
  }
  if (sel === "ha-control-switch") {
    return (
      ":host { flex: 1 1 0 !important; min-width: 0 !important; } " +
      "ha-control-switch { height: var(--control-switch-thickness, 130px) !important; " +
      "min-height: 0 !important; max-height: none !important; width: 100% !important; }"
    );
  }
  if (sel === ".buttons") {
    return (
      ":host { flex: 1 1 0 !important; min-width: 0 !important; } " +
      ".buttons { flex-direction: row !important; height: var(--control-switch-thickness, 130px) !important; " +
      "min-height: 0 !important; max-height: none !important; width: 100% !important; } " +
      ".buttons ha-control-button { flex: 1 1 0 !important; height: 100% !important; }"
    );
  }
  return "";
}

function extraCssFor(host, sel) {
  // The colour-temp gradient is hardcoded `to bottom`; when the slider is
  // flipped horizontal it must run left→right to stay meaningful. This style
  // is injected into the picker's own shadow root, so target the slider.
  if (host === "light-color-temp-picker" && sel === "ha-control-slider") {
    return (
      "ha-control-slider { --control-slider-background: " +
      "linear-gradient(to right, var(--gradient)) !important; }"
    );
  }
  return "";
}

function fitCssFor(sel) {
  if (sel === ".control") {
    return ".control { width: clamp(160px, 40vh, 216px) !important; }";
  }
  if (sel === "ha-hs-color-picker") {
    return "ha-hs-color-picker { height: clamp(160px, 40vh, 216px) !important; }";
  }
  if (sel === ".status") {
    return ".status { height: clamp(160px, 40vh, 216px) !important; }";
  }
  return "";
}

function applyTargets() {
  for (const t of TARGETS) {
    try {
      const hosts = findAll(t.host);
      for (const host of hosts) {
        const root = host.shadowRoot;
        if (!root) continue;
        const els = root.querySelectorAll(t.sel);
        els.forEach((el) => {
          if (t.mode === "flip" && el.hasAttribute("vertical")) {
            el.setAttribute("data-omledt-vertical", "");
            el.removeAttribute("vertical");
          }
        });
        const cssText =
          (t.mode === "flip" ? flipCssFor(t.sel) : fitCssFor(t.sel)) +
          extraCssFor(t.host, t.sel);
        if (cssText) {
          injectStyle(root, `target-${t.host}-${t.sel.replace(/[^a-z]/g, "")}`, cssText);
        }
      }
    } catch (e) {
      console.warn("Omledt: target pass failed", t, e);
    }
  }
}

function phase2() {
  if (!config.layout) return;
  try {
    const hosts = findAll("more-info-light");
    for (const host of hosts) {
      const root = host.shadowRoot;
      if (!root) continue;
      injectStyle(
        root,
        "phase2-more-info-light",
        ":host { flex-direction: row !important; flex-wrap: wrap !important; align-items: center !important; gap: var(--ha-space-3, 12px) !important; } " +
          ".controls { order: 1 !important; flex-direction: row !important; align-items: center !important; flex: 1 1 auto !important; margin-bottom: 0 !important; gap: var(--ha-space-3, 12px) !important; } " +
          "ha-icon-button-group { order: -1 !important; } " +
          "ha-more-info-state-header { order: 2 !important; } " +
          ".controls + div { order: 3 !important; flex-basis: 100% !important; }"
      );
    }
  } catch (e) {
    console.warn("Omledt: phase2 light failed", e);
  }
  try {
    const headers = findAll("ha-more-info-state-header");
    for (const host of headers) {
      const root = host.shadowRoot;
      if (!root) continue;
      let cssText = ".state { font-size: 24px !important; }";
      if (config.hide_time_row) {
        cssText += " .time-row { display: none !important; }";
      }
      injectStyle(root, "phase2-state-header", cssText);
    }
  } catch (e) {
    console.warn("Omledt: phase2 header failed", e);
  }
}

function revertAll() {
  try {
    // restore vertical attributes
    allRoots().forEach((root) => {
      try {
        root.querySelectorAll("[data-omledt-vertical]").forEach((el) => {
          el.setAttribute("vertical", "");
          el.removeAttribute("data-omledt-vertical");
        });
      } catch (e) {}
    });
    // remove injected styles
    allRoots().forEach((root) => {
      try {
        root.querySelectorAll("style[data-omledt]").forEach((s) => s.remove());
      } catch (e) {}
    });
  } catch (e) {
    console.warn("Omledt: revert failed", e);
  }
}

function versionGuard() {
  if (versionGuard.warned) return;
  try {
    const raw = localStorage.getItem("ha-version");
    if (!raw) return;
    let v = raw;
    try {
      v = JSON.parse(raw); // stored JSON-encoded, e.g. "\"2026.12.0\""
    } catch (e) {
      /* keep raw */
    }
    if (typeof v === "string" && !v.startsWith("2026.12")) {
      console.warn(`Omledt: untested HA version ${v}`);
      versionGuard.warned = true;
    }
  } catch (e) {}
}

function applyAll() {
  if (!config.enabled) {
    revertAll();
    return;
  }
  if (!shouldApply()) {
    revertAll();
    return;
  }
  versionGuard();
  applyTargets();
  phase2();
  observeAll(); // catch shadow roots created by this pass
}

(async function init() {
  await loadConfig();
  const mql = window.matchMedia(`(max-height: ${config.threshold}px)`);
  const onChange = () => {
    if (shouldApply()) applyAll();
    else revertAll();
  };
  if (mql.addEventListener) mql.addEventListener("change", onChange);
  else mql.addListener(onChange);
  const observer = new MutationObserver(() => scheduleApply());
  if (document.body) observer.observe(document.body, { childList: true, subtree: true });
  observeAll();
  applyAll();
})();
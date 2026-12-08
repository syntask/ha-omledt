/* Omledt frontend module */
const DEFAULTS = { enabled: true, threshold: 500, dev: false };

let config = { ...DEFAULTS, version: "0.1.1" };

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
  { host: "ha-state-control-light-brightness", sel: "ha-control-slider", mode: "flip", mirror: false },
  { host: "ha-state-control-fan-speed", sel: "ha-control-slider", mode: "flip", mirror: false },
  { host: "ha-state-control-fan-speed", sel: "ha-control-select", mode: "flip" },
  { host: "ha-state-control-valve-position", sel: "ha-control-slider", mode: "flip", mirror: false },
  { host: "ha-state-control-valve-buttons", sel: "ha-control-button-group", mode: "flip" },
  { host: "ha-state-control-alarm_control_panel-modes", sel: "ha-control-select", mode: "flip" },
  { host: "light-color-temp-picker", sel: "ha-control-slider", mode: "flip", inverted: true },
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
let applying = false;
let followUps = 0;
const observedRoots = new WeakSet();
const observers = [];

// HA renders the more-info dialog progressively: the host element is inserted
// first, then its shadow root is attached, then its children render. A single
// MutationObserver pass therefore runs before the targets exist. Re-run a few
// times with a short delay to catch the later passes.
const FOLLOW_UP_DELAYS = [150, 400, 900];

function scheduleApply() {
  if (scheduled || applying) return;
  scheduled = true;
  const run = () => {
    scheduled = false;
    applying = true;
    try {
      applyAll();
    } catch (e) {
      console.warn("Omledt: apply failed", e);
    } finally {
      applying = false;
    }
    if (followUps < FOLLOW_UP_DELAYS.length) {
      const delay = FOLLOW_UP_DELAYS[followUps++];
      scheduled = true;
      setTimeout(run, delay);
    } else {
      followUps = 0;
    }
  };
  // Microtask, not rAF: MutationObserver callbacks fire as microtasks and
  // paints only happen after the microtask queue drains, so applying here
  // commits before the first paint of a newly inserted control.
  if (typeof queueMicrotask === "function") queueMicrotask(run);
  else setTimeout(run, 0);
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

// Inject the target CSS for a single host element as soon as its shadow root
// exists, so horizontal rules are in place before HA renders the children.
// Visuals are then horizontal from first paint even if attribute removal
// (aria-orientation, slider semantics) hasn't run yet.
function injectCssForHost(host) {
  try {
    const root = host.shadowRoot;
    if (!root) return;
    const tag = (host.tagName || "").toLowerCase();
    for (const t of TARGETS) {
      if (t.host !== tag) continue;
      const cssText =
        (t.mode === "flip" ? flipCssFor(t.sel, t.mirror !== false) : fitCssFor(t.sel)) +
        extraCssFor(t.host, t.sel);
      if (cssText) {
        injectStyle(root, `target-${t.host}-${t.sel.replace(/[^a-z]/g, "")}`, cssText);
      }
    }
  } catch (e) {
    console.warn("Omledt: early inject failed", e);
  }
}

// Hook shadow-root creation so target hosts get their horizontal CSS before
// their children are rendered. This is the main fix for the first-paint flash.
(function hookAttachShadow() {
  try {
    const orig = Element.prototype.attachShadow;
    if (typeof orig !== "function") return;
    Element.prototype.attachShadow = function (init) {
      const root = orig.call(this, init);
      try {
        const tag = (this.tagName || "").toLowerCase();
        if (TARGETS.some((t) => t.host === tag) && shouldApply()) {
          injectCssForHost(this);
        }
      } catch (e) {}
      scheduleApply();
      return root;
    };
  } catch (e) {
    console.warn("Omledt: attachShadow hook failed", e);
  }
})();

function flipCssFor(sel, mirror = true) {
  // `.controls` is a column flex container with `align-items: center`, so a
  // content-sized host plus `width: 100%` on the inner control is circular and
  // collapses to 0. Give the host a definite width instead. The host's own
  // `min-height: 200px` would also win over `height`, so clear the min sizes.
  // The tighter bottom margin reclaims the last few px of overflow at 960x480;
  // HA's own `.controls > *` rule sets 24px (space-6).
  const host =
    ":host { width: 100% !important; flex: 0 0 auto !important; min-width: 0 !important; " +
    "margin-bottom: var(--ha-space-4, 16px) !important; transition: none !important; " +
    "animation: none !important; } ";
  if (sel === "ha-control-slider") {
    return (
      host +
      "ha-control-slider { height: 100px !important; " +
      "min-height: 0 !important; max-height: none !important; width: 100% !important; " +
      "transition: none !important; animation: none !important; }"
    );
  }
  if (sel === "ha-control-select") {
    return (
      host +
      "ha-control-select { height: 100px !important; " +
      "min-height: 0 !important; max-height: none !important; width: 100% !important; " +
      "transition: none !important; animation: none !important; }"
    );
  }
  if (sel === "ha-control-button-group") {
    return (
      host +
      "ha-control-button-group { height: var(--control-button-group-thickness, 100px) !important; " +
      "min-height: 0 !important; max-height: none !important; width: 100% !important; " +
      "transition: none !important; animation: none !important; }"
    );
  }
  if (sel === "ha-control-switch") {
    return (
      host +
      "ha-control-switch { height: 100px !important; " +
      "min-height: 0 !important; max-height: none !important; width: 100% !important; " +
      "transition: none !important; animation: none !important; }"
    );
  }
  if (sel === ".buttons") {
    const dir = mirror ? "row-reverse" : "row";
    return (
      host +
      ".buttons { flex-direction: " + dir + " !important; height: 100px !important; " +
      "min-height: 0 !important; max-height: none !important; width: 100% !important; " +
      "transition: none !important; animation: none !important; } " +
      ".buttons ha-control-button { flex: 1 1 0 !important; height: 100% !important; " +
      "transition: none !important; animation: none !important; }"
    );
  }
  return "";
}

function extraCssFor(host, sel) {
  // The colour-temp gradient is hardcoded `to bottom`; when the slider is
  // flipped horizontal we also drop its `inverted` attribute, so the gradient
  // runs left→right (warm→cool) to match the non-inverted handle. This style
  // is injected into the picker's own shadow root, so target the slider.
  if (host === "light-color-temp-picker" && sel === "ha-control-slider") {
    return (
      "ha-control-slider { --control-slider-background: " +
      "linear-gradient(to right, var(--gradient)) !important; }"    );
  }
  return "";
}

function fitCssFor(sel) {
  if (sel === ".control") {
    return ".control { width: clamp(160px, 40vh, 216px) !important; transition: none !important; animation: none !important; }";
  }
  if (sel === "ha-hs-color-picker") {
    return "ha-hs-color-picker { height: clamp(160px, 40vh, 216px) !important; transition: none !important; animation: none !important; }";
  }
  if (sel === ".status") {
    return ".status { height: clamp(160px, 40vh, 216px) !important; transition: none !important; animation: none !important; }";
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
        const mirror = t.mirror !== false;
        els.forEach((el) => {
          if (t.mode === "flip" && el.hasAttribute("vertical")) {
            el.setAttribute("data-omledt-vertical", "");
            el.removeAttribute("vertical");
          }
          if (t.mode === "flip" && mirror && el.hasAttribute("inverted")) {
            el.setAttribute("data-omledt-inverted", "");
            el.removeAttribute("inverted");
          }
          if (t.mode === "flip" && mirror && el.hasAttribute("reversed")) {
            el.setAttribute("data-omledt-reversed", "");
            el.removeAttribute("reversed");
          }
          if (t.mode === "flip" && mirror && t.sel === "ha-control-select" && !el.hasAttribute("data-omledt-select-reversed")) {
            try {
              el.options = (el.options || []).slice().reverse();
              el.setAttribute("data-omledt-select-reversed", "");
            } catch (e) {}
          }
          if (t.mode === "flip" && mirror && t.sel === "ha-control-button-group" && !el.hasAttribute("data-omledt-children-reversed")) {
            try {
              const kids = Array.from(el.children);
              kids.reverse().forEach((k) => el.appendChild(k));
              el.setAttribute("data-omledt-children-reversed", "");
            } catch (e) {}
          }
        });
        const cssText =
          (t.mode === "flip" ? flipCssFor(t.sel, mirror) : fitCssFor(t.sel)) +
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

function revertAll() {
  try {
    unwrapLayoutWrappers();
    // restore vertical attributes
    allRoots().forEach((root) => {
      try {
        root.querySelectorAll("[data-omledt-vertical]").forEach((el) => {
          el.setAttribute("vertical", "");
          el.removeAttribute("data-omledt-vertical");
        });
      } catch (e) {}
    });
    allRoots().forEach((root) => {
      try {
        root.querySelectorAll("[data-omledt-inverted]").forEach((el) => {
          el.setAttribute("inverted", "");
          el.removeAttribute("data-omledt-inverted");
        });
      } catch (e) {}
    });
    allRoots().forEach((root) => {
      try {
        root.querySelectorAll("[data-omledt-reversed]").forEach((el) => {
          el.setAttribute("reversed", "");
          el.removeAttribute("data-omledt-reversed");
        });
      } catch (e) {}
    });
    allRoots().forEach((root) => {
      try {
        root.querySelectorAll("[data-omledt-select-reversed]").forEach((el) => {
          try { el.options = (el.options || []).slice().reverse(); } catch (e) {}
          el.removeAttribute("data-omledt-select-reversed");
        });
      } catch (e) {}
    });
    allRoots().forEach((root) => {
      try {
        root.querySelectorAll("[data-omledt-children-reversed]").forEach((el) => {
          try {
            const kids = Array.from(el.children);
            kids.reverse().forEach((k) => el.appendChild(k));
          } catch (e) {}
          el.removeAttribute("data-omledt-children-reversed");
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

// Layout tweaks for very short landscape viewports (e.g. Echo Show 5 at 787x393).
// These are injected as CSS into the relevant shadow roots. They are reverted
// automatically because revertAll() removes every style[data-omledt].
const MORE_INFO_LAYOUT_ALLOW = new Set([
  "more-info-light", "more-info-fan", "more-info-switch", "more-info-valve",
  "more-info-alarm", "more-info-cover", "more-info-climate", "more-info-humidifier",
  "more-info-lock", "more-info-remote", "more-info-counter", "more-info-input",
  "more-info-humidifier",
]);
function inMoreInfo(el) {
  let cur = el;
  let nearest = null;
  let hasGroup = false;
  while (cur) {
    if (cur.tagName) {
      const tag = cur.tagName.toLowerCase();
      if (tag.startsWith("more-info-")) {
        if (tag === "more-info-group") hasGroup = true;
        if (!nearest) nearest = tag;
      }
    }
    if (cur.parentNode && cur.parentNode.host) cur = cur.parentNode.host;
    else cur = cur.parentElement;
  }
  if (hasGroup) return false;
  if (!nearest) return false;
  return MORE_INFO_LAYOUT_ALLOW.has(nearest);
}

function applyLayoutCss() {
  try {
    // ha-more-info-info: tighten vertical padding of the scrollable content.
    findAll("ha-more-info-info").forEach((host) => {
      if (!host.shadowRoot) return;
      injectStyle(host.shadowRoot, "target-layout-content", "div.content { padding-top: 8px !important; padding-bottom: 8px !important; }");
    });
    // ha-more-info-state-header: smaller state text, smaller last-changed, tighter time-row.
    findAll("ha-more-info-state-header").forEach((host) => {
      if (!host.shadowRoot) return;
      injectStyle(
        host.shadowRoot,
        "target-layout-state",
        "p.state { font-size: 24px !important; } " +
        "p.last-changed { font-size: var(--ha-font-size-m) !important; } " +
        "div.time-row { margin-bottom: var(--ha-space-3) !important; }"
      );
    });
    // ha-control-slider: shorter height and tighter corner radius.
    findAll("ha-control-slider").forEach((host) => {
      if (!inMoreInfo(host)) return;
      if (!host.shadowRoot) return;
      injectStyle(host.shadowRoot, "target-layout-slider", ".container { --control-slider-border-radius: var(--ha-border-radius-3xl) !important; }");
    });
    // ha-control-select: tighter corner radius.
    findAll("ha-control-select").forEach((host) => {
      if (!inMoreInfo(host)) return;
      if (!host.shadowRoot) return;
      injectStyle(host.shadowRoot, "target-layout-select", ":host, .container { --control-select-border-radius: var(--ha-border-radius-3xl) !important; --control-select-button-border-radius: var(--ha-border-radius-3xl) !important; --control-select-menu-border-radius: var(--ha-border-radius-3xl) !important; }");
    });
    // ha-control-switch: tighter corner radius.
    findAll("ha-control-switch").forEach((host) => {
      if (!inMoreInfo(host)) return;
      if (!host.shadowRoot) return;
      injectStyle(host.shadowRoot, "target-layout-switch", ":host, .container { --control-switch-border-radius: var(--ha-border-radius-3xl) !important; }");
    });
    // ha-control-button-group: tighter corner radius on inner buttons.
    findAll("ha-control-button-group").forEach((host) => {
      if (!inMoreInfo(host)) return;
      if (!host.shadowRoot) return;
      injectStyle(host.shadowRoot, "target-layout-buttongroup", "ha-control-button { --control-button-border-radius: var(--ha-border-radius-3xl) !important; }");
    });
    // more-info-light: drop the icon-button-group bottom margin.
    findAll("more-info-light").forEach((host) => {
      if (!host.shadowRoot) return;
      injectStyle(host.shadowRoot, "target-layout-ibg", "ha-icon-button-group { margin-bottom: 0 !important; }");
    });
    // ha-more-info-favorites: auto min-width for the sortable container.
    findAll("ha-more-info-favorites").forEach((host) => {
      if (!host.shadowRoot) return;
      injectStyle(host.shadowRoot, "target-layout-fav", "ha-sortable .container { max-width: none !important; }");
    });
    // Generic: tighten .controls bottom margin in every more-info dialog that has one.
    allRoots().forEach((root) => {
      try {
        root.querySelectorAll("*").forEach((host) => {
          if (!host.shadowRoot) return;
          const tag = (host.tagName || "").toLowerCase();
          if (!tag.startsWith("more-info-")) return;
          if (!MORE_INFO_LAYOUT_ALLOW.has(tag)) return;
          if (!host.shadowRoot.querySelector(".controls")) return;
          injectStyle(host.shadowRoot, "target-layout-controls", ".controls { margin-bottom: var(--ha-space-2) !important; }");
        });
      } catch (e) {}
    });
    // Wrap ha-icon-button-group + ha-more-info-light-favorite-colors (when siblings)
    // in a horizontal flex container.
    findAll("more-info-light").forEach((host) => {
      const root = host.shadowRoot;
      if (!root) return;
      const ibg = root.querySelector("ha-icon-button-group");
      const fav = root.querySelector("ha-more-info-light-favorite-colors");
      const sep = document.createElement("div");
      sep.style.width = "1px";
      sep.style.height = "100%";
      sep.style.backgroundColor = "rgba(var(--rgb-primary-text-color), .15)";
      if (!ibg || !fav) return;
      if (ibg.parentElement === fav.parentElement && ibg.parentElement && ibg.parentElement.classList && ibg.parentElement.classList.contains("omledt-wrap")) return;
      if (ibg.parentElement !== fav.parentElement) return;
      const parent = ibg.parentElement;
      // only wrap if they are adjacent siblings
      const siblings = Array.from(parent.children);
      const i1 = siblings.indexOf(ibg), i2 = siblings.indexOf(fav);
      if (Math.abs(i1 - i2) !== 1) return;
      const wrap = document.createElement("div");
      wrap.className = "omledt-wrap";
      wrap.style.display = "flex";
      wrap.style.flexDirection = "row";
      wrap.style.justifyContent = "center";
      wrap.style.alignItems = "center";
      wrap.style.gap = "8px";
      const first = i1 < i2 ? ibg : fav;
      parent.insertBefore(wrap, first);
      wrap.appendChild(ibg);
      wrap.appendChild(sep);
      wrap.appendChild(fav);
    });
  } catch (e) {
    console.warn("Omledt: layout css pass failed", e);
  }
}

function unwrapLayoutWrappers() {
  try {
    allRoots().forEach((root) => {
      try {
        root.querySelectorAll(".omledt-wrap").forEach((w) => {
          const parent = w.parentElement;
          if (!parent) return;
          while (w.firstChild) parent.insertBefore(w.firstChild, w);
          w.remove();
        });
      } catch (e) {}
    });
  } catch (e) {}
}

function applyAll() {
  const wasApplying = applying;
  applying = true;
  try {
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
    applyLayoutCss();
    observeAll(); // catch shadow roots created by this pass
  } finally {
    applying = wasApplying;
  }
}

const DEV_POLL_MS = 1000;

async function fetchEtag(url) {
  try {
    const res = await fetch(url, { method: "HEAD", cache: "no-store" });
    return res.headers.get("etag") || res.headers.get("last-modified");
  } catch (e) {
    return null;
  }
}

async function startDevHotReload() {
  if (!config.dev) return;
  const urls = ["/omledt/omledt.js", "/omledt/config.json"];
  const last = {};
  for (const u of urls) last[u] = await fetchEtag(u);
  setInterval(async () => {
    for (const u of urls) {
      const etag = await fetchEtag(u);
      if (last[u] && etag && etag !== last[u]) {
        location.reload();
        return;
      }
      if (etag) last[u] = etag;
    }
  }, DEV_POLL_MS);
}

(async function init() {
  await loadConfig();
  void startDevHotReload();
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
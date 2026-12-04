"""The Omledt integration."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from homeassistant.components.frontend import add_extra_js_url, remove_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import DEFAULTS, DOMAIN, URL_BASE, VERSION

FRONTEND_DIR = Path(__file__).parent / "frontend"
CONFIG_JSON = FRONTEND_DIR / "config.json"


def _dev_mode() -> bool:
    return os.environ.get("OMLEDT_DEV", "").strip().lower() in ("1", "true", "yes", "on")


def _options(entry: ConfigEntry) -> dict[str, Any]:
    opts = {**DEFAULTS}
    opts.update(entry.data or {})
    opts.update(entry.options or {})
    return opts


def _write_config_sync(entry: ConfigEntry) -> None:
    cfg = _options(entry)
    payload = {
        "enabled": bool(cfg["enabled"]),
        "threshold": int(cfg["threshold"]),
        "version": VERSION,
        "dev": _dev_mode(),
    }
    CONFIG_JSON.write_text(json.dumps(payload, indent=2) + "\n")


async def _async_update_listener(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.async_add_executor_job(_write_config_sync, entry)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up Omledt from a config entry."""
    hass.data.setdefault(DOMAIN, {})
    if not hass.data[DOMAIN].get("static_registered"):
        await hass.http.async_register_static_paths(
            [StaticPathConfig(URL_BASE, str(FRONTEND_DIR), False)]
        )
        hass.data[DOMAIN]["static_registered"] = True

    await hass.async_add_executor_job(_write_config_sync, entry)

    url = f"{URL_BASE}/omledt.js?v={VERSION}"
    add_extra_js_url(hass, url)
    entry.async_on_unload(lambda: remove_extra_js_url(hass, url))
    entry.async_on_unload(entry.add_update_listener(_async_update_listener))

    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload an Omledt config entry."""
    from homeassistant.components.frontend import remove_extra_js_url

    remove_extra_js_url(hass, f"{URL_BASE}/omledt.js?v={VERSION}")
    return True

"""Config flow for Omledt."""

from __future__ import annotations

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.core import callback

from .const import DEFAULTS, DOMAIN


class OmledtConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a config flow for Omledt."""

    VERSION = 1

    async def async_step_user(self, user_input=None):
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        if user_input is not None:
            return self.async_create_entry(title="Omledt", data={})
        return self.async_show_form(step_id="user")

    @staticmethod
    @callback
    def async_get_options_flow(config_entry):
        return OmledtOptionsFlow()


class OmledtOptionsFlow(config_entries.OptionsFlow):
    """Handle options for Omledt."""

    async def async_step_init(self, user_input=None):
        if user_input is not None:
            return self.async_create_entry(title="", data=user_input)

        config_entry = self.config_entry
        options = {**DEFAULTS}
        options.update(config_entry.options or {})
        options.update(config_entry.data or {})

        schema = vol.Schema(
            {
                vol.Optional("enabled", default=options.get("enabled", True)): bool,
                vol.Optional("threshold", default=options.get("threshold", 500)): int,
                vol.Optional("layout", default=options.get("layout", True)): bool,
                vol.Optional("hide_time_row", default=options.get("hide_time_row", True)): bool,
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)

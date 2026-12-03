"""Config flow tests."""

import pytest
from homeassistant import data_entry_flow
from homeassistant.core import HomeAssistant

from custom_components.omledt.const import DOMAIN


@pytest.mark.asyncio
async def test_config_flow_creates_entry(hass: HomeAssistant):
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert result["type"] == data_entry_flow.FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] == data_entry_flow.FlowResultType.CREATE_ENTRY
    assert result["title"] == "Omledt"


@pytest.mark.asyncio
async def test_single_instance(hass: HomeAssistant):
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    await hass.config_entries.flow.async_configure(result["flow_id"], {})
    result2 = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert result2["type"] == data_entry_flow.FlowResultType.ABORT
    assert result2["reason"] == "single_instance_allowed"


@pytest.mark.asyncio
async def test_options_flow_persists(hass: HomeAssistant):
    from pytest_homeassistant_custom_component.common import MockConfigEntry

    from custom_components.omledt import async_setup_entry

    entry = MockConfigEntry(domain="omledt", data={}, options={})
    entry.add_to_hass(hass)
    await async_setup_entry(hass, entry)

    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert result["type"] == data_entry_flow.FlowResultType.FORM
    result = await hass.config_entries.options.async_configure(
        result["flow_id"],
        {"enabled": False, "threshold": 400},
    )
    assert result["type"] == data_entry_flow.FlowResultType.CREATE_ENTRY
    assert entry.options["enabled"] is False
    assert entry.options["threshold"] == 400
    assert set(entry.options) == {"enabled", "threshold"}

"""Shared test fixtures."""

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    yield


@pytest.fixture(autouse=True)
async def setup_http(hass: HomeAssistant):
    assert await async_setup_component(hass, "http", {"http": {}})
    assert await async_setup_component(hass, "frontend", {"frontend": {}})
    await hass.async_block_till_done()

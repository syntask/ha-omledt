"""Shared test fixtures."""

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.omledt.const import DOMAIN


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    yield


@pytest.fixture(autouse=True)
async def setup_http(hass: HomeAssistant):
    assert await async_setup_component(hass, "http", {"http": {}})
    hass.data.setdefault("frontend_extra_module_url", set())
    hass.data.setdefault("frontend_extra_js_url_es5", set())
    await hass.async_block_till_done()


@pytest.fixture
def mock_config_entry():
    return MockConfigEntry(domain=DOMAIN, data={}, options={})

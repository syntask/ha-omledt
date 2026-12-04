<center>
<img src="docs/assets/logo.png" alt="Omledt Icon" width="128">
<h1>Omledt</h1>
<br>
<a href="https://my.home-assistant.io/redirect/marketplace_repository/?owner=syntask&repository=ha-omledt&category=integration"><img src="https://my.home-assistant.io/badges/marketplace_repository.svg" alt="Open your Home Assistant instance and open a repository in the Marketplace."></a>
<br><br>
</center>

Omledt (**O**ptimized **M**obile **L**andscape **E**ntity **D**etail **T**weak - pronounced like "omelette") is a Marketplace Integration for Home Assistant that aims to make the entity detail dialog more usable on short displays by flipping switch and slider controls horizontal. 

This is useful for anyone who runs the Home Assistant Companion App or other 3rd party apps like Kiosk Satellite on devices with small landscape orientation displays, like the Echo Show 5. 

<center>
<i>Before:</i>
<img src="docs/assets/screenshots/light-brightness-slider-before.png" width="940">
<br><br><br>
<i>After:</i>
<img src="docs/assets/screenshots/light-brightness-slider-after.png" width="940">
</center>


## Install

[![Open your Home Assistant instance and open a repository in the Marketplace.](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=syntask&repository=ha-omledt&category=integration)

1. Open **Settings → Marketplace** in Home Assistant.
2. Select **Add from link** and enter `syntask/ha-omledt` (or the full repository URL).
3. Select **Install**, then finish the setup flow under **Settings → Devices & services**.
4. The integration is configured automatically; no restart required.

## Options

| Option | Default | Description |
|---|---|---|
| enabled | true | Master switch |
| threshold | 500 | Apply when viewport height ≤ this (px) |

## How it works

See [docs/how-it-works.md](docs/how-it-works.md) for more details.

## License

MIT
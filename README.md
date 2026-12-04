<center>
<img src="docs/assets/logo.png" alt="Omledt Icon" width="128">
<h1>Omledt</h1>
</center>

Omledt (**O**ptimized **M**obile **L**andscape **E**ntity **D**etail **T**weak - pronounced like "omelette") is a Marketplace Integration for Home Assistant that aims to make the entity detail dialog more usable on short displays by flipping switch and slider controls horizontal. 

This is useful for anyone who runs the Home Assistant Companion App or other 3rd party apps like Kiosk Satellite on devices with small landscape orientation displays, like the Echo Show 5. 

## Install

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=syntask&repository=ha-omledt&category=integration)

1. Add this repository as a custom repository in HACS (category: Integration).
2. Download "Omledt".
3. The integration is configured automatically; no restart required.

## Options

| Option | Default | Description |
|---|---|---|
| enabled | true | Master switch |
| threshold | 500 | Apply when viewport height ≤ this (px) |

## How it works

See [docs/how-it-works.md](docs/how-it-works.md) for more details.

## License

MIT
# Omledt

**O**ptimized **M**obile **L**andscape **E**ntity **D**etail **T**weak

A Home Assistant integration that ships a frontend module to make entity more-info
dialogs usable on short landscape screens (e.g. Echo Show 5, 960×480).

## Install

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=isaac&repository=ha-omledt&category=integration)

1. Add this repository as a custom repository in HACS (category: Integration).
2. Download "Omledt".
3. The integration is configured automatically; no restart required.

## Options

| Option | Default | Description |
|---|---|---|
| enabled | true | Master switch |
| threshold | 500 | Apply when viewport height ≤ this (px) |
| layout | true | Phase 2 light dialog layout |
| hide_time_row | true | Hide "time ago" row |

## How it works

See [docs/how-it-works.md](docs/how-it-works.md).

## License

MIT
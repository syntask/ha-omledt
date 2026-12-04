# Contributing

PRs welcome!

## Dev setup
1. `cd dev && docker compose up -d`
2. `python scripts/setup_dev.py`
3. `python scripts/verify_seed.py`

## Code style
ruff check + ruff format.

## Adding a target
Edit `TARGETS` in `custom_components/omledt/frontend/omledt.js`.
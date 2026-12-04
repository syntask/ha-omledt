# Contributing

PRs welcome!

## Dev setup
1. `cd dev && docker compose up -d`
2. `python scripts/setup_dev.py`
3. `python scripts/verify_seed.py`

## Hot reload
The dev container enables `OMLEDT_DEV=1`. With dev mode on, `omledt.js`
polls the served module and `config.json` every second and reloads the page
when either changes — edit and save, no version bump or restart needed. See
`dev/README.md`.

## Code style
ruff check + ruff format.

## Commits
Use [Conventional Commits](https://www.conventionalcommits.org/) for all commit messages (e.g. `feat:`, `fix:`, `chore:`, `docs:`).

## Adding a target
Edit `TARGETS` in `custom_components/omledt/frontend/omledt.js`.
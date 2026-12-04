# Development environment

Docker-based Home Assistant 2026.12.0 instance with the integration live-mounted.

```bash
cd dev
docker compose up -d
cd ..
python scripts/setup_dev.py
```

## Hot reload

The dev container sets `OMLEDT_DEV=1`, so the served `config.json` has `"dev": true`.
In dev mode `omledt.js` polls `/omledt/omledt.js` and `/omledt/config.json`
every second and calls `location.reload()` when either ETag changes. Edit
`custom_components/omledt/frontend/omledt.js` (or change an option) and save —
the browser reloads itself within ~1s. No version bump or container restart
needed.

For a one-off check without dev mode, use DevTools "Disable cache" + F5; the
static path already revalidates on ETag change.

See CONTRIBUTING.md.
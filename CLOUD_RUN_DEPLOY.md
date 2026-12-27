# ERA5-EX Cloud Run / Antigravity Apps Deployment

This repository is preconfigured for **Antigravity Apps (Google Cloud Run Starter Tier, `--no-build`)** as a self-contained static web application backed by client-side DuckDB-Wasm.

## Build & Run Commands

```bash
# 1. Install dependencies and build static export into ./out (with root basePath "/")
npm ci
NEXT_PUBLIC_BASE_PATH="" npm run build:pages

# 2. Start zero-dependency Cloud Run static server on 0.0.0.0:${PORT:-8080}
npm run start:cloudrun
```

## Notes for Cloud Run Starter Tier (`--no-build`)

- **Entrypoint**: `Procfile` (`web: node server/cloudrun-static.mjs`) listens on `0.0.0.0:${PORT:-8080}` with zero runtime `node_modules` dependencies.
- **Health check**: `GET /healthz` returns `200 {"status":"ok","mode":"static-cloudrun"}`.
- **Upload footprint**: `.gcloudignore` keeps `./out`, `./server/cloudrun-static.mjs`, `package.json`, and `Procfile` (~90 MB total) while excluding `node_modules/` and local `outputs/`.
- **DuckDB-Wasm**: Supports `application/wasm`, `application/octet-stream`, and HTTP `Range` requests (`206 Partial Content`) for Parquet queries.

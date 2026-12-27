import { copyFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "node_modules/@duckdb/duckdb-wasm/dist");
const DEST = path.join(ROOT, "public/duckdb");

const ASSETS = [
  "duckdb-mvp.wasm",
  "duckdb-browser-mvp.worker.js",
  "duckdb-eh.wasm",
  "duckdb-browser-eh.worker.js",
];

await mkdir(DEST, { recursive: true });
const available = new Set(await readdir(SRC));

for (const filename of ASSETS) {
  if (!available.has(filename)) {
    throw new Error(`Missing DuckDB-Wasm asset in ${SRC}: ${filename}`);
  }
  await copyFile(path.join(SRC, filename), path.join(DEST, filename));
}

console.log(`Synced ${ASSETS.length} DuckDB-Wasm assets to public/duckdb/`);

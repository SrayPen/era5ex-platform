import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function run(command, args, env) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const env = {
  ...process.env,
  GITHUB_PAGES: "1",
  NEXT_PUBLIC_STATIC_EXPORT: "1",
  NEXT_PUBLIC_BASE_PATH: process.env.NEXT_PUBLIC_BASE_PATH ?? "",
};

console.log(
  `Building ERA5-EX static GitHub Pages bundle (basePath="${env.NEXT_PUBLIC_BASE_PATH || "/"}")...`,
);

run("node", ["scripts/sync-duckdb-assets.mjs"], env);
run("npx", ["next", "build"], env);

await writeFile(path.join(ROOT, "out", ".nojekyll"), "", "utf8");
console.log("Static GitHub Pages export ready in ./out (with .nojekyll).");

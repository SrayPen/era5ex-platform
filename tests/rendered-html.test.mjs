import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${path}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the Earth entry page and its real geographic grid", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>ERA5-EX \| Every extreme\. One Earth\.<\/title>/i);
  assert.match(html, /Every extreme/);
  assert.match(html, /One Earth/);
  assert.match(html, /Open the full workspace/);
  assert.match(html, /aria-label="Monthly climate index"/);
  assert.match(html, /aria-label="Map month"/);
  assert.match(html, /aria-label="Play months"/);
  assert.match(html, /aria-label="Month playback speed"/);
  assert.match(html, /LOOP 1950—2025/);
  assert.match(html, /value="2025-12"/);
  assert.match(html, /10\.1038\/s41597-026-08312-x/);
  assert.match(html, /mailto:pengshilei@isa.ac.cn/);
  assert.match(html, /href="\/workspace\?tile=h14v02"/);
  assert.equal((html.match(/aria-label="Select grid h\d\dv\d\d"/g) ?? []).length, 162);
  const navigation = html.match(/<nav[^>]*aria-label="Primary navigation"[\s\S]*?<\/nav>/)?.[0] ?? "";
  assert.equal((navigation.match(/<a\b/g) ?? []).length, 4);
  await access(new URL("../public/globe/land-mask.png", import.meta.url));
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton|Your site is taking shape/i);
});

test("the selected globe cell survives navigation to the unified workspace", async () => {
  const response = await render("/workspace?tile=h14v03");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Your region\. Your extremes/);
  assert.match(html, /100 · 10 · 120 · 30/);
  assert.match(html.replace(/<!--.*?-->/g,""), /Monthly extremes/);
  assert.match(html, /Metadata &amp; caveats/);
  assert.match(html, /downloads and exports are disabled/i);
  assert.doesNotMatch(html, /Copy recipe/);
});

test("an unknown grid falls back to the global workspace", async () => {
  const response = await render("/workspace?tile=not-a-grid");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /-180 · -90 · 180 · 90/);
  assert.doesNotMatch(html, /bbox=\[west/);
});

test("renders methods and documentation routes", async () => {
  const [methodsResponse, docsResponse] = await Promise.all([
    render("/methods"),
    render("/docs"),
  ]);
  assert.equal(methodsResponse.status, 200);
  assert.equal(docsResponse.status, 200);

  const [methods, docs] = await Promise.all([
    methodsResponse.text(),
    docsResponse.text(),
  ]);
  assert.match(methods, /Time scale is part of the definition/);
  assert.match(methods, /Definition classes/);
  assert.match(docs, /A read-only data workspace/);
  assert.match(docs, /Read the charts/);
  // the notebooks must be reachable from the docs page, not just present on disk
  assert.match(docs, /Worked notebooks/);
  assert.match(docs, /href="\/notebooks\/era5ex_quickstart\.html"/);
  assert.match(docs, /href="\/notebooks\/era5ex_compound_events\.html"/);
  assert.doesNotMatch(docs, /href="\/notebooks\/[^"\s]+\.ipynb"/);
});

test("renders the DuckDB-Wasm SQL Lab route and ships local Parquet manifest", async () => {
  const response = await render("/query");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Query ERA5-EX directly in your browser/);
  assert.match(html, /From climate question to live SQL analysis/);
  assert.match(html, /aria-label="Switch analysis question"/);
  assert.match(html, /Warming of TXx/);
  assert.match(html, /Parquet Views/);
  assert.match(html, /Climate Presets/);
  assert.match(html, /SELECT \/ WITH \/ DESCRIBE \/ SUMMARIZE only/);
  await access(new URL("../public/duckdb/duckdb-mvp.wasm", import.meta.url));
  await access(new URL("../public/duckdb/data/monthly.parquet", import.meta.url));
  await access(new URL("../public/duckdb/data/annual.parquet", import.meta.url));
});

test("ships a coherent public catalog", async () => {
  const [indicesRaw, collectionsRaw, filesRaw, availabilityRaw] =
    await Promise.all([
      readFile(new URL("../public/catalog/indices.json", import.meta.url), "utf8"),
      readFile(new URL("../public/catalog/collections.json", import.meta.url), "utf8"),
      readFile(new URL("../public/catalog/files.json", import.meta.url), "utf8"),
      readFile(new URL("../public/catalog/availability.json", import.meta.url), "utf8"),
    ]);

  const indices = JSON.parse(indicesRaw);
  const collections = JSON.parse(collectionsRaw);
  const files = JSON.parse(filesRaw);
  const availability = JSON.parse(availabilityRaw);

  assert.equal(indices.indices.length, 66);
  assert.equal(files.files.length, 100);
  assert.equal(files.files.filter((asset) => asset.frequency === "annual").length, 34);
  assert.equal(files.files.filter((asset) => asset.frequency === "monthly").length, 66);
  assert.equal(collections.grid.tiles.length, 162);
  assert.equal(collections.grid.tiles[0].id, "h00v00");
  assert.equal(collections.grid.tiles.at(-1).id, "h17v08");
  assert.equal(availability.rows.length, 66);
  assert.equal(indices.license.spdx_id, "CC-BY-4.0");
  assert.ok(files.files.every((asset) => !/[A-Z]:\\|^\//i.test(asset.storage_key)));
});

test("starter preview is fully removed and social metadata asset exists", async () => {
  const [page, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(page, /SkeletonPreview|codex-preview/);
  assert.doesNotMatch(layout, /Starter Project|favicon\.svg/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  await access(new URL("../public/og.png", import.meta.url));
});

test("renders the index catalogue and a per-index detail page", async () => {
  const [listResponse, detailResponse] = await Promise.all([
    render("/indices"),
    render("/indices/TX90p"),
  ]);
  assert.equal(listResponse.status, 200);
  assert.equal(detailResponse.status, 200);

  const [list, detail] = await Promise.all([
    listResponse.text(),
    detailResponse.text(),
  ]);

  // the listing groups by aggregation rule, which is the point of the page
  assert.match(list, /Every layer, and how it aggregates/);
  assert.match(list, /recombines_to_annual_by/);
  assert.match(list, /Day-weighted mean/);
  assert.match(list, /Compound events/);
  assert.match(list, /href="\/indices\/TX90p"/);

  // a detail page must state the rule and how to fetch that specific layer
  assert.match(detail, /Warm days/);
  assert.match(detail, /daymean/);
  assert.match(detail, /days_in_month/);
  assert.match(detail, /index=(?:&quot;|")TX90p/);
  assert.match(detail, /1961-1990/);
});

test("a non-aggregable index warns instead of implying it can be summed", async () => {
  const response = await render("/indices/CDD");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Not aggregable/);
  assert.match(html, /truncat/i);
  // the measured global cost, so the warning is quantified rather than vague
  assert.match(html, /47\.5/);
});

test("the download page documents addressing, range support and the timedelta trap", async () => {
  const response = await render("/download");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /storage_key/);
  assert.match(html, /ERA5EX_DATA_BASE_URL/);
  assert.match(html, /data_base_url/);
  assert.match(html, /local_root/);
  // resume depends on range requests; serving without them fails only on big files
  assert.match(html, /Accept-Ranges/);
  assert.match(html, /Content-Range/);
  assert.match(html, /application\/x-netcdf/);
  assert.match(html, /decode_timedelta=false/i);
  assert.match(html, /sha256/i);
});

test("the notebooks referenced by the docs page are actually published", async () => {
  // A link the build cannot resolve is worse than no link: it looks available.
  for (const name of ["era5ex_quickstart", "era5ex_compound_events"]) {
    for (const ext of ["html", "ipynb"]) {
      await access(new URL(`../public/notebooks/${name}.${ext}`, import.meta.url));
    }
    const notebook = JSON.parse(
      await readFile(new URL(`../public/notebooks/${name}.ipynb`, import.meta.url), "utf8"),
    );
    const errors = notebook.cells.flatMap((cell) =>
      (cell.outputs ?? []).filter((out) => out.output_type === "error"),
    );
    assert.equal(errors.length, 0, `${name}.ipynb ships with an error output`);
    const executed = notebook.cells.filter(
      (cell) => cell.cell_type === "code" && (cell.outputs ?? []).length > 0,
    );
    assert.ok(executed.length > 0, `${name}.ipynb ships without any executed output`);
  }
});

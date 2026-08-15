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

test("server-renders the finished ERA5—EX explorer", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>ERA5—EX \| Extreme climate, indexed<\/title>/i);
  assert.match(html, /Extreme climate,/);
  assert.match(html, /Build a selection/);
  assert.match(html, /Monthly layers/);
  assert.match(html, /100 validated NetCDF assets/);
  assert.match(html, /Definitions travel with the data/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton|Your site is taking shape/i);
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
  assert.match(docs, /A small client around a transparent manifest/);
  assert.match(docs, /Connect the public data mirror/);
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

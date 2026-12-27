import { createReadStream, realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_STATIC_ROOT = path.join(ROOT, "out");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".parquet": "application/octet-stream",
};

function cacheControlFor(pathname, ext) {
  if (pathname.startsWith("/_next/static/")) {
    return "public, max-age=31536000, immutable";
  }
  if (ext === ".wasm" || ext === ".parquet" || ext === ".woff2" || ext === ".woff") {
    return "public, max-age=86400";
  }
  if (ext === ".html" || ext === ".json") {
    return "public, max-age=300";
  }
  return "public, max-age=3600";
}

async function resolveStaticFile(staticRoot, pathname) {
  const normalized = pathname.replace(/\/{2,}/g, "/");
  const candidateBase = path.resolve(staticRoot, `.${normalized}`);
  const relative = path.relative(staticRoot, candidateBase);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }

  const candidates = [];
  if (normalized.endsWith("/")) {
    candidates.push(path.join(candidateBase, "index.html"));
  } else {
    candidates.push(candidateBase);
    candidates.push(path.join(candidateBase, "index.html"));
    if (!path.extname(candidateBase)) {
      candidates.push(`${candidateBase}.html`);
    }
  }

  for (const filePath of candidates) {
    try {
      const info = await stat(filePath);
      if (info.isFile()) {
        return { filePath, size: info.size };
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function createCloudRunStaticServer({ staticRoot = DEFAULT_STATIC_ROOT } = {}) {
  const resolvedRoot = path.resolve(staticRoot);

  return createServer(async (req, res) => {
    try {
      if (!req.url || !req.url.startsWith("/") || req.url.startsWith("//")) {
        res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
        res.end("Bad Request");
        return;
      }

      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "content-type": "text/plain; charset=utf-8", allow: "GET, HEAD" });
        res.end("Method Not Allowed");
        return;
      }

      const url = new URL(req.url, "http://localhost");
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
        res.end("Bad Request");
        return;
      }

      if (pathname.includes("\\") || pathname.includes("\0")) {
        res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
        res.end("Bad Request");
        return;
      }

      if (pathname === "/healthz") {
        const body = JSON.stringify({ status: "ok", mode: "static-cloudrun" });
        res.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        });
        res.end(req.method === "HEAD" ? "" : body);
        return;
      }

      const found = await resolveStaticFile(resolvedRoot, pathname);
      if (!found) {
        const fallback = await resolveStaticFile(resolvedRoot, "/404.html");
        if (fallback) {
          res.writeHead(404, {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
          });
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          createReadStream(fallback.filePath).pipe(res);
          return;
        }
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const ext = path.extname(found.filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
      const baseHeaders = {
        "content-type": contentType,
        "cache-control": cacheControlFor(pathname, ext),
        "accept-ranges": "bytes",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
      };

      const rangeHeader = req.headers.range;
      if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader)) {
        const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/i, "").split("-");
        const start = rawStart === "" ? Math.max(0, found.size - Number(rawEnd)) : Number(rawStart);
        const end = rawStart === "" ? found.size - 1 : rawEnd === "" ? found.size - 1 : Math.min(Number(rawEnd), found.size - 1);

        if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= found.size) {
          res.writeHead(416, { "content-range": `bytes */${found.size}` });
          res.end();
          return;
        }

        res.writeHead(206, {
          ...baseHeaders,
          "content-range": `bytes ${start}-${end}/${found.size}`,
          "content-length": String(end - start + 1),
        });
        if (req.method === "HEAD") {
          res.end();
          return;
        }
        createReadStream(found.filePath, { start, end }).pipe(res);
        return;
      }

      res.writeHead(200, {
        ...baseHeaders,
        "content-length": String(found.size),
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      createReadStream(found.filePath).pipe(res);
    } catch (error) {
      console.error("Static server error:", error);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      }
      res.end("Internal Server Error");
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const staticRoot = path.resolve(process.env.ERA5EX_STATIC_ROOT ?? DEFAULT_STATIC_ROOT);
  const host = process.env.HOST ?? "0.0.0.0";
  const port = Number(process.env.PORT ?? 8080);
  const server = createCloudRunStaticServer({ staticRoot });
  server.listen(port, host, () => {
    console.log(`ERA5-EX static Cloud Run server listening on http://${host}:${port} (root: ${staticRoot})`);
  });
}

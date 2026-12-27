import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { monthlyMapService } from "./monthly-maps.mjs";

const TYPES = { ".js":"text/javascript", ".css":"text/css", ".json":"application/json", ".html":"text/html", ".png":"image/png", ".jpg":"image/jpeg", ".svg":"image/svg+xml", ".webp":"image/webp", ".ico":"image/x-icon", ".woff":"font/woff", ".woff2":"font/woff2", ".txt":"text/plain", ".wasm":"application/wasm", ".parquet":"application/octet-stream" };
const DUCKDB_ALLOWED = /^\/duckdb\/(?:duckdb-(?:mvp|eh)\.wasm|duckdb-browser-(?:mvp|eh)\.worker\.js|data\/(?:indices|tiles|annual|monthly)\.parquet|data\/manifest\.json)$/;
const BLOCKED = /\.(?:nc|nc4|h5|hdf5|bin|csv|tsv|zip|tar|gz|xz|parquet|xlsx|ipynb|py|mjs|map)(?:$|\/)/i;
const BLOCKED_PATH = /^\/(?:download|data|raw|files|previews|outputs|server|python|map-data|map-rasters)(?:\/|$)|^\/catalog\/files\.json$/i;
export function privateAddress(address = "") {
  const ip = address.replace(/^::ffff:/, "");
  return ip === "::1" || /^127\./.test(ip) || /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(?:1[6-9]|2\d|3[01])\./.test(ip);
}

export async function createAtlasServer({ staticRoot, previewRoot, mapRoot, worker }) {
  const indices = JSON.parse(await readFile(path.join(staticRoot,"catalog/indices.json"),"utf8")).indices;
  const tiles = JSON.parse(await readFile(path.join(staticRoot,"catalog/collections.json"),"utf8")).tile_schema.tiles;
  const cache = new Map();
  const maps = await monthlyMapService(mapRoot,indices);
  async function preview(index,frequency) {
    const key = `${frequency}/${index}`;
    if (cache.has(key)) return cache.get(key);
    const value = JSON.parse(await readFile(path.join(previewRoot,frequency,`${index}.json`),"utf8"));
    if (cache.size >= 6) cache.delete(cache.keys().next().value);
    cache.set(key,value); return value;
  }
  function output(response,status,body,type="application/json") {
    response.writeHead(status,{"content-type":`${type}; charset=utf-8`,"cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"same-origin","x-era5ex-access":"read-only"});
    response.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }
  async function staticAsset(url) {
    const decoded = decodeURIComponent(url.pathname);
    const relative = path.relative(staticRoot,path.resolve(staticRoot,`.${decoded}`));
    if (relative.startsWith("..") || path.isAbsolute(relative)) return null;
    const extension = path.extname(decoded).toLowerCase();
    if (!TYPES[extension]) return null;
    try {
      const filename = path.join(staticRoot,relative);
      if (!(await stat(filename)).isFile()) return null;
      return {bytes:await readFile(filename),type:TYPES[extension]};
    } catch { return null; }
  }
  return createServer(async (request,response) => {
    try {
      if (!privateAddress(request.socket.remoteAddress)) return output(response,403,{error:"LAN access only"});
      if (!request.url.startsWith("/") || request.url.startsWith("//")) return output(response,400,{error:"Invalid URL"});
      const url = new URL(request.url,"http://atlas.local");
      let pathname;
      try { pathname = decodeURIComponent(url.pathname); } catch { return output(response,400,{error:"Invalid URL"}); }
      if (pathname.includes("\\")) return output(response,400,{error:"Invalid URL"});
      pathname = pathname.replace(/\/{2,}/g,"/");
      const isAllowedDuckDbAsset = DUCKDB_ALLOWED.test(pathname);
      if ((!isAllowedDuckDbAsset && BLOCKED.test(pathname)) || BLOCKED_PATH.test(pathname) || /%[0-9a-f]{2}/i.test(pathname)) return output(response,403,{error:"Downloads and exports are disabled"});
      if (!["GET","HEAD"].includes(request.method)) return output(response,405,{error:"Read-only service"});
      if (request.headers.origin && new URL(request.headers.origin).host !== request.headers.host) return output(response,403,{error:"Same-origin access required"});
      if (pathname === "/api/health") return output(response,200,{status:"ok",access:"read-only",monthly:66,annual:34,map_layers:maps.count});
      if (pathname === "/api/map-metadata") return output(response,maps.count?200:503,maps.count?maps.metadata():{error:"Spatial previews are being prepared"});
      if (pathname === "/api/map") {
        if(request.headers.range) return output(response,403,{error:"Range downloads are disabled"});
        const result=await maps.image(url.searchParams.get("index") ?? "",url.searchParams.get("month") ?? "");
        return result.png ? output(response,200,request.method==="HEAD"?"":result.png,"image/png") : output(response,result.status,{error:result.error});
      }
      if (pathname === "/api/preview") {
        if (request.headers.range) return output(response,403,{error:"Range downloads are disabled"});
        const frequency = url.searchParams.get("frequency") ?? "monthly";
        const id = url.searchParams.get("index") ?? "TXx";
        const tile = tiles.find(item => item.id === url.searchParams.get("tile"));
        const index = indices.find(item => item.id === id);
        if (!["monthly","annual"].includes(frequency) || !tile || !index?.availability?.[frequency]?.available) return output(response,400,{error:"Choose a valid index, frequency and grid"});
        const start = url.searchParams.get("start") ?? "1950", end = url.searchParams.get("end") ?? "2025-12";
        if (![start,end].every(value => /^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(value)) || start > end) return output(response,400,{error:"Choose a valid time range"});
        let data;
        try { data = await preview(id,frequency); } catch { return output(response,503,{error:"This data preview is being prepared"}); }
        let values = data.cells[tile.id];
        // Compound days/count encode ocean as zero. Temperature provides the
        // land reference, preserving true zero-event values on land.
        if (index.family === "compound" && ["days","count"].includes(index.metric)) {
          const reference = await preview("TXx",frequency);
          values = values.map((value,i) => reference.cells[tile.id][i] === null ? null : value);
        }
        const samples = data.labels.flatMap((label,i) => label >= start && label <= end ? [{time:label,value:values[i]}] : []);
        return output(response,200,{index:id,frequency,tile:tile.id,longitude:(tile.bbox[0]+tile.bbox[2])/2,latitude:(tile.bbox[1]+tile.bbox[3])/2,units:data.units,sampling:data.sampling,samples});
      }
      if (pathname.startsWith("/api/")) return output(response,404,{error:"Not found"});
      const asset = await staticAsset(url);
      if (asset) return output(response,200,request.method === "HEAD" ? "" : asset.bytes,asset.type);
      const result = await worker.fetch(new Request(`http://${request.headers.host}${request.url}`,{method:request.method,headers:request.headers}),{ASSETS:{fetch:async assetRequest => {
        const found = await staticAsset(new URL(assetRequest.url ?? assetRequest));
        return found ? new Response(found.bytes,{headers:{"content-type":found.type}}) : new Response("Not found",{status:404});
      }}},{waitUntil(){},passThroughOnException(){}});
      response.writeHead(result.status,{...Object.fromEntries(result.headers),"x-era5ex-access":"read-only","x-content-type-options":"nosniff"});
      response.end(Buffer.from(await result.arrayBuffer()));
    } catch (error) {
      console.error("Atlas request failed:",error.name);
      output(response,500,{error:"Unable to complete this request"});
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const root = path.resolve(process.env.ERA5EX_SITE_ROOT ?? ".");
  const {default:worker} = await import(pathToFileURL(path.join(root,"dist/server/index.js")).href);
  const server = await createAtlasServer({staticRoot:path.join(root,"dist/client"),previewRoot:path.resolve(process.env.ERA5EX_PREVIEW_ROOT ?? path.join(root,"outputs/grid-previews")),mapRoot:path.resolve(process.env.ERA5EX_MAP_ROOT ?? path.join(root,"outputs/map-rasters")),worker});
  const host = process.env.ERA5EX_HOST ?? "127.0.0.1", port = Number(process.env.PORT ?? 3216);
  server.listen(port,host,() => console.log(`ERA5-EX read-only atlas: http://${host}:${port}`));
}

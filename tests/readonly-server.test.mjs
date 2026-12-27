import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { createAtlasServer, privateAddress } from "../server/read-only-server.mjs";

let server, directory, base;
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(),"era5ex-readonly-"));
  await mkdir(path.join(directory,"monthly"));
  await mkdir(path.join(directory,"maps"));
  await writeFile(path.join(directory,"maps/TXx.json"),JSON.stringify({schema_version:1,id:"TXx",title:"Maximum temperature",family:"single",theme:"temperature",units:"degC",width:2,height:2,months:2,first_month:"2001-01",last_month:"2001-02",minimum:0,maximum:100,offset:0,scale:1}));
  const raster=Buffer.alloc(16);[1,101,0,51,101,1,51,0].forEach((value,i)=>raster.writeUInt16LE(value,i*2));
  await writeFile(path.join(directory,"maps/TXx.bin"),raster);
  await writeFile(path.join(directory,"monthly/TXx.json"),JSON.stringify({units:"degC",sampling:"nearest grid-centre point, not an area mean",labels:["2001-01","2001-02"],cells:{h14v03:[21,23],h13v03:[0,1]}}));
  server = await createAtlasServer({staticRoot:fileURLToPath(new URL("../public",import.meta.url)),previewRoot:directory,mapRoot:path.join(directory,"maps"),worker:{fetch:async()=>new Response("<h1>Atlas</h1>",{headers:{"content-type":"text/html"}})}});
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {await new Promise(resolve => server.close(resolve));await rm(directory,{recursive:true,force:true});});

test("data, export and encoded download paths are rejected server-side",async () => {
  for (const url of ["/download","/data/test.nc","/data/test.parquet","/duckdb/data/other.parquet","/raw","/catalog/files.json","/notebooks/example.ipynb","/%63atalog/files.json","/%2fcatalog/files.json","/assets/test.csv?inline=1","/previews/monthly/TXx.json","/map-data/TXx.bin","/map-rasters/TXx.json","/assets/TXx.bin"]) {
    const response = await fetch(base+url);
    assert.equal(response.status,403,url);
    assert.equal(response.headers.get("content-disposition"),null);
  }
});

test("allowlisted DuckDB-Wasm engine and Parquet views are served read-only",async () => {
  const parquet = await fetch(base+"/duckdb/data/indices.parquet",{method:"HEAD"});
  assert.equal(parquet.status,200);
  assert.match(parquet.headers.get("content-type"),/^application\/octet-stream/);
  assert.equal(parquet.headers.get("x-era5ex-access"),"read-only");
  const wasm = await fetch(base+"/duckdb/duckdb-mvp.wasm",{method:"HEAD"});
  assert.equal(wasm.status,200);
  assert.match(wasm.headers.get("content-type"),/^application\/wasm/);
});

test("monthly PNG preserves north-to-south orientation, missing data and date selection",async()=> {
  const first=await fetch(base+"/api/map?index=TXx&month=2001-01");
  assert.equal(first.status,200);assert.match(first.headers.get("content-type"),/^image\/png/);
  const png=Buffer.from(await first.arrayBuffer());
  assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.equal(png.readUInt32BE(16),2);assert.equal(png.readUInt32BE(20),2);
  const compressed=[];
  for(let position=8;position<png.length;) {
    const length=png.readUInt32BE(position),type=png.subarray(position+4,position+8).toString();
    if(type==="IDAT")compressed.push(png.subarray(position+8,position+8+length));position+=12+length;
  }
  const pixels=inflateSync(Buffer.concat(compressed));
  assert.deepEqual([...pixels.subarray(1,5)],[32,74,142,255]);
  assert.deepEqual([...pixels.subarray(5,9)],[184,60,55,255]);
  assert.equal(pixels[13],0,"south-west missing pixel is transparent");
  const second=Buffer.from(await (await fetch(base+"/api/map?index=TXx&month=2001-02")).arrayBuffer());
  assert.notDeepEqual(second,png,"changing month changes the spatial field");
  assert.equal((await fetch(base+"/api/map?index=TXx&month=2001-01",{headers:{Range:"bytes=0-100"}})).status,403);
  for(const query of ["index=TXx&month=2001-13","index=TXx&month=2002-01","index=../../secret&month=2001-01"])assert.equal((await fetch(base+"/api/map?"+query)).status,400);
  const metadata=await (await fetch(base+"/api/map-metadata")).json();assert.equal(metadata.layers[0].id,"TXx");assert.equal(metadata.layers[0].offset,undefined);
});
test("the chart API returns one requested point and period, never a whole grid",async () => {
  const response = await fetch(base+"/api/preview?index=TXx&frequency=monthly&tile=h14v03&start=2001-02&end=2001-02");
  assert.equal(response.status,200);
  const data = await response.json();
  assert.deepEqual(data.samples,[{time:"2001-02",value:23}]);
  assert.equal(data.cells,undefined);assert.equal(data.longitude,110);assert.equal(data.latitude,20);
  assert.equal(response.headers.get("x-era5ex-access"),"read-only");
});
test("invalid selections, cross-origin reads, writes and range downloads fail closed",async () => {
  const query = "/api/preview?index=TXx&frequency=monthly&tile=h14v03";
  assert.equal((await fetch(base+query,{method:"POST"})).status,405);
  assert.equal((await fetch(base+query,{headers:{Range:"bytes=0-100"}})).status,403);
  assert.equal((await fetch(base+query,{headers:{Origin:"https://elsewhere.example"}})).status,403);
  for (const url of ["/api/preview?index=../../secret&frequency=monthly&tile=h14v03",query+"&start=invalid",query.replace("monthly","daily"),query.replace("h14v03","unknown")]) assert.equal((await fetch(base+url)).status,400,url);
});
test("only private and loopback addresses are admitted",() => {
  for (const ip of ["127.0.0.1","::1","::ffff:192.168.11.49","10.0.0.1","172.16.0.1"]) assert.equal(privateAddress(ip),true,ip);
  for (const ip of ["8.8.8.8","172.32.0.1","2400:dd01::1",""]) assert.equal(privateAddress(ip),false,ip);
});

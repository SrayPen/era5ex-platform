import { readFile, open } from "node:fs/promises";
import path from "node:path";
import { deflateSync } from "node:zlib";

const PALETTES = {
  temperature:["#204a8e","#65a9c8","#d2e5db","#f2d995","#e58c4a","#b83c37"],
  precipitation:["#e7e9c6","#a5cbb0","#5ca99f","#328994","#326b91","#424a7e"],
  compound:["#193d55","#398c91","#99c69a","#e5d587","#d48a55","#a85467"],
};
const crcTable = Uint32Array.from({length:256},(_,i) => {
  let value=i; for(let n=0;n<8;n++) value=value&1 ? 0xedb88320^(value>>>1) : value>>>1; return value>>>0;
});
function chunk(type,body) {
  const name=Buffer.from(type), data=Buffer.concat([name,body]);
  let crc=0xffffffff; for(const byte of data) crc=crcTable[(crc^byte)&255]^(crc>>>8);
  const header=Buffer.alloc(4), footer=Buffer.alloc(4); header.writeUInt32BE(body.length);footer.writeUInt32BE((crc^0xffffffff)>>>0);
  return Buffer.concat([header,data,footer]);
}
export function rasterPng(encoded,metadata,palette) {
  const {width,height,minimum,maximum,scale,offset}=metadata;
  const colours=palette.map(hex => [1,3,5].map(start=>parseInt(hex.slice(start,start+2),16)));
  const scanlines=Buffer.alloc(height*(width*4+1));
  for(let row=0;row<height;row++) for(let col=0;col<width;col++) {
    const code=encoded.readUInt16LE((row*width+col)*2);
    if(!code) continue;
    const value=offset+(code-1)*scale, position=Math.max(0,Math.min(1,(value-minimum)/(maximum-minimum)))*(colours.length-1);
    const lower=Math.min(Math.floor(position),colours.length-2), fraction=position-lower;
    const pixel=row*(width*4+1)+1+col*4;
    for(let c=0;c<3;c++) scanlines[pixel+c]=Math.round(colours[lower][c]*(1-fraction)+colours[lower+1][c]*fraction);
    scanlines[pixel+3]=255;
  }
  const header=Buffer.alloc(13); header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),chunk("IDAT",deflateSync(scanlines,{level:3})),chunk("IEND",Buffer.alloc(0))]);
}
export async function monthlyMapService(mapRoot,indices) {
  const layers=new Map(), images=new Map();
  if(mapRoot) await Promise.all(indices.filter(index=>index.availability?.monthly?.available).map(async index => {
    try {
      const metadata=JSON.parse(await readFile(path.join(mapRoot,`${index.id}.json`),"utf8"));
      if(metadata.id!==index.id || metadata.schema_version!==1 || metadata.width<1 || metadata.height<1 || metadata.maximum<=metadata.minimum) return;
      const palette=PALETTES[metadata.theme] ?? PALETTES.compound;
      layers.set(index.id,{...metadata,palette});
    } catch { /* Unprepared layers are reported as unavailable, never fabricated. */ }
  }));
  return {
    count:layers.size,
    metadata() { return {resolution_degrees:1,source_resolution_degrees:.1,layers:indices.flatMap(index=> {
      const layer=layers.get(index.id); if(!layer) return [];
      const {id,title,family,theme,units,minimum,maximum,first_month,last_month,palette,colour_scale}=layer;
      return [{id,title,family,theme,units,minimum,maximum,first_month,last_month,palette,colour_scale}];
    })}; },
    async image(id,month) {
      const layer=layers.get(id);
      if(!indices.some(index=>index.id===id && index.availability?.monthly?.available) || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) return {status:400,error:"Choose a valid monthly index and month"};
      if(!layer) return {status:503,error:"This spatial preview is being prepared"};
      if(month<layer.first_month || month>layer.last_month) return {status:400,error:"Month is outside the dataset coverage"};
      const cacheKey=`${id}/${month}`;
      if(images.has(cacheKey)) return {status:200,png:images.get(cacheKey)};
      const [y,m]=month.split("-").map(Number),[firstY,firstM]=layer.first_month.split("-").map(Number);
      const offset=(y-firstY)*12+m-firstM, size=layer.width*layer.height*2;
      if(offset<0 || offset>=layer.months) return {status:400,error:"Month is outside the dataset coverage"};
      const file=await open(path.join(mapRoot,`${id}.bin`),"r");
      const buffer=Buffer.alloc(size);
      try { const {bytesRead}=await file.read(buffer,0,size,offset*size);if(bytesRead!==size) return {status:503,error:"Spatial preview is incomplete"}; } finally {await file.close();}
      const png=rasterPng(buffer,layer,layer.palette);
      if(images.size>=24) images.delete(images.keys().next().value);
      images.set(cacheKey,png);
      return {status:200,png};
    },
  };
}

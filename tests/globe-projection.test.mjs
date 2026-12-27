import test from "node:test";
import assert from "node:assert/strict";
import {projectPoint,unprojectPoint} from "../app/components/globe-renderer.ts";

test("click coordinates recover the original point and 20-degree cell",()=> {
  for(const view of [{lon:75,lat:22,zoom:1},{lon:-175,lat:-20,zoom:1.3},{lon:12,lat:70,zoom:.8}]) {
    for(const [lon,lat] of [[110,40],[-170,-20],[170,0],[10,80],[30,-40]]) {
      const point=projectPoint(lon,lat,view);if(!point.visible)continue;
      const result=unprojectPoint(point.x/100,point.y/100,view);
      assert.ok(result);assert.ok(Math.abs(result.lon-lon)<1e-8);assert.ok(Math.abs(result.lat-lat)<1e-8);
      const h=Math.floor((lon+180)/20),v=Math.floor((90-lat)/20);
      assert.equal(result.tile,`h${String(h).padStart(2,"0")}v${String(v).padStart(2,"0")}`);
    }
  }
  assert.equal(unprojectPoint(0,0,{lon:75,lat:22,zoom:1}),null);
});

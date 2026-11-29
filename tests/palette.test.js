import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_PRODUCTS,colorTable,paletteLegend,smoothingEnabled } from '../models/products.js';
test('each native palette is ordered, opaque for data, and transparent at reserved missing code',()=>{
 for(const p of Object.values(MODEL_PRODUCTS).filter(p=>p.stops)){
  assert.ok(p.stops.every(([v],i)=>i===0||v>p.stops[i-1][0]));
  const {table,lo,hi}=colorTable(p);
  assert.equal(table.length,1024);
  assert.equal(table[3],0);
  assert.equal(table[7],255);
  assert.equal(table.at(-1),255);
  const legend=paletteLegend(p);
  assert.equal(legend.ticks[0].value,lo);
  assert.equal(legend.ticks.at(-1).value,hi);
  assert.equal(legend.ticks[0].position,0);
  assert.equal(legend.ticks.at(-1).position,100);
 }
});
test('reflectivity uses distinct green, yellow and red at conventional thresholds',()=>{
 const {table,lo,hi}=colorTable(MODEL_PRODUCTS.ref);
 const color=v=>Array.from(table.slice((1+Math.round((v-lo)*254/(hi-lo)))*4,(2+Math.round((v-lo)*254/(hi-lo)))*4));
 const [g,y,r]=[30,40,50].map(color);
 assert.ok(g[1]>g[0]&&g[1]>g[2]);
 assert.ok(y[0]>220&&y[1]>220&&y[2]<80);
 assert.ok(r[0]>220&&r[1]<100);
});
test('dewpoint runs cool at low values and hot at high values, like temperature',()=>{
 const {table,lo,hi}=colorTable(MODEL_PRODUCTS.dew);
 const color=v=>Array.from(table.slice((1+Math.round((v-lo)*254/(hi-lo)))*4,(2+Math.round((v-lo)*254/(hi-lo)))*4));
 const cold=color(0),mild=color(50),hot=color(75);
 assert.ok(cold[2]>cold[0]&&cold[2]>cold[1]);
 assert.ok(mild[1]>mild[0]&&mild[1]>mild[2]);
 assert.ok(hot[0]>220&&hot[1]<100&&hot[2]<100);
 const [tr,tg,tb]=color(70);
 assert.ok(tr>220&&tg>100&&tb<80);
});
test('model smoothing defaults and explicit overrides',()=>{
 assert.equal(smoothingEnabled('GFS'),true);
 assert.equal(smoothingEnabled('REFS'),true);
 assert.equal(smoothingEnabled('HRRR'),false);
 assert.equal(smoothingEnabled('RRFS'),false);
 assert.equal(smoothingEnabled('GFS',{GFS:false}),false);
 assert.equal(smoothingEnabled('HRRR',{HRRR:true}),true);
});

test('surface wind and gust use the original color sequence over 0–75 mph',()=>{
 const upper=MODEL_PRODUCTS.wind500;
 for(const key of ['wind','gust']){
  const p=MODEL_PRODUCTS[key];
  assert.equal(p.unit,'mph');
  assert.ok(Math.abs(p.convert(10)-22.369362920544)<1e-8);
  assert.deepEqual(p.stops.map(([,c])=>c),upper.stops.map(([,c])=>c));
  assert.equal(colorTable(p).hi,75);
  assert.deepEqual(paletteLegend(p).ticks.map(t=>t.value),[0,15,30,45,60,75]);
  assert.equal(paletteLegend(p,true).ticks.at(-1).value,75);
 }
 for(const key of ['wind500','wind250','shear','shear1']){
  assert.equal(MODEL_PRODUCTS[key].unit,'kt');
  assert.equal(colorTable(MODEL_PRODUCTS[key]).hi,140);
 }
});

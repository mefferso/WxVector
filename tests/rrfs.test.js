import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELS,frameKeys,runPrefix,feedType,modelLabel } from '../models/source.js';
import { MODEL_PRODUCTS,FIELDS,productCategory } from '../models/products.js';
import { fieldPlan,parseIndex } from '../models/grib.js';
const init=Date.UTC(2026,10,28,6);
test('hourly and subhourly RRFS are independent feeds with pressure files routed by product',()=>{
 assert.equal(MODELS.RRFSH.cycles,3);
 assert.equal(MODELS.RRFS.cycles,1);
 assert.equal(runPrefix('RRFSH',init,'mlcape'),'rrfs.20261128/06/rrfs.t06z.2dfld.3km.f');
 const prefix=runPrefix('RRFSH',init,'wind850');
 assert.equal(prefix,'rrfs.20261128/06/rrfs.t06z.prslev.3km.f');
 assert.deepEqual(frameKeys('RRFSH',prefix,[prefix+'004.conus.grib2.idx']),[{hour:4,file:prefix+'004.conus.grib2'}]);
 assert.equal(feedType('HRRR','hgt'),'default');
 assert.equal(modelLabel('RRFS'),'RRFS 15-min');
 assert.equal(FIELDS.RRFS.length,6);
 assert.ok(FIELDS.RRFSH.length>40);
 for(const fields of Object.values(FIELDS))for(const key of fields){assert.ok(MODEL_PRODUCTS[key]);assert.ok(productCategory(key));}
});
test('select exact RRFS diagnostic levels, times and accumulation periods',()=>{
 const rows=parseIndex([
 '1:0:d=2026112806:CAPE:surface:4 hour fcst:',
 '2:100:d=2026112806:CAPE:90-0 mb above ground:4 hour fcst:',
 '3:200:d=2026112806:MXUPHL:5000-2000 m above ground:3-4 hour max fcst:',
 '4:300:d=2026112806:MXUPHL:3000-0 m above ground:3-4 hour max fcst:',
 '5:400:d=2026112806:APCP:surface:0-4 hour acc fcst:',
 '6:500:d=2026112806:APCP:surface:3-4 hour acc fcst:',
 '7:600:d=2026112806:PRATE:surface:3-4 hour max fcst:',
 '8:700:d=2026112806:PRATE:surface:4 hour fcst:',
 '9:800:d=2026112806:UGRD:850 mb:4 hour fcst:',
 '10:900:d=2026112806:VGRD:850 mb:4 hour fcst:',
 '11:1000:d=2026112806:APCP:surface:3-4 hour acc fcst:prob >12.7:prob fcst 0/1:',
 '12:1100:d=2026112806:APCP:surface:0-4 hour acc fcst:prob >12.7:prob fcst 0/1:',
 ].join('\n'));
 assert.equal(fieldPlan(rows,'mlcape',init,4)[0].offset,100);
 assert.equal(fieldPlan(rows,'uh',init,4)[0].offset,200);
 assert.equal(fieldPlan(rows,'uh03',init,4)[0].offset,300);
 assert.equal(fieldPlan(rows,'qpfTotal',init,4)[0].offset,400);
 assert.equal(fieldPlan(rows,'qpf1',init,4)[0].offset,500);
 assert.equal(fieldPlan(rows,'prate',init,4)[0].offset,700);
 assert.deepEqual(fieldPlan(rows,'wind850',init,4).map(r=>r.offset),[800,900]);
 assert.equal(fieldPlan(rows,'pQpfHalf',init,4)[0].offset,1000);
 assert.throws(()=>fieldPlan(rows,'mlcape',init,4.25),/unavailable/);
});
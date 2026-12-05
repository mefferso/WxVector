import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {indices} from '../soundings/physics.js';
import {HOUR,parseBufkit,runId,readManifest,airportProfile} from '../soundings/bufkit.js';

const init=Date.UTC(2026,11,4,18);
const fixture=model=>readFileSync(new URL('./fixtures/'+model+'-kmsy-26120418.buf',import.meta.url),'utf8');

for(const model of ['hrrr','rrfs'])test(model+' airport fixtures retain exact lead, thermodynamics and wind',()=>{
 const raw=fixture(model),file=parseBufkit(raw,'KMSY',init),run={station:'KMSY',model,init,hours:[0,1]};
 assert.deepEqual(file.hours,[0,1]);
 const p=airportProfile(file,run,1);
 assert.equal(p.valid,init+HOUR);
 assert.equal(p.levels[0].p,model==='hrrr'?1016.1:1014.8);
 assert.ok(p.levels[0].v>6);
 assert.ok(p.levels[0].u>0); // meteorological winds are from SSW
 assert.equal(p.levels[0].td,model==='hrrr'?21.22:22.48);
 const a=indices(p.levels,p.base);
 assert.ok(a.parcels.SB.cape>0);
 assert.ok(Number.isFinite(a.srh[0])&&Number.isFinite(a.shear[0]));
 assert.throws(()=>airportProfile(file,run,2),/Exact/);
 assert.throws(()=>airportProfile(file,{...run,init:init+HOUR},1),/Exact/);
 assert.throws(()=>parseBufkit(raw,'KBTR',init),/mismatch/);
 assert.throws(()=>parseBufkit(raw,'KMSY',init-HOUR),/Inconsistent/);
 assert.throws(()=>parseBufkit(raw.replace('261204/1900','261204/1800'),'KMSY',init),/Inconsistent/);
 assert.throws(()=>parseBufkit(raw.replace('261204/1900','261231/2400'),'KMSY',init),/Invalid/);
});
test('manifest uses stable IDs and never accepts arbitrary paths or ambiguous hours',()=>{
 const run={station:'KMSY',model:'rrfs',init,hours:[0,1]};
 assert.equal(runId(run.station,run.model,init),'KMSY-rrfs-2026120418');
 assert.equal(readManifest({version:1,runs:[run]})[0].init,init);
 assert.throws(()=>readManifest({version:1,runs:[run,run]}),/Invalid/);
 assert.throws(()=>readManifest({version:1,runs:[{...run,station:'../x'}]}),/Invalid/);
 assert.throws(()=>readManifest({version:1,runs:[{...run,hours:[0,2,1]}]}),/Invalid/);
});

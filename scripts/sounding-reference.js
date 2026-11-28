import {parseRaob} from '../soundings/source.js';
import {indices} from '../soundings/physics.js';
import {writeFileSync} from 'node:fs';
const time=Date.UTC(2024,6,24,0);
const j=await (await fetch('https://mesonet.agron.iastate.edu/json/raob.py?station=KOAX&ts=2024-07-24T00%3A00%3A00Z')).json();
const p=parseRaob(j,'KOAX',time);p.base=p.levels.find(r=>Number.isFinite(r.z)&&Number.isFinite(r.t)&&Number.isFinite(r.td)).z;
p.analysis=indices(p.levels,p.base);writeFileSync('sounding-reference.json',JSON.stringify(p));console.log('WxVector',JSON.stringify({SB:p.analysis.parcels.SB&&{cape:p.analysis.parcels.SB.cape,cin:p.analysis.parcels.SB.cin},srh:p.analysis.srh,motion:p.analysis.motion}));

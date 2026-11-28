import test from 'node:test';import assert from 'node:assert/strict';
import {parseStations,stationProperties,stationDetails,fetchObservations} from '../obs/source.js';
import {windParts} from '../obs/layer.js';
const now=Date.UTC(2026,10,28,16), date_time=new Date(now-60000).toISOString(), old=new Date(now-91*60000).toISOString();
const station={STID:'KMSY',NAME:'New Orleans',MNET_ID:1,LONGITUDE:'-90.25',LATITUDE:'29.99',RESTRICTED:false,OBSERVATIONS:{air_temp_value_1:{value:20,date_time},dew_point_temperature_value_1d:{value:10,date_time},wind_speed_value_1:{value:10,date_time},wind_direction_value_1:{value:180,date_time},wind_gust_value_1:{value:30,date_time:old},sea_level_pressure_value_1:{value:101300,date_time}}};
const payload={SUMMARY:{RESPONSE_CODE:1},UNITS:{air_temp:'Celsius',dew_point_temperature:'Celsius',wind_speed:'m/s',wind_direction:'Degrees',wind_gust:'m/s',sea_level_pressure:'Pa'},STATION:[station,{...station,STID:'private',RESTRICTED:true},{...station,STID:'unknown',RESTRICTED:undefined}]};
test('normalizes provider units, excludes restricted/unknown stations, and preserves times',()=>{
 const rows=parseStations(payload,now);assert.equal(rows.length,1);const s=rows[0];
 assert.equal(s.fields.temp.value,68);assert.equal(s.fields.dew.value,50);assert.equal(s.fields.slp.value,1013);assert.equal(s.fields.gust,null);assert.equal(s.pair.direction.value,180);
 const p=stationProperties(s,'plot',now);assert.equal(p.windIcon,'wx-obs-wind-20');assert.equal(p.pressureCode,'130');assert.equal(p.direction,180);
 assert.equal(stationProperties(s,'plot',now+91*60000),null);assert.equal(stationDetails(s,now).find(r=>r.name==='Dewpoint').derived,true);
});
test('wind direction must match sensor and time; missing not replaced by zero',()=>{
 const s={...station,OBSERVATIONS:{wind_speed_value_1:{value:10,date_time},wind_direction_value_2:{value:180,date_time}}};
 const row=parseStations({...payload,STATION:[s]},now)[0];assert.equal(row.pair,null);assert.equal(stationProperties(row,'plot',now),null);
 assert.deepEqual(windParts(65),{flags:1,full:1,half:true});assert.deepEqual(windParts(0),{flags:0,full:0,half:false});
});
test('one regional direct request; errors sanitized and no storage',async()=>{
 let calls=0;const token='a'.repeat(32);
 const result=await fetchObservations(token,'local',{now,fetcher:async(url,opts)=>{calls++;const u=new URL(url);assert.equal(u.origin,'https://api.synopticdata.com');assert.equal(u.searchParams.get('bbox'),'-94,27,-85,33.5');assert.equal(opts.cache,'no-store');return {ok:true,json:async()=>payload};}});
 assert.equal(calls,1);assert.equal(result.stations.length,1);
 const bad=await fetchObservations(token,'local',{fetcher:async()=>{throw Error(token);}});assert.ok(!bad.error.includes(token));
});

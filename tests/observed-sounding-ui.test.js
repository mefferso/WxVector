import test from 'node:test';
import assert from 'node:assert/strict';
import {observedTime,searchStations} from '../soundings/observed-ui.js';
const station=(id,name,...coordinates)=>({properties:{id,name},geometry:{coordinates}});
test('station search accepts IDs and names and ranks nearby options without mutating source',()=>{
 const items=[station('KJAN','Jackson',-90.1,32.3),station('LIX','Slidell',-89.8,30.3),station('LCH','Lake Charles',-93.2,30.1)];
 assert.equal(searchStations(items,'',[-90,30],1)[0].properties.id,'LIX');
 assert.equal(searchStations(items,'lix slidell',[-90,30])[0].properties.id,'LIX');
 assert.deepEqual(searchStations(items,'nothing',[-90,30]),[]);
 assert.equal(items[0].properties.id,'KJAN');
});
test('observed time includes both UTC and Central date across rollover',()=>{
 const label=observedTime(Date.parse('2026-12-05T00:00Z'));
 assert.match(label,/12-05 00:00Z/);
 assert.match(label,/Fri.*12\/4.*6:00 PM CST/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {validLabels,pickerMatches,forecastLead} from '../models/workspace.js';
test('valid chips keep UTC date distinct from Central local time at rollover',()=>{
 const t=Date.UTC(2026,11,5,0);
 const labels=validLabels(t);
 assert.match(labels.utc,/Sat.*12\/5.*00:00Z/);
 assert.equal(labels.local,'6:00 PM CST');
 assert.match(validLabels(Date.UTC(2026,6,1,0)).local,/7:00 PM CDT/);
 assert.equal(validLabels(null).utc,'—');
});
test('search finds product group names and exact F-hour or valid labels',()=>{
 const choice={label:'Sat, 12/5, 00:00Z',detail:'F06 · 6:00 PM CST',group:'Sat',value:'4'};
 assert.ok(pickerMatches(choice,'f06 cst'));
 assert.ok(pickerMatches(choice,'00:00Z'));
 assert.ok(pickerMatches({label:'0–1 km storm-relative helicity',group:'Severe'},'SEVERE helicity'));
 assert.equal(pickerMatches(choice,'f60'),false);
});
test('forecast dock distinguishes hourly and quarter-hour leads', () => {
  assert.equal(forecastLead(), 'Valid');
  assert.equal(forecastLead(0), 'F00');
  assert.equal(forecastLead(1), 'F01');
  assert.equal(forecastLead(1.25), 'F01:15');
  assert.equal(forecastLead(100), 'F100');
});

test('valid-time search uses UTC, Central, and forecast lead', () => {
  const {utc,local}=validLabels(Date.parse('2026-12-05T01:00Z'));
  assert.match(utc,/Sat.*12\/5.*01:00Z/);
  assert.equal(local,'7:00 PM CST');
  const item={label:utc,detail:'F01 · '+local,group:'Sat',value:'1'};
  assert.equal(pickerMatches(item,'f01 cst'),true);
  assert.equal(pickerMatches(item,'f02 cst'),false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {validLabels,pickerMatches} from '../models/workspace.js';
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

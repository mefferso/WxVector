import test from 'node:test';
import assert from 'node:assert/strict';
import {diskEvictions,DISK_TTL} from '../models/disk.js';
test('persistent cache expires old entries, replaces duplicates and enforces byte cap',()=>{
 const now=DISK_TTL*2;
 const records=[{key:'expired',bytes:10,saved:0},{key:'a',bytes:10,saved:now-100},{key:'b',bytes:10,saved:now-50},{key:'new',bytes:10,saved:now-20}];
 assert.deepEqual(diskEvictions(records,'new',15,now,25),['expired','new','a']);
});

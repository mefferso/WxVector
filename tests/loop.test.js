import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseLoopFrames,FrameStore,LoopCapacityError,frameBytes} from '../models/loop.js';
const frame=()=>({values:new Float32Array(4),pixels:new Uint8Array(4),vertices:new Float32Array(2),table:new Uint8Array(4)});
test('loop selects only published frames with chosen stride',()=>{
 const frames=[0,0.25,0.5,1,2,3].map(hour=>({hour}));
 assert.deepEqual(chooseLoopFrames(frames,1,5,2).map(f=>f.hour),[0.25,1,3]);
 assert.deepEqual(chooseLoopFrames(frames,4,2,1),[]);
});
test('pinned frames survive cache pressure and budget is enforced',()=>{
 const size=frameBytes(frame()),store=new FrameStore(size*2);
 store.pin('a');store.put('a',frame());store.put('b',frame());
 store.pin('c');store.put('c',frame());
 assert.equal(store.has('b'),false);assert.equal(store.has('a'),true);assert.equal(store.has('c'),true);
 store.pin('d');assert.throws(()=>store.put('d',frame()),LoopCapacityError);
 assert.equal(store.bytes,size*2);assert.equal(store.put('e',frame()),false);
 store.release();store.put('e',frame());assert.equal(store.has('e'),true);
 assert.ok(store.bytes<=size*2);
 store.clear();assert.equal(store.bytes,0);
});
test('cached frames retain native values and update LRU',()=>{
 const f=frame(),store=new FrameStore(frameBytes(f)*2);
 f.values[0]=43.2;store.put('a',f);store.put('b',frame());
 assert.equal(store.get('a'),f);store.put('c',frame());
 assert.equal(store.has('a'),true);assert.equal(store.has('b'),false);
});

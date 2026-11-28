import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseLoopFrames,FrameStore,LoopCapacityError,frameBytes,loopBytes,autoWindow} from '../models/loop.js';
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

test('identical render grids share immutable geometry and count it once',()=>{
 const a=frame(),b=frame();a.renderGridKey=b.renderGridKey='same';
 const store=new FrameStore(loopBytes(a,2));store.pin('a');store.put('a',a);store.pin('b');store.put('b',b);
 assert.equal(a.vertices,b.vertices);assert.equal(store.bytes,loopBytes(a,2));
 const c=frame();c.renderGridKey='different';store.pin('c');assert.throws(()=>store.put('c',c),LoopCapacityError);
});
test('automatic preload stays near selected time and obeys limits',()=>{
 const frames=[0,1,2,3,4,5,6,7,8].map(hour=>({hour}));
 assert.deepEqual(autoWindow(frames,4,6,5).map(f=>f.hour),[4,5,3,6,2]);
 assert.deepEqual(autoWindow(frames,4,0,5),[]);
 assert.equal(autoWindow(frames,0,6,10).length,4);
});

test('entire-run mode and directional window select actual available hours',()=>{
 const frames=Array.from({length:49},(_,hour)=>({hour}));
 assert.equal(autoWindow(frames,24,-1,49).length,49);
 const forward=autoWindow(frames,24,12,49,1).map(f=>f.hour);
 assert.equal(Math.min(...forward),20);assert.equal(Math.max(...forward),32);
 const backward=autoWindow(frames,24,12,49,-1).map(f=>f.hour);
 assert.equal(Math.min(...backward),16);assert.equal(Math.max(...backward),28);
});
test('shrinking cache evicts unpinned frames',()=>{
 const size=frameBytes(frame()),store=new FrameStore(size*3);for(const k of ['a','b','c'])store.put(k,frame());store.resize(size);assert.equal(store.bytes,size);assert.equal(store.has('c'),true);
});

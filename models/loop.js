export const LOOP_BUDGET = 96 * 1024 * 1024;
export class LoopCapacityError extends Error {
  constructor(){super('Forecast loop exceeds the memory budget');this.name='LoopCapacityError';}
}
export function chooseLoopFrames(frames,start,end,stride=1){
  if(!Number.isInteger(start)||!Number.isInteger(end)||!Number.isInteger(stride)||stride<1||start<0||end>=frames.length||end<start)return [];
  return frames.slice(start,end+1).filter((_,i)=>i%stride===0);
}
export function frameBytes(frame){
  return frame.values.byteLength+frame.pixels.byteLength+frame.vertices.byteLength+frame.table.byteLength;
}
export function loopBytes(frame,count){
  return frame.vertices.byteLength+(frameBytes(frame)-frame.vertices.byteLength)*count;
}
// Nearest-first window around the selected valid time; never invent hours.
export function autoWindow(frames,index,hours,limit,direction=0){
  const current=frames[index];
  if(!current||hours===0||limit<1)return [];
  return frames.map((frame,i)=>({frame,i,d:Math.abs(frame.hour-current.hour),delta:frame.hour-current.hour}))
    .filter(x=>hours===-1||x.d<=hours*(direction&&Math.sign(x.delta)===direction?2/3:direction?1/3:1/2))
    .sort((a,b)=>(a.d*(direction&&Math.sign(a.delta)===direction?.75:1))-(b.d*(direction&&Math.sign(b.delta)===direction?.75:1))||b.i-a.i)
    .slice(0,limit).map(x=>x.frame);
}
export class FrameStore {
  constructor(maxBytes=LOOP_BUDGET){this.maxBytes=maxBytes;this.entries=new Map();this.pins=new Set();this.bytes=0;}
  has(key){return this.entries.has(key);}
  get(key){
    const entry=this.entries.get(key);
    if(!entry)return undefined;
    this.entries.delete(key);this.entries.set(key,entry);
    return entry.result;
  }
  pin(key){this.pins.add(key);}
  unpin(key){this.pins.delete(key);}
  release(){this.pins.clear();}
  clear(){this.release();this.entries.clear();this.bytes=0;}
  // Geometry is immutable and shared by identical projection/window keys.
  recalculate(){
    let bytes=0;
    const seen=new Set();
    for(const {result} of this.entries.values()){
      bytes+=result.values.byteLength+result.pixels.byteLength+result.table.byteLength;
      if(!seen.has(result.vertices)){seen.add(result.vertices);bytes+=result.vertices.byteLength;}
    }
    this.bytes=bytes;
  }
  remove(key){this.entries.delete(key);this.recalculate();}
  resize(maxBytes){
    this.maxBytes=maxBytes;
    for(const [key] of this.entries){if(this.bytes<=maxBytes)break;if(!this.pins.has(key))this.remove(key);}
  }
  put(key,result){
    const existing=[...this.entries.values()].find(e=>result.renderGridKey!=null&&e.result.renderGridKey===result.renderGridKey&&e.result.vertices.length===result.vertices.length);
    if(existing)result.vertices=existing.result.vertices;
    const pinned=[...this.entries].filter(([k])=>k!==key&&this.pins.has(k)).map(([,e])=>e.result);
    const combined=[...pinned,result];
    const geom=new Set(combined.map(r=>r.vertices));
    const minimum=combined.reduce((sum,r)=>sum+frameBytes(r)-r.vertices.byteLength,0)+[...geom].reduce((sum,a)=>sum+a.byteLength,0);
    if(minimum>this.maxBytes){
      if(this.pins.has(key))throw new LoopCapacityError();
      return false;
    }
    this.entries.delete(key);
    this.entries.set(key,{result});
    this.recalculate();
    for(const [k] of this.entries){
      if(this.bytes<=this.maxBytes)break;
      if(k===key||this.pins.has(k))continue;
      this.remove(k);
    }
    return true;
  }
}

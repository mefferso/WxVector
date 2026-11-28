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
  put(key,result){
    const bytes=frameBytes(result);
    const previous=this.entries.get(key);
    const pinnedBytes=[...this.entries].reduce((sum,[k,e])=>sum+(k!==key&&this.pins.has(k)?e.bytes:0),0);
    if(bytes+pinnedBytes>this.maxBytes){
      if(this.pins.has(key))throw new LoopCapacityError();
      return false;
    }
    if(previous){this.entries.delete(key);this.bytes-=previous.bytes;}
    for(const [k,e] of this.entries){
      if(this.bytes+bytes<=this.maxBytes)break;
      if(this.pins.has(k))continue;
      this.entries.delete(k);this.bytes-=e.bytes;
    }
    this.entries.set(key,{result,bytes});this.bytes+=bytes;
    return true;
  }
}

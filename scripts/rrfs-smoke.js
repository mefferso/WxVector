// Explicit live-source smoke test, separate from deterministic unit/build tests.
import { MODELS,runPrefix,request } from '../models/source.js';
import { fieldPlan,parseIndex,rangeHeader,decodeModel } from '../models/grib.js';
import { sampleGrid } from '../models/grid.js';
const tests=[
 {model:'RRFSH',product:'mlcape',lo:0,hi:15000},
 {model:'RRFSH',product:'srh1',lo:-3000,hi:3000},
 {model:'RRFSH',product:'uh',lo:-5000,hi:5000},
 {model:'RRFSH',product:'shear',lo:0,hi:250},
 {model:'RRFSH',product:'shear1',lo:0,hi:250},
 {model:'RRFSH',product:'qpfTotal',lo:0,hi:30},
 {model:'RRFSH',product:'wind850',lo:0,hi:250},
 {model:'RRFSH',product:'hgt',lo:4000,hi:7000},
 {model:'REFS',product:'pSrh200',lo:0,hi:100},
 {model:'REFS',product:'pQpfHalf',lo:0,hi:100},
];
const inventories=new Map();
async function locate(model,product){
 const cycles=MODELS[model].cycles*3600000;
 const base=Math.floor((Date.now()-6*3600000)/cycles)*cycles;
 for(let k=0;k<3;k++){
  const init=base-k*cycles,hour=4;
  const {root,digits,ext}=MODELS[model];
  const url=root+runPrefix(model,init,product)+String(hour).padStart(digits,'0')+ext;
  if(inventories.has(url))return inventories.get(url);
  try{
   const index=parseIndex(await request(url+'.idx'));
   const hit={url,index,init,hour};inventories.set(url,hit);return hit;
  }catch(error){console.warn('Inventory probe',url,error.message);}
 }
 throw new Error('No accessible recent inventory');
}
let failures=0;
for(const t of tests){
 try{
  const {url,index,init,hour}=await locate(t.model,t.product);
  const plan=fieldPlan(index,t.product,init,hour);
  const ranges=new Map();
  const buffers=await Promise.all(plan.map(record=>{
   const range=rangeHeader(record);
   if(!ranges.has(range))ranges.set(range,request(url,{headers:{Range:range}}));
   return ranges.get(range);
  }));
  const result=decodeModel(t.product,init,plan,buffers,'local');
  let min=Infinity,max=-Infinity,count=0;
  for(const value of result.values)if(Number.isFinite(value)){min=Math.min(min,value);max=Math.max(max,value);count++;}
  if(!count||min<t.lo||max>t.hi)throw new Error('Unexpected native field range: '+min+' to '+max);
  if(t.product==='shear'&&max<5)throw new Error('Implausibly small bulk shear; recheck encoded units');
  console.log('PASS',t.model,t.product,new Date(init).toISOString(),{min,max,count,local:sampleGrid(result,[-90.1,30.3])?.value,shape:[result.width,result.height],records:plan.map(r=>[r.variable,r.level,r.time])});
 }catch(error){failures++;console.error('FAIL',t.model,t.product,error.message);}
}
if(failures)process.exitCode=1;

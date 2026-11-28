import {extractProfile,profileURLs} from '../models/profile.js';
import {parseIndex} from '../models/grib.js';
import {request} from '../models/source.js';
import {indices} from '../soundings/physics.js';
import {writeFileSync} from 'node:fs';
const fixtures=[];
for(const model of ['HRRR','RRFSH']){
 const cycle=(model==='HRRR'?1:3)*3600000;
 const init=Math.floor((Date.now()-7*3600000)/cycle)*cycle,hour=4,target=[-90.1,30.3],urls=profileURLs(model,init,hour);
 for(const url of Object.values(urls)){const r=await fetch(url+'.idx',{headers:{Origin:'https://mefferso.github.io'}});console.log('CORS',url,r.status,r.headers.get('access-control-allow-origin'));if(!r.ok||!['*','https://mefferso.github.io'].includes(r.headers.get('access-control-allow-origin')))throw Error('Profile source unavailable');}
 const p=await extractProfile({model,init,hour,target,signal:AbortSignal.timeout(300000),indexFor:async(url,signal)=>parseIndex(await request(url+'.idx',{signal})),rangeFor:async(url,range,signal)=>{const r=await fetch(url,{signal,headers:{Range:range,Origin:'https://mefferso.github.io'}});if(r.status!==206||!['*','https://mefferso.github.io'].includes(r.headers.get('access-control-allow-origin')))throw Error('Invalid range or CORS');const buffer=await r.arrayBuffer();return {buffer,networkBytes:buffer.byteLength};}});
 p.analysis=indices(p.levels,p.base);console.log('PROFILE',JSON.stringify({model,init:p.init,valid:p.valid,levels:p.levels.length,bytes:p.bytes,coords:p.coords,surface:p.levels[0],upper:p.levels.at(-1),nativeFixedSTP:p.nativeFixedSTP,shear:p.analysis.shear,srh:p.analysis.srh}));fixtures.push(p);
}
writeFileSync('profile-results.json',JSON.stringify(fixtures));

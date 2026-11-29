import {fixedSTP,effectiveSTP,scp} from './severe.js';
// All profile temperatures deg C, p hPa, z geopotential m, u/v kt.
// Internal parcel calculation: liquid-water pseudoadiabatic, virtual T, Rd/g.
export const RD=287.05, CP=1004.0, G=9.80665, EPS=.622, K=273.15, KT=.514444;
const finite=Number.isFinite;
export const es=t=>6.112*Math.exp(17.67*t/(t+243.5));
export const mix=(p,td)=>EPS*es(td)/(p-es(td));
export const dewFromMix=(p,r)=>{const a=Math.log(p*r/(EPS+r)/6.112);return 243.5*a/(17.67-a);};
export const dewFromRH=(t,rh)=>rh>0&&rh<=100?dewFromMix(1000,EPS*(es(t)*rh/100)/(1000-es(t)*rh/100)):null;
export const theta=(p,t)=>(t+K)*Math.pow(1000/p,RD/CP);
export const lclTemperature=(t,td)=>1/(1/(td+K-56)+Math.log((t+K)/(td+K))/800)+56;
export function lclPressure(p,t,td){return p*Math.pow(lclTemperature(t,td)/(t+K),CP/RD);}
export function thetaE(p,t,td){const r=mix(p,td);return (t+K)*Math.pow(1000/p,.2854*(1-.28*r))*Math.exp((3376/lclTemperature(t,td)-2.54)*r*(1+.81*r));}
export function moistSlope(p,tk){const rs=mix(p,tk-K),lv=2.501e6-2369*(tk-K);return (RD*tk+lv*rs)/(p*(CP+lv*lv*rs*EPS/(RD*tk*tk)));}
export function moistStep(p1,tk,p2){
 const count=Math.max(1,Math.ceil(Math.abs(p2-p1)/2)),dp=(p2-p1)/count;
 for(let i=0;i<count;i++){const p=p1+i*dp,k1=moistSlope(p,tk),k2=moistSlope(p+dp/2,tk+k1*dp/2),k3=moistSlope(p+dp/2,tk+k2*dp/2),k4=moistSlope(p+dp,tk+k3*dp);tk+=dp*(k1+2*k2+2*k3+k4)/6;}
 return tk;
}
export function atPressure(rows,p,keys=['t','td','z']){
 for(let i=0;i<rows.length;i++){
  const a=rows[i];if(Math.abs(a.p-p)<1e-7)return keys.every(k=>finite(a[k]))?{...a}:null;
  const b=rows[i+1];if(b&&a.p>p&&b.p<p&&keys.every(k=>finite(a[k])&&finite(b[k]))){
   const w=Math.log(p/a.p)/Math.log(b.p/a.p);return {p,...Object.fromEntries(keys.map(k=>[k,a[k]+w*(b[k]-a[k])]))};
  }
 }return null;
}
function thermoRows(levels){return levels.filter(r=>finite(r.t)&&finite(r.td)&&r.p>0&&r.td<=r.t+1).filter((r,i,a)=>i===0||r.p<a[i-1].p).map(r=>({...r,td:Math.min(r.t,r.td)}));}
function virtual(t,r){return (t+K)*(1+r/EPS)/(1+r);}
export function parcel(rows,start){
 if(!start||rows.length<3)return null;
 const p0=start.p,t0=start.t,td0=Math.min(start.t,start.td),plcl=lclPressure(p0,t0,td0),tlcl=lclTemperature(t0,td0),r0=mix(p0,td0);
 if(!finite(plcl)||plcl<=0)return null;
 const end=rows.at(-1).p;if(end>=plcl)return null;
 const ps=[p0,...rows.filter(r=>r.p<p0&&r.p>=end).map(r=>r.p),plcl].sort((a,b)=>b-a).filter((p,i,a)=>i===0||Math.abs(p-a[i-1])>1e-5);
 const grid=[ps[0]];for(let i=1;i<ps.length;i++){const n=Math.ceil((ps[i-1]-ps[i])/3);for(let j=1;j<=n;j++)grid.push(ps[i-1]+(ps[i]-ps[i-1])*j/n);}
 let prev=null,tk=tlcl,mp=plcl,cape=0,cin=0,lfc=null,el=null,trace=[],areas=[];
 for(const p of grid){
  const e=atPressure(rows,p,['t','td']);if(!e)continue;
  if(p>=plcl)tk=(t0+K)*Math.pow(p/p0,RD/CP);
  else{tk=moistStep(mp,mp===plcl?tlcl:tk,p);mp=p;}
  const tv=virtual(tk-K,p>=plcl?r0:mix(p,tk-K)),ev=virtual(e.t,mix(p,Math.min(e.t,e.td)));
  const delta=tv-ev;trace.push({p,t:tk-K});
  if(prev){const dp=RD*Math.log(prev.p/p),a=prev.delta,b=delta;
    const split=a*b<0?Math.abs(a)/(Math.abs(a)+Math.abs(b)):null;
    const parts=split===null?[{a,b,dp,p1:prev.p,p2:p}]:[{a,b:0,dp:dp*split,p1:prev.p,p2:prev.p*Math.exp(Math.log(p/prev.p)*split)},{a:0,b,dp:dp*(1-split),p1:prev.p*Math.exp(Math.log(p/prev.p)*split),p2:p}];
    for(const q of parts)areas.push({area:q.dp*(q.a+q.b)/2,p1:q.p1,p2:q.p2});
  }prev={p,delta};
 }
 const positives=areas.filter(a=>a.area>0&&a.p1<=plcl+1e-5);
 if(positives.length){
  lfc=positives[0].p1;const last=positives.at(-1);el=last.p2>end+1e-4?last.p2:null;
  cape=areas.filter(a=>a.p1<=lfc+1e-5&&a.p2>=last.p2-1e-5).reduce((s,a)=>s+Math.max(0,a.area),0);
  cin=areas.filter(a=>a.p2>=lfc-1e-5).reduce((s,a)=>s+Math.min(0,a.area),0);
 }else cin=areas.reduce((s,a)=>s+Math.min(0,a.area),0);
 const env500=atPressure(rows,500,['t']),p500=atPressure(trace,500,['t']);
 return {cape,cin,lcl:plcl,lfc,el,li:env500&&p500?env500.t-p500.t:null,trace};
}
function mixed(rows){
 const p0=rows[0].p,end=p0-100;if(rows.at(-1).p>end)return null;
 const ps=[p0,...rows.filter(r=>r.p<p0&&r.p>end).map(r=>r.p),end];
 let th=0,r=0;
 for(let i=1;i<ps.length;i++){const a=atPressure(rows,ps[i-1],['t','td']),b=atPressure(rows,ps[i],['t','td']);if(!a||!b)return null;
  const d=ps[i-1]-ps[i];th+=d*(theta(a.p,a.t)+theta(b.p,b.t))/2;r+=d*(mix(a.p,a.td)+mix(b.p,b.td))/2;}
 return {p:p0,t:th/100*Math.pow(p0/1000,RD/CP)-K,td:dewFromMix(p0,r/100)};
}
export function windProfile(levels,base){
 return levels.filter(r=>finite(r.z)&&finite(r.u)&&finite(r.v)&&r.z>=base-1).map(r=>({...r,z:r.z-base})).sort((a,b)=>a.z-b.z).filter((r,i,a)=>i===0||r.z>a[i-1].z);
}
// Surface-wind extrapolation policy (conservative, explicit):
// Layer calculations that start at 0 m AGL (shear, SRH, Bunkers motion, and
// everything derived from them) need a wind at the surface. When the lowest
// valid wind observation sits slightly above the surface — the common RAOB
// case where the surface wind itself is missing — the lowest observed wind
// may be held constant down to 0 m, but only across a gap of at most
// MAX_SURFACE_EXTRAPOLATION_M. The substituted value is flagged
// (estimated: true, sourceHeight: <height of the level it came from>) so the
// UI can disclose it. If the gap is larger, the surface wind stays missing
// and the layer value is null — no number is fabricated. Winds are NEVER
// extrapolated above the highest available wind observation: a request
// above the top level always returns null.
export const MAX_SURFACE_EXTRAPOLATION_M=250;
export function atHeight(rows,z,surfaceEstimate=false){
 if(!rows.length)return null;
 if(z<rows[0].z){
  if(!surfaceEstimate)return null;
  if(rows[0].z-z>MAX_SURFACE_EXTRAPOLATION_M)return null;
  return {z,u:rows[0].u,v:rows[0].v,estimated:true,sourceHeight:rows[0].z};
 }
 for(let i=0;i<rows.length;i++){const a=rows[i];if(Math.abs(a.z-z)<1e-6)return {...a,z};const b=rows[i+1];if(b&&a.z<z&&b.z>z){const w=(z-a.z)/(b.z-a.z);return {z,u:a.u+w*(b.u-a.u),v:a.v+w*(b.v-a.v)};}}
 return null;
}
export function layer(rows,bottom,top){
 // Only the bottom boundary of a surface-based layer (bottom === 0) may use
 // the bounded surface estimate; a top boundary is never extrapolated.
 const a=atHeight(rows,bottom,bottom===0),b=atHeight(rows,top);return a&&b?[a,...rows.filter(r=>r.z>bottom&&r.z<top),b]:null;
}
function mean(rows,b,t){
 const l=layer(rows,b,t);if(!l)return null;let u=0,v=0;for(let i=1;i<l.length;i++){let a=l[i-1],b=l[i],d=b.z-a.z;u+=d*(a.u+b.u)/2;v+=d*(a.v+b.v)/2;}return {u:u/(t-b),v:v/(t-b)};
}
export function bunkers(rows){
 const m=mean(rows,0,6000),a=mean(rows,0,500),b=mean(rows,5500,6000);if(!m||!a||!b)return null;
 const du=b.u-a.u,dv=b.v-a.v,n=Math.hypot(du,dv);if(n<1e-6)return null;
 const d=7.5/KT,ru=d*dv/n,rv=-d*du/n;
 return {right:{u:m.u+ru,v:m.v+rv},left:{u:m.u-ru,v:m.v-rv}};
}
export function shear(rows,b,t){const l=layer(rows,b,t);return l?Math.hypot(l.at(-1).u-l[0].u,l.at(-1).v-l[0].v):null;}
export function srh(rows,b,t,motion){
 const l=layer(rows,b,t);if(!l||!motion)return null;let sum=0;for(let i=1;i<l.length;i++){const a=l[i-1],b=l[i];sum+=(b.u-motion.u)*(a.v-motion.v)-(a.u-motion.u)*(b.v-motion.v);}return sum*KT*KT;
}
function effectiveLayer(rows,result,base){
 if(!result.parcels.MU||result.parcels.MU.cape<100||!finite(base)||!result.motion)return null;
 let bottom=null,top=null;
 // First contiguous sequence meeting Thompson 2007 CAPE >=100 and CIN > -250.
 for(const row of rows){
  const p=parcel(rows,row),qualifies=p&&p.cape>=100&&p.cin>-250;
  if(qualifies){if(!bottom)bottom=row;top=row;}
  else if(bottom)break;
 }
 if(!bottom||!top||bottom.p===top.p||!finite(bottom.z)||!finite(top.z))return null;
 const a=bottom.z-base,b=top.z-base,el=atPressure(rows,result.parcels.MU.el,['z']);
 if(!el||!finite(el.z)||el.z<=bottom.z)return null;
 const upper=a+(el.z-bottom.z)/2;
 const esrh=srh(result.winds,a,b,result.motion.right),ebwd=shear(result.winds,a,upper);
 if(!finite(esrh)||!finite(ebwd))return null;
 return {bottom:a,top:b,esrh,ebwd};
}
function downdraftCAPE(rows){
 const p0=rows[0].p;
 // Minimum mean theta-e 100-hPa layer, candidate bases in lowest 400 hPa (NSHARP).
 let best=null;
 for(const row of rows.filter(r=>r.p>=p0-400&&r.p-100>=rows.at(-1).p)){
  const ps=[row.p,...rows.filter(r=>r.p<row.p&&r.p>row.p-100).map(r=>r.p),row.p-100];
  let sum=0,valid=true;
  for(let i=1;i<ps.length;i++){const a=atPressure(rows,ps[i-1],['t','td']),b=atPressure(rows,ps[i],['t','td']);if(!a||!b){valid=false;break;}sum+=(ps[i-1]-ps[i])*(thetaE(a.p,a.t,a.td)+thetaE(b.p,b.t,b.td))/2;}
  if(valid&&(!best||sum/100<best.mean))best={p:row.p-50,mean:sum/100};
 }
 if(!best)return null;const a=atPressure(rows,best.p,['t','td']);if(!a)return null;
 const lcl=lclPressure(a.p,a.t,a.td),tlcl=lclTemperature(a.t,a.td);
 let tk=moistStep(lcl,tlcl,a.p),p=a.p,delta=(a.t+K)-tk,energy=0;
 const ps=[...rows.filter(r=>r.p>a.p).map(r=>r.p)].reverse();
 for(const q of ps){const e=atPressure(rows,q,['t']);if(!e)return null;tk=moistStep(p,tk,q);const next=e.t+K-tk;energy+=RD*Math.log(q/p)*(delta+next)/2;p=q;delta=next;}
 return Math.max(0,energy);
}
export function indices(levels,base){
 const rows=thermoRows(levels);const surface=rows[0];const winds=finite(base)?windProfile(levels,base):[];
 const motion=bunkers(winds);const result={winds,motion,parcels:{},shear:[1000,3000,6000].map(z=>shear(winds,0,z)),srh:[1000,3000].map(z=>srh(winds,0,z,motion?.right)),pwat:null};
 // Disclose how the 0 m wind used by the layer calculations above was obtained:
 // measured (lowest wind at 0 m), estimated (held from a level within the
 // bounded extrapolation distance), or missing (gap too large; values stay null).
 const lowestWind=winds[0];
 result.surfaceWindEstimated=Boolean(lowestWind&&lowestWind.z>0&&lowestWind.z<=MAX_SURFACE_EXTRAPOLATION_M);
 result.surfaceWindMissing=Boolean(lowestWind&&lowestWind.z>MAX_SURFACE_EXTRAPOLATION_M);
 result.surfaceWindSourceHeight=lowestWind?lowestWind.z:null;
 if(rows.length<3)return result;
 const candidates=rows.filter(r=>r.p>=surface.p-300),mu=candidates.reduce((a,b)=>thetaE(a.p,a.t,a.td)>=thetaE(b.p,b.t,b.td)?a:b);
 result.parcels={SB:parcel(rows,surface),ML:parcel(rows,mixed(rows)),MU:parcel(rows,mu)};
 let water=0;for(let i=1;i<rows.length;i++){const a=rows[i-1],b=rows[i],q=x=>{const r=mix(x.p,x.td);return r/(1+r);};water+=(a.p-b.p)*100*(q(a)+q(b))/(2*G);}result.pwat=water/25.4;
 const lclHeight=p=>{const z=p&&atPressure(rows,p.lcl,['z']);return z&&finite(base)?Math.max(0,z.z-base):null;};
 const sb=result.parcels.SB,ml=result.parcels.ML,muParcel=result.parcels.MU;
 for(const p of Object.values(result.parcels))if(p)p.lclHeight=lclHeight(p);
 result.fixed=fixedSTP(sb?.cape,sb?.lclHeight,result.srh[0],finite(result.shear[2])?result.shear[2]*KT:NaN);
 result.effective=effectiveLayer(rows,result,base);
 const e=result.effective;
 result.stp=effectiveSTP(ml?.cape,e?.esrh,finite(e?.ebwd)?e.ebwd*KT:NaN,ml?.lclHeight,ml?.cin,!!e);
 result.scp=scp(muParcel?.cape,e?.esrh,finite(e?.ebwd)?e.ebwd*KT:NaN,!!e);
 result.dcape=downdraftCAPE(rows);
 return result;
}

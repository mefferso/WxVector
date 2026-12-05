import {theta,moistStep,dewFromMix,indices} from './physics.js';
const NS='http://www.w3.org/2000/svg';
const node=(tag,attrs={},text)=>{const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text!=null)e.textContent=text;return e;};
function path(svg,points,attrs){let d='',pen=false;for(const p of points){if(!p||!p.every(Number.isFinite)){pen=false;continue;}d+=(pen?' L':' M')+p.join(' ');pen=true;}svg.append(node('path',{d,fill:'none',...attrs}));}
function label(svg,x,y,text,attrs={}){svg.append(node('text',{x,y,fill:'#c3d1df','font-size':10,...attrs},text));}
const colors={SB:'#ffd05e',ML:'#cf9bff',MU:'#74caff'};
function skew(levels,result,selected){
 const svg=node('svg',{viewBox:'0 0 370 475',role:'img','aria-label':'Skew-T log-pressure diagram'});
 const top=100,bottom=1050,x0=32,x1=290,y0=14,y1=435;
 const y=p=>y1-(y1-y0)*Math.log(bottom/p)/Math.log(bottom/top);
 const x=(t,p)=>x0+(t+50)*2.85+Math.log(bottom/p)*43;
 const point=(t,p)=>[x(t,p),y(p)];
 const grid=[...Array.from({length:96},(_,i)=>1050-i*10),100];
 svg.append(node('rect',{width:370,height:475,fill:'#101923',rx:5}));
 const defs=node('defs'),clip=node('clipPath',{id:'skewclip'});clip.append(node('rect',{x:x0,y:y0,width:x1-x0,height:y1-y0}));defs.append(clip);svg.append(defs);
 const g=node('g',{'clip-path':'url(#skewclip)'});svg.append(g);
 for(const p of [1000,925,850,700,600,500,400,300,250,200,150,100]){
  path(g,[[x0,y(p)],[x1,y(p)]],{stroke:'#45596a','stroke-width':.7});label(svg,3,y(p)+3,p);
 }
 for(let t=-100;t<=50;t+=10){
  path(g,[point(t,bottom),point(t,top)],{stroke:t===0?'#b9d5ef':'#506678','stroke-width':t===0?1.3:.6});
  if(t>=-50&&t<=40)label(svg,x(t,bottom),y1+15,t,{'text-anchor':'middle'});
 }
 for(let th=250;th<=450;th+=15)path(g,grid.map(p=>point(th*Math.pow(p/1000,287.05/1004)-273.15,p)),{stroke:'#826d4c','stroke-width':.55,opacity:.8});
 for(let t=-20;t<=40;t+=10){let tk=t+273.15,p=bottom;path(g,grid.map(q=>{tk=moistStep(p,tk,q);p=q;return point(tk-273.15,q);}),{stroke:'#638a77','stroke-width':.65,opacity:.85});}
 for(const r of [.0005,.001,.002,.004,.008,.012,.016,.024])path(g,grid.map(p=>point(dewFromMix(p,r),p)),{stroke:'#7b9aa8','stroke-width':.6,'stroke-dasharray':'3 3'});
 for(const [k,c] of [['t','#ff514d'],['td','#43eb79']])path(g,levels.filter(r=>r.p>=top&&r.p<=bottom).map(r=>Number.isFinite(r[k])?point(r[k],r.p):null),{stroke:c,'stroke-width':2.2,'stroke-linejoin':'round'});
 for(const [key,p] of Object.entries(result.parcels))if(p&&selected.has(key))path(g,p.trace.map(r=>point(r.t,r.p)),{stroke:colors[key],'stroke-width':1.4,'stroke-dasharray':'4 2'});
 let last=-99;
 for(const r of levels){const yy=y(r.p);if(yy<y0||yy>y1||Math.abs(yy-last)<18||!Number.isFinite(r.u)||!Number.isFinite(r.v))continue;last=yy;
  const sp=Math.hypot(r.u,r.v),direction=(Math.atan2(-r.u,-r.v)*180/Math.PI+360)%360,bar=node('g',{transform:'translate(315 '+yy+') rotate('+direction+')',stroke:'#ecf4ff','stroke-width':1.25,fill:'none'});svg.append(bar);
  let speed=Math.min(200,Math.round(sp/5)*5),pos=-24;
  if(speed===0)bar.append(node('circle',{r:3}));else{bar.append(node('path',{d:'M0 0V-24'}));while(speed>=50){bar.append(node('path',{d:'M0 '+pos+' L10 '+(pos+4)+' L0 '+(pos+7)+' Z',fill:'#ecf4ff'}));speed-=50;pos+=5;}while(speed>=10){bar.append(node('path',{d:'M0 '+pos+' L10 '+(pos-4)}));speed-=10;pos+=4;}if(speed>=5)bar.append(node('path',{d:'M0 '+(pos+2)+' L6 '+pos}));}
  if(Number.isFinite(r.z))label(svg,334,yy+3,(r.z/1000).toFixed(1),{'font-size':9});
 }
 label(svg,150,468,'Temperature (°C)',{'text-anchor':'middle'});label(svg,334,9,'km MSL',{'font-size':8});return svg;
}
function hodo(result){
 const svg=node('svg',{viewBox:'0 0 370 370',role:'img','aria-label':'Hodograph in knots'});
 svg.append(node('rect',{width:370,height:370,fill:'#101923',rx:5}));
 const winds=result.winds,range=Math.max(40,Math.ceil(Math.max(0,...winds.map(w=>Math.hypot(w.u,w.v)))/20)*20),s=145/range;
 const p=w=>[185+w.u*s,185-w.v*s];
 for(let k=20;k<=range;k+=20){svg.append(node('circle',{cx:185,cy:185,r:k*s,fill:'none',stroke:'#43596a'}));label(svg,185+k*s,182,k,{'text-anchor':'middle'});}
 path(svg,[[30,185],[340,185]],{stroke:'#718399'});path(svg,[[185,30],[185,340]],{stroke:'#718399'});
 const col=z=>z<=1000?'#f45b66':z<=3000?'#63df85':z<=6000?'#ffd35b':'#65b7ff';
 for(let i=1;i<winds.length;i++){const a=winds[i-1],b=winds[i];if(a.z>12000)break;path(svg,[p(a),p(b)],{stroke:col(b.z),'stroke-width':2.8});}
 for(const [k,w] of Object.entries(result.motion||{})){const [x,y]=p(w);svg.append(node('circle',{cx:x,cy:y,r:4,fill:'#fff'}));label(svg,x+5,y-5,k==='right'?'RM':'LM');}
 label(svg,12,352,'0–1 km red  •  1–3 green  •  3–6 yellow  •  6–12 blue',{'font-size':9});return svg;
}
export function renderSounding(profile,host,table,{tab='skew',selected=new Set(['SB','ML','MU'])}={}){
 const result=profile.analysis||indices(profile.levels,profile.base);
 if(tab==='both'){const grid=document.createElement('div');grid.className='sounding-grid';grid.append(skew(profile.levels,result,selected),hodo(result));host.replaceChildren(grid);}
 else host.replaceChildren(tab==='hodo'?hodo(result):skew(profile.levels,result,selected));
 const rows=[];
 const num=(v,d=0)=>Number.isFinite(v)?v.toFixed(d):'—';
 for(const key of ['SB','ML','MU']){
  const p=result.parcels[key];for(const [n,k,unit] of [['CAPE','cape','J/kg'],['CIN','cin','J/kg'],['LCL','lcl','hPa'],['LCL AGL','lclHeight','m'],['LFC','lfc','hPa'],['EL','el','hPa'],['LI','li','°C']])rows.push([key+' '+n,num(p?.[k])+' '+unit]);
 }
 for(const [i,z] of [1,3,6].entries())rows.push(['0–'+z+' km shear',num(result.shear[i],1)+' kt']);
 for(const [i,z] of [1,3].entries())rows.push(['0–'+z+' km SRH (RM)',num(result.srh[i])+' m²/s²']);
 if(result.surfaceWindEstimated)rows.push(['Surface wind basis','Estimated · held from '+num(result.surfaceWindSourceHeight)+' m level']);
 else if(result.surfaceWindMissing)rows.push(['Surface wind basis','Missing · lowest wind '+num(result.surfaceWindSourceHeight)+' m AGL; shear/SRH unavailable']);
 rows.push(['PWAT (sampled column)',num(result.pwat,2)+' in'],['Effective inflow base/top',result.effective?num(result.effective.bottom)+' / '+num(result.effective.top)+' m AGL':'—'],['Effective SRH (provisional)',num(result.effective?.esrh)+' m²/s²'],['Effective bulk shear (provisional)',num(result.effective?.ebwd,1)+' kt'],['STP fixed (profile)',num(result.fixed,2)],['STP effective (provisional)',num(result.stp,2)],['SCP (provisional)',num(result.scp,2)],['DCAPE (provisional)',num(result.dcape)+' J/kg']);
 if(profile.model)rows.push(['STP fixed (native map)',num(profile.nativeFixedSTP,2)]);
 table.replaceChildren(...rows.map(([k,v])=>{const d=document.createElement('div'),a=document.createElement('span'),b=document.createElement('strong');a.textContent=k;b.textContent=v;d.append(a,b);return d;}));
 return result;
}

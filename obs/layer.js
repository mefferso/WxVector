import {stationProperties} from './source.js';
const EMPTY={type:'FeatureCollection',features:[]};
const ID='wx-obs';
const layers=['wx-obs-dots','wx-obs-wind','wx-obs-temp','wx-obs-dew','wx-obs-pressure','wx-obs-label'];
// Wind shaft points north in its unrotated image; rotation is meteorological FROM direction.
export function windParts(knots){const rounded=Math.max(0,Math.min(200,Math.round(knots/5)*5));return {flags:Math.floor(rounded/50),full:Math.floor(rounded%50/10),half:rounded%10===5};}
function windImage(knots){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=96;
 const ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.lineCap='round';ctx.lineJoin='round';
 const {flags,full,half}=windParts(knots);
 function paint(color,width){
  ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=width;
  ctx.beginPath();
  if(knots===0){ctx.arc(24,24,4,0,Math.PI*2);ctx.stroke();return;}
  ctx.moveTo(24,24);ctx.lineTo(24,3);ctx.stroke();
  let y=3;
  for(let i=0;i<flags;i++){ctx.beginPath();ctx.moveTo(24,y);ctx.lineTo(35,y+4);ctx.lineTo(24,y+7);ctx.closePath();ctx.fill();ctx.stroke();y+=5;}
  for(let i=0;i<full;i++){ctx.beginPath();ctx.moveTo(24,y);ctx.lineTo(35,y-3);ctx.stroke();y+=4;}
  if(half){if(!full&&!flags)y+=4;ctx.beginPath();ctx.moveTo(24,y);ctx.lineTo(30,y-2);ctx.stroke();}
 }
 paint('#101923',3);paint('#f7fafc',1.25);
 return ctx.getImageData(0,0,96,96);
}
export function installObservationLayer(map){
 if(map.getSource(ID))return;
 const font=map.getStyle().layers.find(x=>x.type==='symbol'&&Array.isArray(x.layout?.['text-font'])&&x.layout['text-font'].every(v=>typeof v==='string'))?.layout['text-font']||['Noto Sans Regular'];
 map.addSource(ID,{type:'geojson',data:EMPTY,attribution:'Surface observations: Synoptic Data'});
 map.addLayer({id:layers[0],source:ID,type:'circle',paint:{'circle-radius':2.5,'circle-color':'#ffffff','circle-stroke-color':'#101923','circle-stroke-width':1}});
 for(let k=0;k<=200;k+=5){const name='wx-obs-wind-'+k;if(!map.hasImage(name))map.addImage(name,windImage(k),{pixelRatio:2});}
 map.addLayer({id:layers[1],source:ID,type:'symbol',filter:['all',['==',['get','mode'],'plot'],['!=',['get','windIcon'],'']],layout:{'icon-image':['get','windIcon'],'icon-rotate':['get','direction'],'icon-rotation-alignment':'map','icon-pitch-alignment':'map','icon-allow-overlap':true,'icon-ignore-placement':true}});
 const text=(id,key,offset,color,anchor,mode)=>map.addLayer({id,source:ID,type:'symbol',filter:['==',['get','mode'],mode],layout:{'text-field':['get',key],'text-font':font,'text-size':12,'text-offset':offset,'text-anchor':anchor,'text-allow-overlap':true,'text-ignore-placement':true},paint:{'text-color':color,'text-halo-color':'#101923','text-halo-width':1.5}});
 text(layers[2],'temp',[-0.5,-0.5],'#ff8e81','bottom-right','plot');
 text(layers[3],'dew',[-0.5,0.5],'#7cf7a3','top-right','plot');
 text(layers[4],'pressureCode',[0.5,-0.5],'#f4f6ff','bottom-left','plot');
 // Single-variable labels, including full pressure rather than station-model code.
 map.addLayer({id:layers[5],source:ID,type:'symbol',filter:['!=',['get','mode'],'plot'],layout:{'text-field':['get','label'],'text-font':font,'text-size':14,'text-offset':[0,-0.45],'text-anchor':'bottom','text-allow-overlap':true,'text-ignore-placement':true},paint:{'text-color':['match',['get','mode'],'temp','#ff9f8f','dew','#7cf7a3','wind','#64d9ff','gust','#ffd27c','#ffffff'],'text-halo-color':'#101923','text-halo-width':1.8}});
 if(map.getLayer('user-location-dot'))map.moveLayer('user-location-dot');
}
export function drawObservations(map,stations,mode,density,network,now=Date.now()){
 const source=map.getSource(ID);if(!source)return 0;
 const size=({sparse:95,normal:64,dense:40})[density]||64;
 const canvas=map.getCanvas();
 const cells=new Map();
 const sorted=stations.filter(s=>network!=='metar'||s.network==='1').sort((a,b)=>Number(b.network==='1')-Number(a.network==='1')||a.id.localeCompare(b.id));
 for(const station of sorted){
   const properties=stationProperties(station,mode,now);
   if(!properties)continue;
   const p=map.project(station.coordinates);
   if(p.x<-20||p.y<-20||p.x>canvas.clientWidth+20||p.y>canvas.clientHeight+20)continue;
   const cell=Math.floor(p.x/size)+':'+Math.floor(p.y/size);
   if(cells.has(cell))continue;
   cells.set(cell,{type:'Feature',geometry:{type:'Point',coordinates:station.coordinates},properties:{...properties,mode}});
 }
 source.setData({type:'FeatureCollection',features:[...cells.values()]});
 return cells.size;
}
export function clearObservations(map){map.getSource(ID)?.setData(EMPTY);}
export function observationAt(map,point){
 const available=layers.filter(id=>map.getLayer(id));
 if(!available.length)return null;
 const hits=map.queryRenderedFeatures([[point.x-12,point.y-12],[point.x+12,point.y+12]],{layers:available});
 return hits[0]?.properties?.id||null;
}

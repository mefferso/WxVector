const central=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'short',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
export function observedTime(ms){
 return new Date(ms).toISOString().slice(5,16).replace('T',' ')+'Z · '+central.format(ms);
}
export function searchStations(features,query,center,limit=20){
 const terms=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
 const rad=Math.PI/180;
 const score=({geometry:{coordinates:[lon,lat]}})=>{
  if(!center)return 0;
  return Math.sin((lat-center[1])*rad/2)**2+Math.cos(lat*rad)*Math.cos(center[1]*rad)*Math.sin((lon-center[0])*rad/2)**2;
 };
 return features.filter(({properties:{id,name}})=>terms.every(t=>(id+' '+name).toLowerCase().includes(t)))
  .sort((a,b)=>score(a)-score(b)||a.properties.id.localeCompare(b.properties.id)).slice(0,limit);
}

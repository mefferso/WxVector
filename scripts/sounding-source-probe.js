const origin='https://mefferso.github.io';
const cycle=new Date(Math.floor((Date.now()-3*3600000)/(12*3600000))*12*3600000);
const iso=cycle.toISOString().replace('.000','');
const stamp=iso.slice(2,13).replace(/[-T]/g,'');
const candidates={
 'IEM catalog':'https://mesonet.agron.iastate.edu/geojson/network/RAOB.geojson',
 'IEM live':'https://mesonet.agron.iastate.edu/json/raob.py?station=KOAX&ts='+encodeURIComponent(iso),
 'IEM fixture':'https://mesonet.agron.iastate.edu/json/raob.py?station=KOAX&ts=2024-07-24T00%3A00%3A00Z',
 'SPC':'https://www.spc.noaa.gov/exper/soundings/'+stamp+'_OBS/OAX.txt',
 'Wyoming':'https://weather.uwyo.edu/wsgi/sounding?datetime='+encodeURIComponent(iso.slice(0,10)+' '+iso.slice(11,13)+':00:00')+'&id=72558&src=UNKNOWN&type=TEXT:CSV',
};
await Promise.all(Object.entries(candidates).map(async([name,url])=>{
 try{const r=await fetch(url,{headers:{Origin:origin},signal:AbortSignal.timeout(20000)});const text=await r.text();
 let summary;try{const j=JSON.parse(text);summary={keys:Object.keys(j),profile:j.profiles?.[0]&&{station:j.profiles[0].station,valid:j.profiles[0].valid,rows:j.profiles[0].profile?.length,sample:j.profiles[0].profile?.slice(0,2)},catalog:j.features?.length,sampleFeature:j.features?.[0]};}catch{summary=text.slice(0,250);}
 console.log(JSON.stringify({name,url,status:r.status,cors:r.headers.get('access-control-allow-origin'),bytes:Buffer.byteLength(text),summary}));
 }catch(e){console.log(JSON.stringify({name,url,error:e.message}));}
}));
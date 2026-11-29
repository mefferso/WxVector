import {fixedFromFields} from '../soundings/severe.js';
// Fixed, high-contrast meteorological scales. No frame-dependent autoscaling.
const scale = {
  stp: [[0,'#35435d'],[0.5,'#1768e7'],[1,'#00c6e8'],[2,'#00b95a'],[3,'#b6e800'],[4,'#ffe800'],[6,'#ff8c00'],[8,'#ff3030'],[10,'#dc00cf'],[12,'#ffc8ff']],
  reflectivity: [[0,'#344767'],[10,'#1674e8'],[19,'#00c9ed'],[20,'#00b840'],[30,'#55ef00'],[39,'#a8f000'],[40,'#ffff00'],[45,'#ffb000'],[49,'#ff7800'],[50,'#ff2424'],[55,'#d00000'],[59,'#9f0000'],[60,'#ff00dc'],[65,'#b500ff'],[70,'#ffffff'],[75,'#ffc4f8'],[80,'#ffffff']],
  temperature: [[-30,'#6331ac'],[0,'#175ae8'],[20,'#00c5ff'],[32,'#c0faff'],[40,'#00d49b'],[50,'#3bdd24'],[65,'#f0ef00'],[80,'#ff9600'],[95,'#fa2525'],[105,'#b60045'],[120,'#ff8cf3']],
  dewpoint: [[-20,'#6331ac'],[0,'#175ae8'],[20,'#00c5ff'],[32,'#c0faff'],[40,'#00d49b'],[50,'#3bdd24'],[60,'#f0ef00'],[70,'#ff9600'],[75,'#fa2525'],[80,'#b60045'],[85,'#ff8cf3']],
  precipitation: [[0,'#263857'],[0.05,'#477fff'],[0.25,'#00cce8'],[0.5,'#00b647'],[1,'#b1ef00'],[2,'#ffe500'],[3,'#ff8000'],[4,'#ff2727'],[5,'#c100af'],[8,'#f9c2ff']],
  instability: [[0,'#354b76'],[250,'#1678ff'],[500,'#00cde5'],[1000,'#00c655'],[1500,'#76eb16'],[2000,'#f6f600'],[3000,'#ff9900'],[4000,'#ff2525'],[5000,'#d700bd'],[6000,'#ffc8ff']],
  inhibition: [[-400,'#b600c5'],[-250,'#dc239c'],[-150,'#ee2828'],[-75,'#ff9000'],[-25,'#ffde00'],[0,'#73849a']],
  wind: [[0,'#344662'],[10,'#237dff'],[25,'#00cbe9'],[40,'#00ca57'],[55,'#c7ef00'],[75,'#ffb000'],[100,'#ff2727'],[120,'#d600df'],[140,'#ffd2ff']],
  helicity: [[-300,'#8c26e7'],[-100,'#408cff'],[0,'#36435d'],[50,'#00a8db'],[100,'#00cf6f'],[150,'#79e800'],[200,'#e9f600'],[300,'#ff9c00'],[400,'#ff3030'],[500,'#d100c5'],[700,'#ffd6ff']],
  updraft: [[0,'#344665'],[25,'#1385ff'],[50,'#00cbe8'],[75,'#00cb45'],[100,'#a9ef00'],[150,'#ffee00'],[200,'#ff8b00'],[250,'#ff2727'],[350,'#d000cc'],[500,'#ffceff']],
  pressure: [[970,'#a224df'],[985,'#225bf3'],[1000,'#00c8e8'],[1010,'#00b858'],[1020,'#bde923'],[1030,'#ffdc00'],[1040,'#ff7e00'],[1060,'#e72a70']],
  heights: [[4900,'#a825e2'],[5200,'#2666ee'],[5450,'#00c5dd'],[5650,'#00bc63'],[5800,'#d1ea00'],[5950,'#ff8d00'],[6100,'#eb227b']],
  liquid: [[0,'#344767'],[5,'#1385ff'],[10,'#00cbe8'],[20,'#00cb45'],[30,'#a9ef00'],[40,'#ffee00'],[50,'#ff8b00'],[60,'#ff2727'],[80,'#d000cc'],[100,'#ffceff']],
  snow: [[0,'#344767'],[1,'#1385ff'],[2,'#00cbe8'],[4,'#00cb45'],[6,'#a9ef00'],[8,'#ffee00'],[12,'#ff8b00'],[18,'#ff2727'],[24,'#d000cc'],[36,'#ffceff']],
  moisture: [[0,'#684832'],[0.5,'#bd8c52'],[1,'#e5dc56'],[1.5,'#31cb63'],[2,'#00c9e8'],[2.5,'#635dff'],[3,'#f02cd6']],
  echoTop: [[0,'#344767'],[10,'#1685ff'],[20,'#00c9e8'],[30,'#00c64e'],[40,'#e8e900'],[50,'#ff6b00'],[60,'#e328b1'],[70,'#fff0ff']],
  probability: [[0,'#303e61'],[5,'#296bff'],[15,'#00c3ed'],[30,'#00c34e'],[45,'#a6ed00'],[60,'#ffeb00'],[75,'#ff8d00'],[90,'#ff2929'],[100,'#e800dd']],
};

const kelvinToF = value => value * 1.8 - 459.67;
const windToKnots = value => value * 1.943844492;
const windToMph = value => value * 2.2369362920544;
// Surface winds retain the full wind color sequence over 0–75 mph.
const surfaceWind = scale.wind.map(([value,color])=>[value*75/140,color]);
const field = (variable, level, qualifier) => ({ variable, level, qualifier });
const surface = variable => field(variable, 'surface');
const meters = (variable, height) => field(variable, `${height} m above ground`);
const atmosphere = field('REFC', /^entire atmosphere/);
const probable = (variable, level, qualifier) => [field(variable, level, qualifier)];
const science = (label, unit, stops, records, options = {}) => ({ label, unit, stops, records, ...options });

export const MODEL_PRODUCTS = {
  ref: science('Composite reflectivity', 'dBZ', scale.reflectivity, [atmosphere], { minimum: 0, digits: 0 }),
  iemRef: science('IEM simulated reflectivity', '', null, null, { iem: 'REFD' }),
  iemType: science('IEM reflectivity + precip type', '', null, null, { iem: 'REFP' }),
  temp: science('2 m temperature', '°F', scale.temperature, [meters('TMP', 2)], { convert: kelvinToF }),
  dew: science('2 m dewpoint', '°F', scale.dewpoint, [meters('DPT', 2)], { convert: kelvinToF }),
  qpf: science('Precipitation accumulation', 'in', scale.precipitation, [surface('APCP')], {
    convert: value => value / 25.4, minimum: 0.01, digits: 2, accumulation: true,
  }),
  cape: science('Surface-based CAPE', 'J/kg', scale.instability, [surface('CAPE')], { minimum: 25, digits: 0 }),
  cin: science('Surface-based CIN', 'J/kg', scale.inhibition, [surface('CIN')], { maximum: -1, digits: 0 }),
  mlcape: science('90-hPa mixed-layer CAPE', 'J/kg', scale.instability, [field('CAPE', '90-0 mb above ground')], { minimum: 25, digits: 0 }),
  srh1: science('0–1 km storm-relative helicity', 'm²/s²', scale.helicity, [field('HLCY', '1000-0 m above ground')], { digits: 0 }),
  srh3: science('0–3 km storm-relative helicity', 'm²/s²', scale.helicity, [field('HLCY', '3000-0 m above ground')], { digits: 0 }),
  shear: science('0–6 km bulk shear magnitude', 'kt', scale.wind, [meters('VUCSH', '0-6000'), meters('VVCSH', '0-6000')], { convert: windToKnots }),
  uh: science('2–5 km max updraft helicity', 'm²/s²', scale.updraft, [meters('MXUPHL', '5000-2000')], { minimum: 5, digits: 0, interval: true, statistic:'max' }),
  wind: science('10 m wind speed', 'mph', surfaceWind, [meters('UGRD', 10), meters('VGRD', 10)], { convert: windToMph }),
  slp: science('Mean sea-level pressure', 'hPa', scale.pressure, [field(/^(MSLMA|PRMSL|MSLET)$/, 'mean sea level')], { convert: value => value / 100 }),
  hgt: science('500 hPa geopotential height', 'gpm', scale.heights, [field('HGT', '500 mb')], { digits: 0 }),
  wind500: science('500 hPa wind speed', 'kt', scale.wind, [field('UGRD', '500 mb'), field('VGRD', '500 mb')], { convert: windToKnots }),
  stpFixed: science('STP fixed-layer (SB)','',scale.stp,[surface('CAPE'),field('HGT','level of adiabatic condensation from sfc'),field('HLCY','1000-0 m above ground'),meters('VUCSH','0-6000'),meters('VVCSH','0-6000')],{calculate:fixedFromFields,minimum:.1,digits:2,info:'Thompson et al. fixed-layer STP (2003; SPC/SHARPpy caps): native SBCAPE, surface-parcel LCL height AGL, native 0–1 km SRH, 0–6 km bulk wind difference. No CIN term. LCL 1 below 1 km, 0 above 2 km; shear zero below 12.5 m/s, capped at 30 m/s. Negative values masked to zero.'}),
  mlcin: science('90-hPa mixed-layer CIN','J/kg',scale.inhibition,[field('CIN','90-0 mb above ground')],{maximum:-1,digits:0}),
  mu255: science('255-hPa layer CAPE','J/kg',scale.instability,[field('CAPE','255-0 mb above ground')],{minimum:25,digits:0}),
  mu255cin: science('255-hPa layer CIN','J/kg',scale.inhibition,[field('CIN','255-0 mb above ground')],{maximum:-1,digits:0}),
  shear1: science('0–1 km bulk shear magnitude','kt',scale.wind,[meters('VUCSH','0-1000'),meters('VVCSH','0-1000')],{convert:windToKnots}),
  uh03: science('0–3 km max updraft helicity','m²/s²',scale.updraft,[meters('MXUPHL','3000-0')],{minimum:5,digits:0,interval:true,statistic:'max'}),
  uhInstant: science('2–5 km instantaneous updraft helicity','m²/s²',scale.helicity,[meters('UPHL','5000-2000')],{digits:0,statistic:'instant'}),
  ref1: science('1 km AGL reflectivity','dBZ',scale.reflectivity,[meters('REFD',1000)],{minimum:0,digits:0}),
  ref4: science('4 km AGL reflectivity','dBZ',scale.reflectivity,[meters('REFD',4000)],{minimum:0,digits:0}),
  maxref1: science('1 km AGL hourly max reflectivity','dBZ',scale.reflectivity,[meters('MAXREF',1000)],{minimum:0,digits:0,interval:true,statistic:'max'}),
  echoTop: science('Echo tops','kft',scale.echoTop,[field('RETOP',/^entire atmosphere/)],{convert:value=>value/304.8,minimum:1,digits:1}),
  vil: science('Vertically integrated liquid','kg/m²',scale.liquid,[field('VIL',/^entire atmosphere/)],{minimum:1,digits:1}),
  hail: science('Hourly max modeled hail diameter','in',scale.precipitation,[surface('HAIL')],{convert:value=>value/0.0254,minimum:0.01,digits:2,interval:true,statistic:'max'}),
  maxUp: science('Hourly maximum updraft velocity','m/s',scale.wind.map(([x,c])=>[x/2,c]),[field('MAXUVV','100-1000 mb')],{minimum:1,interval:true,statistic:'max'}),
  gust: science('Surface wind gust','mph',surfaceWind,[surface('GUST')],{convert:windToMph}),
  rh2: science('2 m relative humidity','%',scale.probability,[meters('RH',2)]),
  pwat: science('Precipitable water','in',scale.moisture,[field('PWAT',/^entire atmosphere/)],{convert:value=>value/25.4,digits:2}),
  prate: science('Instantaneous precipitation rate','in/hr',scale.precipitation,[surface('PRATE')],{convert:value=>value*3600/25.4,minimum:0.01,digits:2,statistic:'instant'}),
  qpf1: science('1-hour precipitation accumulation','in',scale.precipitation,[surface('APCP')],{convert:value=>value/25.4,minimum:0.01,digits:2,accumulation:true,accMinutes:60}),
  qpfTotal: science('Run-total precipitation','in',scale.precipitation,[surface('APCP')],{convert:value=>value/25.4,minimum:0.01,digits:2,accumulation:true,fromInit:true}),
  snowTotal: science('Run-total snowfall','in',scale.snow,[surface('ASNOW')],{convert:value=>value/0.0254,minimum:0.01,digits:2,accumulation:true,fromInit:true}),
  pRef: science('Neighborhood probability · REFC >40 dBZ', '%', scale.probability,
    probable('REFC', /^entire atmosphere/, /^prob >40:/), { minimum: 1, digits: 0 }),
  pCape: science('Probability · 90-hPa MLCAPE >1000 J/kg', '%', scale.probability,
    probable('CAPE', '90-0 mb above ground', /^prob >1000:/), { minimum: 1, digits: 0 }),
  pUh: science('Neighborhood probability · 2–5 km UH >75 m²/s²', '%', scale.probability,
    probable('MXUPHL', '5000-2000 m above ground', /^prob >75:/), { minimum: 1, digits: 0 }),
  pQpf: science('Neighborhood probability · 1h QPF >1 in', '%', scale.probability,
    probable('APCP', 'surface', /^prob >25\.4:/), { minimum: 1, digits: 0, accumulation: true, accMinutes:60 }),
};

// Pressure fields share the same renderer, but hourly RRFS reads the prslev file.
const pressureKeys=['hgt','wind500'];
const pressureHeightRanges={925:[300,1200],850:[800,2000],700:[2300,3600],250:[9500,12500]};
for(const level of [925,850,700,500,250]){
 const lev=level+' mb';
 if(level!==500){
  const [lo,hi]=pressureHeightRanges[level];
  MODEL_PRODUCTS['hgt'+level]=science(level+' hPa geopotential height','gpm',scale.heights.map(([x,c])=>[Math.round(lo+(hi-lo)*(x-4900)/1200),c]),[field('HGT',lev)],{digits:0,pressure:true});
  MODEL_PRODUCTS['wind'+level]=science(level+' hPa wind speed','kt',scale.wind,[field('UGRD',lev),field('VGRD',lev)],{convert:windToKnots,pressure:true});
  pressureKeys.push('hgt'+level,'wind'+level);
 }
 MODEL_PRODUCTS['tmp'+level]=science(level+' hPa temperature','°F',scale.temperature,[field('TMP',lev)],{convert:kelvinToF,pressure:true});
 MODEL_PRODUCTS['rh'+level]=science(level+' hPa relative humidity','%',scale.probability,[field('RH',lev)],{pressure:true});
 pressureKeys.push('tmp'+level,'rh'+level);
}
MODEL_PRODUCTS.hgt.pressure=true;
MODEL_PRODUCTS.wind500.pressure=true;
MODEL_PRODUCTS.vort500=science('500 hPa absolute vorticity','10⁻⁵ s⁻¹',scale.helicity.map(([x,c])=>[x/10,c]),[field('ABSV','500 mb')],{convert:value=>value*100000,digits:1,pressure:true});
pressureKeys.push('vort500');
const extraProbs=[];
function addProb(key,label,variable,level,threshold,options={}){
 const qualifier=new RegExp('^prob >'+String(threshold).replaceAll('.','\\.')+':');
 MODEL_PRODUCTS[key]=science(label,'%',scale.probability,probable(variable,level,qualifier),{minimum:1,digits:0,...options});
 extraProbs.push(key);
}
for(const threshold of [30,50])addProb('pRef'+threshold,'Neighborhood probability · REFC >'+threshold+' dBZ','REFC',/^entire atmosphere/,threshold);
for(const threshold of [25,150])addProb('pUh'+threshold,'Neighborhood probability · 2–5 km UH >'+threshold+' m²/s²','MXUPHL','5000-2000 m above ground',threshold);
for(const threshold of [500,1500,2000,3000])addProb('pCape'+threshold,'Probability · 90-hPa MLCAPE >'+threshold+' J/kg','CAPE','90-0 mb above ground',threshold);
for(const threshold of [100,200,400])addProb('pSrh'+threshold,'Probability · 0–3 km SRH >'+threshold+' m²/s²','HLCY','3000-0 m above ground',threshold);
addProb('pPwat50','Probability · PWAT >50 mm (~1.97 in)','PWAT',/^entire atmosphere/,50);
addProb('pQpfHalf','Neighborhood probability · 1h QPF >0.5 in','APCP','surface',12.7,{accumulation:true,accMinutes:60});
addProb('pQpf2','Neighborhood probability · 1h QPF >2 in','APCP','surface',50.8,{accumulation:true,accMinutes:60});
export const FIELDS = {
  HRRR: ['ref', 'iemRef', 'iemType', 'qpf', 'cape', 'cin', 'mlcape', 'srh1', 'srh3', 'shear', 'stpFixed', 'uh', 'temp', 'dew', 'wind', 'slp', 'hgt', 'wind500'],
  RRFSH: ['ref','ref1','ref4','maxref1','echoTop','vil','qpf1','qpfTotal','prate','pwat','cape','cin','mlcape','mlcin','mu255','mu255cin','srh1','srh3','shear','shear1','stpFixed','uh','uh03','uhInstant','hail','maxUp','temp','dew','rh2','wind','gust','slp','snowTotal',...pressureKeys],
  RRFS: ['ref', 'qpf', 'temp', 'dew', 'wind', 'slp'],
  REFS: ['pRef', 'pCape', 'pUh', 'pQpf',...extraProbs],
  GFS: ['ref', 'qpf', 'cape', 'cin', 'srh3', 'temp', 'dew', 'wind', 'slp', 'hgt', 'wind500'],
};

export function productCategory(key){
 const product=MODEL_PRODUCTS[key];
 if(product.pressure)return 'Upper air';
 if(key.startsWith('p')&&product.unit==='%')return key.startsWith('pCape')?'Instability probabilities':key.startsWith('pUh')||key.startsWith('pSrh')?'Severe probabilities':'Precipitation and reflectivity probabilities';
 if(['ref','ref1','ref4','maxref1','echoTop','vil','iemRef','iemType'].includes(key))return 'Simulated radar';
 if(['qpf','qpf1','qpfTotal','prate','pwat','snowTotal'].includes(key))return 'Precipitation and moisture';
 if(['cape','cin','mlcape','mlcin','mu255','mu255cin'].includes(key))return 'Instability';
 if(['srh1','srh3','shear','shear1','stpFixed','uh','uh03','uhInstant','hail','maxUp'].includes(key))return 'Severe weather';
 return 'Surface';
}
export function colorTable(product, bytes = 256) {
  const { stops } = product;
  const colors = stops.map(([value, hex]) => [value, [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))]);
  const lo = colors[0][0];
  const hi = colors.at(-1)[0];
  const table = new Uint8Array(bytes * 4);
  let upper = 1;
  for (let i = 1; i < bytes; i++) {
    const value = lo + (hi - lo) * (i - 1) / (bytes - 2);
    while (upper < colors.length - 1 && value > colors[upper][0]) upper++;
    const [a, low] = colors[upper - 1];
    const [b, high] = colors[upper];
    const ratio = (value - a) / (b - a);
    for (let channel = 0; channel < 3; channel++) table[4 * i + channel] = Math.round(low[channel] + ratio * (high[channel] - low[channel]));
    table[4 * i + 3] = 255;
  }
  return { table, lo, hi };
}

// Tick positions are physical values on the same linear scale as the GPU palette.
const ticksByScale = new Map([
  [scale.stp,[0,1,2,4,6,8,10,12]],
  [scale.reflectivity,[0,10,20,30,40,50,60,70,80]],
  [scale.temperature,[-30,0,32,50,65,80,95,120]],
  [scale.dewpoint,[-20,0,20,40,55,70,85]],
  [scale.precipitation,[0,1,2,3,5,8]],
  [scale.instability,[0,1000,2000,3000,4000,5000,6000]],
  [scale.inhibition,[-400,-300,-200,-100,0]],
  [scale.wind,[0,20,40,60,80,100,120,140]],
  [surfaceWind,[0,15,30,45,60,75]],
  [scale.helicity,[-300,-100,100,300,500,700]],
  [scale.updraft,[0,75,150,250,350,500]],
  [scale.pressure,[970,990,1010,1030,1060]],
  [scale.heights,[4900,5200,5500,5800,6100]],
  [scale.probability,[0,20,40,60,80,100]],
]);
export function paletteLegend(product, compact=false) {
  const {table,lo,hi}=colorTable(product);
  const stops=Array.from({length:255},(_,i)=>{
    const k=(i+1)*4;
    return 'rgb('+table[k]+','+table[k+1]+','+table[k+2]+') '+(i/254*100)+'%';
  });
  const ticks=ticksByScale.get(product.stops) || [lo,Number(((lo+hi)/2).toPrecision(4)),hi];
  const chosen=compact ? ticks.filter((_,i)=>i===0||i===ticks.length-1||(i%2===0&&i<ticks.length-2)) : ticks;
  return {background:'linear-gradient(90deg,'+stops.join(',')+')',ticks:chosen.map(value=>({value,position:(value-lo)/(hi-lo)*100}))};
}
export function smoothingEnabled(model, preferences={}) {
  return typeof preferences?.[model]==='boolean' ? preferences[model] : model==='GFS'||model==='REFS';
}

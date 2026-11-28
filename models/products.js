// Fixed, high-contrast meteorological scales. No frame-dependent autoscaling.
const scale = {
  reflectivity: [[0,'#344767'],[10,'#1674e8'],[19,'#00c9ed'],[20,'#00b840'],[30,'#55ef00'],[39,'#a8f000'],[40,'#ffff00'],[45,'#ffb000'],[49,'#ff7800'],[50,'#ff2424'],[55,'#d00000'],[59,'#9f0000'],[60,'#ff00dc'],[65,'#b500ff'],[70,'#ffffff'],[75,'#ffc4f8'],[80,'#ffffff']],
  temperature: [[-30,'#6331ac'],[0,'#175ae8'],[20,'#00c5ff'],[32,'#c0faff'],[40,'#00d49b'],[50,'#3bdd24'],[65,'#f0ef00'],[80,'#ff9600'],[95,'#fa2525'],[105,'#b60045'],[120,'#ff8cf3']],
  dewpoint: [[-20,'#634537'],[20,'#be8b50'],[40,'#f8df80'],[50,'#a5e923'],[55,'#36cf32'],[60,'#00a97a'],[65,'#00cbef'],[70,'#1681ff'],[75,'#7f36f1'],[80,'#f52cde'],[85,'#ffc9f4']],
  precipitation: [[0,'#263857'],[0.05,'#477fff'],[0.25,'#00cce8'],[0.5,'#00b647'],[1,'#b1ef00'],[2,'#ffe500'],[3,'#ff8000'],[4,'#ff2727'],[5,'#c100af'],[8,'#f9c2ff']],
  instability: [[0,'#354b76'],[250,'#1678ff'],[500,'#00cde5'],[1000,'#00c655'],[1500,'#76eb16'],[2000,'#f6f600'],[3000,'#ff9900'],[4000,'#ff2525'],[5000,'#d700bd'],[6000,'#ffc8ff']],
  inhibition: [[-400,'#b600c5'],[-250,'#dc239c'],[-150,'#ee2828'],[-75,'#ff9000'],[-25,'#ffde00'],[0,'#73849a']],
  wind: [[0,'#344662'],[10,'#237dff'],[25,'#00cbe9'],[40,'#00ca57'],[55,'#c7ef00'],[75,'#ffb000'],[100,'#ff2727'],[120,'#d600df'],[140,'#ffd2ff']],
  helicity: [[-300,'#8c26e7'],[-100,'#408cff'],[0,'#36435d'],[50,'#00a8db'],[100,'#00cf6f'],[150,'#79e800'],[200,'#e9f600'],[300,'#ff9c00'],[400,'#ff3030'],[500,'#d100c5'],[700,'#ffd6ff']],
  updraft: [[0,'#344665'],[25,'#1385ff'],[50,'#00cbe8'],[75,'#00cb45'],[100,'#a9ef00'],[150,'#ffee00'],[200,'#ff8b00'],[250,'#ff2727'],[350,'#d000cc'],[500,'#ffceff']],
  pressure: [[970,'#a224df'],[985,'#225bf3'],[1000,'#00c8e8'],[1010,'#00b858'],[1020,'#bde923'],[1030,'#ffdc00'],[1040,'#ff7e00'],[1060,'#e72a70']],
  heights: [[4900,'#a825e2'],[5200,'#2666ee'],[5450,'#00c5dd'],[5650,'#00bc63'],[5800,'#d1ea00'],[5950,'#ff8d00'],[6100,'#eb227b']],
  probability: [[0,'#303e61'],[5,'#296bff'],[15,'#00c3ed'],[30,'#00c34e'],[45,'#a6ed00'],[60,'#ffeb00'],[75,'#ff8d00'],[90,'#ff2929'],[100,'#e800dd']],
};

const kelvinToF = value => value * 1.8 - 459.67;
const windToKnots = value => value * 1.943844492;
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
  uh: science('2–5 km max updraft helicity', 'm²/s²', scale.updraft, [meters('MXUPHL', '5000-2000')], { minimum: 5, digits: 0, interval: true }),
  wind: science('10 m wind speed', 'kt', scale.wind, [meters('UGRD', 10), meters('VGRD', 10)], { convert: windToKnots }),
  slp: science('Mean sea-level pressure', 'hPa', scale.pressure, [field(/^(MSLMA|PRMSL|MSLET)$/, 'mean sea level')], { convert: value => value / 100 }),
  hgt: science('500 hPa geopotential height', 'gpm', scale.heights, [field('HGT', '500 mb')], { digits: 0 }),
  wind500: science('500 hPa wind speed', 'kt', scale.wind, [field('UGRD', '500 mb'), field('VGRD', '500 mb')], { convert: windToKnots }),
  pRef: science('Neighborhood probability · REFC >40 dBZ', '%', scale.probability,
    probable('REFC', /^entire atmosphere/, /^prob >40:/), { minimum: 1, digits: 0 }),
  pCape: science('Probability · 90-hPa MLCAPE >1000 J/kg', '%', scale.probability,
    probable('CAPE', '90-0 mb above ground', /^prob >1000:/), { minimum: 1, digits: 0 }),
  pUh: science('Neighborhood probability · 2–5 km UH >75 m²/s²', '%', scale.probability,
    probable('MXUPHL', '5000-2000 m above ground', /^prob >75:/), { minimum: 1, digits: 0 }),
  pQpf: science('Neighborhood probability · QPF >1 in', '%', scale.probability,
    probable('APCP', 'surface', /^prob >25\.4:/), { minimum: 1, digits: 0, accumulation: true }),
};

export const FIELDS = {
  HRRR: ['ref', 'iemRef', 'iemType', 'qpf', 'cape', 'cin', 'mlcape', 'srh1', 'srh3', 'shear', 'uh', 'temp', 'dew', 'wind', 'slp', 'hgt', 'wind500'],
  RRFS: ['ref', 'qpf', 'temp', 'dew', 'wind', 'slp'],
  REFS: ['pRef', 'pCape', 'pUh', 'pQpf'],
  GFS: ['ref', 'qpf', 'cape', 'cin', 'srh3', 'temp', 'dew', 'wind', 'slp', 'hgt', 'wind500'],
};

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
  [scale.reflectivity,[0,10,20,30,40,50,60,70,80]],
  [scale.temperature,[-30,0,32,50,65,80,95,120]],
  [scale.dewpoint,[-20,0,20,40,55,70,85]],
  [scale.precipitation,[0,1,2,3,5,8]],
  [scale.instability,[0,1000,2000,3000,4000,5000,6000]],
  [scale.inhibition,[-400,-300,-200,-100,0]],
  [scale.wind,[0,20,40,60,80,100,120,140]],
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
  const ticks=ticksByScale.get(product.stops) || [lo,(lo+hi)/2,hi];
  const chosen=compact ? ticks.filter((_,i)=>i===0||i===ticks.length-1||(i%2===0&&i<ticks.length-2)) : ticks;
  return {background:'linear-gradient(90deg,'+stops.join(',')+')',ticks:chosen.map(value=>({value,position:(value-lo)/(hi-lo)*100}))};
}
export function smoothingEnabled(model, preferences={}) {
  return typeof preferences?.[model]==='boolean' ? preferences[model] : model==='GFS'||model==='REFS';
}

const scale = {
  reflectivity: [[0, '#283b63'], [10, '#3a7ec1'], [20, '#40bbaa'], [30, '#429e58'], [40, '#eece42'],
    [50, '#e97533'], [60, '#c62d52'], [70, '#d971d8'], [80, '#fff0ff']],
  temperature: [[-30, '#503b77'], [0, '#5975cd'], [32, '#63cce1'], [50, '#4ab47c'], [65, '#e1d962'],
    [80, '#ed973b'], [95, '#e74a55'], [110, '#a61b66'], [120, '#fa9adb']],
  dewpoint: [[-20, '#68554e'], [20, '#c99263'], [40, '#ecc574'], [50, '#98b769'], [60, '#57be87'],
    [70, '#28abb2'], [75, '#5278cf'], [85, '#be6ce2']],
  precipitation: [[0, '#283b63'], [0.05, '#468cc5'], [0.25, '#53bcb4'], [0.5, '#5ec47a'], [1, '#e4d659'],
    [2, '#ed9842'], [3, '#ee5555'], [5, '#c259bb'], [8, '#f5a3de']],
  instability: [[0, '#283b63'], [250, '#497ec5'], [500, '#48b2ab'], [1000, '#59b87b'],
    [2000, '#e6d656'], [3000, '#ef983e'], [4000, '#e74d63'], [6000, '#ce6cdd']],
  inhibition: [[-400, '#e993dc'], [-250, '#a75da8'], [-150, '#e05b67'], [-75, '#de9355'], [-25, '#e3c26b'], [0, '#9b9d6f']],
  wind: [[0, '#273854'], [10, '#4b83b7'], [25, '#50b7ad'], [40, '#71c579'], [55, '#eadb57'],
    [75, '#f09642'], [100, '#e75064'], [140, '#de77df']],
  helicity: [[-300, '#8f58b9'], [-100, '#5794cf'], [0, '#283b63'], [100, '#48afad'],
    [200, '#7fc46a'], [300, '#e8c54b'], [500, '#e97847'], [700, '#df507f']],
  pressure: [[970, '#855bd1'], [990, '#4f91cf'], [1005, '#52bcb7'], [1015, '#7fc47b'],
    [1025, '#dfc763'], [1040, '#ef9360'], [1060, '#de5790']],
  heights: [[4900, '#a464c1'], [5200, '#568acf'], [5450, '#4fbba9'], [5650, '#81be71'],
    [5800, '#dfce63'], [5950, '#ee8852'], [6100, '#db5484']],
  probability: [[0, '#2d3b58'], [5, '#486ba1'], [15, '#459ab8'], [30, '#50bc9e'],
    [45, '#8dc76e'], [60, '#e4d765'], [75, '#ee9d48'], [90, '#e85068'], [100, '#e085da']],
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
  uh: science('2–5 km max updraft helicity', 'm²/s²', scale.helicity, [meters('MXUPHL', '5000-2000')], { minimum: 5, digits: 0, interval: true }),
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

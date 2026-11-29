export const PRODUCTS = {
  REF: {
    name: 'Reflectivity', field: 'reflect', unit: 'dBZ', digits: 1,
    stops: [[-32, '#4b4758'], [-10, '#6d6591'], [0, '#7263ae'], [10, '#4286ce'],
      [20, '#36bc99'], [30, '#34853a'], [40, '#e3db40'], [50, '#ef8b32'],
      [55, '#ed4144'], [60, '#a72245'], [65, '#de4dc6'], [70, '#9e68ef'], [75, '#eae6ff']],
  },
  VEL: {
    name: 'Base velocity', field: 'velocity', unit: 'm/s', digits: 1,
    stops: [[-65, '#c2f6ff'], [-45, '#28bedf'], [-30, '#41e253'], [-20, '#239955'],
      [-10, '#286548'], [-2, '#465d55'], [0, '#59606d'], [2, '#695660'], [10, '#923844'],
      [20, '#c53a46'], [30, '#ff5849'], [45, '#fca36b'], [65, '#ffe9aa']],
  },
  CC: {
    name: 'Correlation coefficient', field: 'rho', unit: 'ρhv', digits: 3,
    stops: [[0.2, '#543662'], [0.5, '#5452af'], [0.65, '#4389bf'], [0.78, '#4dbeb6'],
      [0.88, '#5ebc52'], [0.92, '#dac743'], [0.96, '#e48735'], [0.985, '#e3414f'], [1.05, '#f6d8fb']],
  },
  SRM: {
    name: 'Storm-relative velocity', field: 'velocity', unit: 'm/s', digits: 1,
    derived: true,
  },
};

const rad = Math.PI / 180;
export const FOLDED = '#8d57e8';

export function decodeGate(raw, scale, offset) {
  if (raw === 0) return { status: 'Below threshold' };
  if (raw === 1) return { status: 'Range folded' };
  return { value: (raw - offset) / scale };
}

export function stormRelative(value, azimuth, elevation, motion) {
  return value - motion.speed * Math.cos((azimuth - motion.direction) * rad) * Math.cos(elevation * rad);
}

// CSS legend for a radar product: gradient across its fixed palette stops
// plus first/middle/last tick values in the product's own unit.
export function radarLegend(product) {
  const spec = PRODUCTS[product];
  const stops = spec.stops || PRODUCTS.VEL.stops;
  const lo = stops[0][0], hi = stops.at(-1)[0];
  const gradient = 'linear-gradient(90deg,' + stops.map(([value, color]) =>
    color + ' ' + ((value - lo) / (hi - lo) * 100).toFixed(1) + '%').join(',') + ')';
  return { gradient, label: spec.name, unit: spec.unit,
    ticks: [lo, stops[Math.floor(stops.length / 2)][0], hi] };
}

export function colorsFor(product) {
  return (PRODUCTS[product].stops || PRODUCTS.VEL.stops).map(([value, color]) => [
    value, [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16)),
  ]);
}

export function paletteColor(value, colors) {
  const upper = colors.findIndex(([threshold]) => value < threshold);
  if (upper === 0) return colors[0][1];
  if (upper < 0) return colors.at(-1)[1];
  const [a, low] = colors[upper - 1];
  const [b, high] = colors[upper];
  const ratio = (value - a) / (b - a);
  return low.map((channel, i) => Math.round(channel + (high[i] - channel) * ratio));
}

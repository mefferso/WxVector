import { decodeFieldValues, parseFields, parseGrid, parseProduct, splitMessages } from '@azohra/meteo.grib';
import { decodeJ2k } from '@azohra/meteo.j2k';
import { MODEL_PRODUCTS, colorTable } from './products.js';
import { gridMesh, gridWindow, storageIndex } from './grid.js';

const match = (pattern, value) => typeof pattern === 'string' ? pattern === value : pattern.test(value);
const capBytes = 20 * 1024 * 1024;
const meshCache = new Map();

export function parseIndex(text) {
  const records = text.trim().split(/\r?\n/).flatMap(line => {
    const [sequence, offset, date, variable, level, time, ...qualifiers] = line.split(':');
    if (!/^\d+$/.test(offset) || !/^d=\d{10}$/.test(date) || !variable) return [];
    return [{ offset: Number(offset), sequence, date: date.slice(2), variable, level, time, qualifier: qualifiers.join(':') }];
  });
  for (let i = records.length - 2; i >= 0; i--) {
    const next = records[i + 1];
    records[i].end = next.offset === records[i].offset ? next.end : next.offset - 1;
  }
  return records;
}

function interval(time) {
  const m = time?.match(/^(?:(\d+)-)?(\d+) (hour|min|day)\b/);
  if (!m) return null;
  const scale = { min: 1, hour: 60, day: 1440 }[m[3]];
  return { start: m[1] === undefined ? null : Number(m[1]) * scale, end: Number(m[2]) * scale };
}

export function fieldPlan(index, productKey, init, hour) {
  const product = MODEL_PRODUCTS[productKey];
  const cycle = new Date(init).toISOString().slice(0, 13).replace(/[-T]/g, '');
  const result = product.records.map(spec => {
    const candidates = index.filter(record => {
      const valid = record.time === 'anl' ? hour === 0 : interval(record.time)?.end === Math.round(hour * 60);
      return valid && record.date === cycle && match(spec.variable, record.variable) && match(spec.level, record.level) &&
        (!spec.qualifier || match(spec.qualifier, record.qualifier)) &&
        (!product.accumulation || / acc(?: fcst)?$/.test(record.time)) &&
        (!product.fromInit || interval(record.time)?.start===0) &&
        (!product.accMinutes || (interval(record.time)?.start!=null && interval(record.time).end-interval(record.time).start===product.accMinutes)) &&
        (product.statistic!=='max' || / max(?: fcst)?$/.test(record.time)) &&
        (product.statistic!=='instant' || record.time==='anl' || /^\d+ (hour|min|day) fcst$/.test(record.time));
    });
    if (product.accumulation) candidates.sort((a, b) => interval(b.time).start - interval(a.time).start);
    if (!candidates.length) throw new Error(`${product.label} is unavailable at this forecast time`);
    const selected = candidates[0];
    if (selected.end !== undefined && (selected.end <= selected.offset || selected.end - selected.offset + 1 > capBytes)) {
      throw new Error('GRIB field exceeds the byte-range limit');
    }
    return selected;
  });
  return result;
}

const windCode = { UGRD: [2, 2], VGRD: [2, 3], VUCSH: [2, 15,192], VVCSH: [2, 16,193] };

export function unpack(buffer, record, init) {
  const messages = splitMessages(new Uint8Array(buffer));
  if (messages.length !== 1) throw new Error('GRIB range did not contain exactly one message');
  const fields = parseFields(messages[0]);
  let field = fields[0];
  if (fields.length > 1) {
    const wanted = windCode[record.variable];
    field = wanted && fields.find(item => {
      const { parameterCategory, parameterNumber } = parseProduct(item.section4);
      return parameterCategory === wanted[0] && wanted.slice(1).includes(parameterNumber);
    });
    if (!field) throw new Error('Unable to identify the requested GRIB submessage');
  }
  const t = field.identification;
  if (Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) !== init) throw new Error('GRIB reference time disagrees with the selected run');
  const grid = parseGrid(field.section3);
  if (grid.ni * grid.nj !== grid.numberOfDataPoints || grid.numberOfDataPoints > 8_000_000) {
    throw new Error('Unsupported or oversized GRIB grid');
  }
  const { values } = decodeFieldValues(field, { missingValue: NaN, decodeJ2k });
  if (values.length !== grid.numberOfDataPoints) throw new Error('Decoded model value count disagrees with the grid');
  return { grid, values };
}

export function decodeModel(productKey, init, records, buffers, region = 'full') {
  const start = performance.now();
  const fields = records.map((record, i) => unpack(buffers[i], record, init));
  const grid = fields[0].grid;
  if (fields.some(field => field.grid.gridKey !== grid.gridKey)) throw new Error('Input fields are on different grids');
  const product = MODEL_PRODUCTS[productKey];
  const { table, lo, hi } = colorTable(product);
  const convert = product.convert || (value => value);
  const window = gridWindow(grid, region);
  const {i0,j0,width,height} = window;
  const values = new Float32Array(width*height);
  const pixels = new Uint8Array(width*height);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const src = storageIndex(grid, i+i0, j+j0);
      const dst = j*width+i;
      const first = fields[0].values[src];
      const value = product.calculate ? product.calculate(...fields.map(f=>f.values[src])) : convert(fields.length === 2 ? Math.hypot(first, fields[1].values[src]) : first);
      values[dst] = value;
      if (Number.isFinite(value) && value >= (product.minimum ?? -Infinity) && value <= (product.maximum ?? Infinity)) {
        pixels[dst] = Math.max(1, Math.min(255, 1 + Math.round((value - lo) * 254 / (hi - lo))));
      }
    }
  }
  const renderGridKey = [grid.gridKey,i0,j0,width,height].join('|');
  let mesh = meshCache.get(renderGridKey);
  if (!mesh) {
    mesh = gridMesh(grid,window);
    meshCache.set(renderGridKey, mesh);
    if (meshCache.size > 3) meshCache.delete(meshCache.keys().next().value);
  }
  return { ...mesh, vertices: mesh.vertices.slice(), values, pixels, table, grid, window, renderGridKey, width, height,
    interval: product.accumulation || product.interval ? records[0].time : '', decodeMs: performance.now() - start };
}

export function rangeHeader(record) {
  return `bytes=${record.offset}-${record.end ?? record.offset + capBytes - 1}`;
}

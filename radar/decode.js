import Level2Radar from 'nexrad-level-2-data';
import { PRODUCTS, colorsFor, paletteColor, stormRelative } from './products.js';
import { azimuthBounds, beam, destination, mercator } from './geometry.js';

const timeOf = record => (record.julian_date - 1) * 86_400_000 + record.mseconds;
const supported = Object.entries(PRODUCTS).filter(([, product]) => !product.derived);

export function decodeVolume(bytes, id) {
  const started = performance.now();
  const radar = new Level2Radar(bytes, { logger: false });
  if (radar.header.ICAO !== id) throw new Error('Level II radar identifier does not match the selected station');

  const sweeps = new Map();
  let volume;
  for (const entries of radar.data.filter(Boolean)) {
    for (const { record: ray, message_type: type } of entries) {
      if (type !== 31 || ray.id !== id || ![1, 2].includes(ray.ars)) continue;
      volume ||= ray.volume;
      const list = sweeps.get(ray.elevation_number) || [];
      list.push(ray);
      sweeps.set(ray.elevation_number, list);
    }
  }
  if (!volume || !sweeps.size) throw new Error('No usable Message 31 sweeps in this Level II volume');
  const origin = [volume.longitude, volume.latitude];
  const altitude = volume.elevation + volume.feedhorn_height;
  const cuts = [];
  for (const [index, rays] of sweeps) {
    const angles = rays.map(ray => ray.elevation_angle).sort((a, b) => a - b);
    const angle = angles[Math.floor(angles.length / 2)];
    const products = Object.fromEntries(supported.flatMap(([key, product]) => {
      const available = rays.filter(ray => ray[product.field]?.rawValues?.length);
      return available.length ? [[key, {
        time: timeOf(available[0]),
        end: timeOf(available.at(-1)),
        spacing: available[0].ars === 1 ? 0.5 : 1,
      }]] : [];
    }));
    if (products.VEL) products.SRM = products.VEL;
    cuts.push({ index, angle, products });
  }
  cuts.sort((a, b) => a.index - b.index);
  return { sweeps, origin, altitude, cuts, vcp: volume.volume_coverage_pattern,
    truncated: radar.isTruncated, decodeMs: performance.now() - started };
}

function colorLookup(product, ray, motion, colors, size) {
  const result = new Uint32Array(size);
  result[1] = 141 | (87 << 8) | (232 << 16) | (255 << 24);
  for (let raw = 2; raw < size; raw++) {
    let value = (raw - ray.offset) / ray.scale;
    if (product === 'SRM') value = stormRelative(value, ray.azimuth, ray.elevation, motion);
    const [red, green, blue] = paletteColor(value, colors);
    result[raw] = red | (green << 8) | (blue << 16) | (255 << 24);
  }
  return result;
}

function buildMesh(origin, rays) {
  const [originX, originY] = mercator(origin);
  const vertices = [];
  for (const [row, ray] of rays.entries()) {
    const [left, right] = azimuthBounds(rays, row);
    // Piecewise segments keep Mercator curvature small while texture indices stay in slant-range bins.
    const binsPerSegment = Math.max(1, Math.floor(5 / ray.step));
    const edge = ray.first - ray.step / 2;
    const start = Math.max(0, -edge / ray.step);
    const point = (azimuth, bin) => {
      const { ground } = beam(edge + bin * ray.step, ray.elevation);
      const [x, y] = mercator(destination(origin, azimuth, ground));
      return [x - originX, y - originY, bin, row];
    };
    let a = point(left, start);
    let b = point(right, start);
    for (let gate = start; gate < ray.count;) {
      gate = Math.min(ray.count, gate + binsPerSegment);
      const c = point(left, gate);
      const d = point(right, gate);
      vertices.push(...a, ...b, ...c, ...b, ...d, ...c);
      a = c;
      b = d;
    }
  }
  return new Float32Array(vertices);
}

export function buildSweep(volume, product, index, motion) {
  const start = performance.now();
  const field = PRODUCTS[product].field;
  const source = volume.sweeps.get(index);
  if (!source) throw new Error('Sweep unavailable in this volume');
  const entries = source.filter(ray => ray[field]?.rawValues?.length && ray[field].gate_size > 0 &&
    Number.isFinite(ray[field].scale) && ray[field].scale > 0 && Number.isFinite(ray[field].offset));
  entries.sort((a, b) => a.azimuth - b.azimuth);
  if (!entries.length) throw new Error('Product unavailable in this sweep');
  const colors = colorsFor(product);
  const rays = entries.map(ray => {
    const moment = ray[field];
    return { azimuth: ray.azimuth, elevation: ray.elevation_angle, spacing: ray.ars === 1 ? 0.5 : 1,
      first: moment.first_gate, step: moment.gate_size, count: moment.rawValues.length,
      offset: moment.offset, scale: moment.scale, nyquist: ray.radial ? ray.radial.nyquist_velocity / 100 : null };
  });
  const width = Math.max(...rays.map(ray => ray.count));
  const pixels = new Uint8Array(width * rays.length * 4);
  const values = new Uint16Array(width * rays.length);
  const lookup = new Map();
  for (const [index, ray] of rays.entries()) {
    const raw = entries[index][field].rawValues;
    const size = 2 ** (raw.BYTES_PER_ELEMENT * 8);
    const key = `${ray.scale}/${ray.offset}/${size}`;
    let table = lookup.get(key);
    if (!table || product === 'SRM') {
      table = colorLookup(product, ray, motion, colors, size);
      if (product !== 'SRM') lookup.set(key, table);
    }
    const offset = index * width;
    values.set(raw, offset);
    for (let gate = 0; gate < raw.length; gate++) {
      const rgba = table[raw[gate]];
      const pixel = (offset + gate) * 4;
      pixels[pixel] = rgba & 255;
      pixels[pixel + 1] = (rgba >>> 8) & 255;
      pixels[pixel + 2] = (rgba >>> 16) & 255;
      pixels[pixel + 3] = rgba >>> 24;
    }
  }
  const vertices = buildMesh(volume.origin, rays);
  return { origin: volume.origin, altitude: volume.altitude, width, rays, pixels, values, vertices,
    buildMs: performance.now() - start };
}

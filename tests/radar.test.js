import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beam, destination, findGate, inverse, slantRange } from '../radar/geometry.js';
import { decodeGate, stormRelative } from '../radar/products.js';
import { parseVolume } from '../radar/source.js';
import { chooseCut } from '../radar/timeline.js';

test('Level II archive index excludes metadata and unrelated stations', () => {
  const key = '2026/11/28/KHDC/KHDC20261128_130819_V06';
  assert.deepEqual(parseVolume(key, 'KHDC'), { key, time: Date.UTC(2026, 10, 28, 13, 8, 19) });
  assert.equal(parseVolume(key + '_MDM', 'KHDC'), null);
  assert.equal(parseVolume(key, 'KDGX'), null);
});

test('raw codes retain special states, and SRM projects the toward motion', () => {
  assert.deepEqual(decodeGate(0, 2, 66), { status: 'Below threshold' });
  assert.deepEqual(decodeGate(1, 2, 66), { status: 'Range folded' });
  assert.deepEqual(decodeGate(126, 2, 66), { value: 30 });
  assert.equal(stormRelative(30, 180, 0, { speed: 10, direction: 180 }), 20);
  assert.equal(stormRelative(-5, 0, 0, { speed: 10, direction: 180 }), 5);
});

test('beam-height reference and radial coverage stay consistent with interrogation', () => {
  const origin = [-90.4, 30.52];
  const result = beam(100, 0.5);
  assert.ok(result.height > 1.45 && result.height < 1.48);
  assert.ok(Math.abs(slantRange(result.ground, 0.5) - 100) < 1e-8);
  const target = destination(origin, 0, result.ground);
  assert.ok(Math.abs(inverse(origin, target).distance - result.ground) < 1e-8);
  const sweep = { origin, width: 1, rays: [{ azimuth: 0, spacing: 0.5, elevation: 0.5,
    first: 100, step: 0.25, count: 1 }], values: new Uint16Array([155]) };
  assert.equal(findGate(sweep, target).raw, 155);
  assert.equal(findGate(sweep, destination(origin, 10, result.ground)), null);
});

test('matching cuts preserves product availability and explicit repeated sweep selection', () => {
  const cuts = [{ index: 1, angle: .48, products: { REF: {} } },
    { index: 2, angle: .45, products: { VEL: {} } }, { index: 3, angle: .49, products: { REF: {} } }];
  assert.equal(chooseCut(cuts, 'VEL').index, 2);
  assert.equal(chooseCut(cuts, 'REF', { index: 3, angle: 0.5 }).index, 3);
  assert.equal(chooseCut(cuts, 'REF', { index: 9, angle: 1 }), null);
});

test('streamed download reports cumulative progress and assembles bytes in order', async () => {
  const { readResponseBytes } = await import('../radar/source.js');
  const chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5]), new Uint8Array([6])];
  let index = 0;
  const response = {
    headers: { get: name => name === 'content-length' ? '6' : null },
    body: { getReader: () => ({ read: async () => index < chunks.length ? { done: false, value: chunks[index++] } : { done: true } }) },
  };
  const reports = [];
  const bytes = await readResponseBytes(response, progress => reports.push(progress));
  assert.deepEqual([...bytes], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(reports.at(-1), { received: 6, total: 6 });
  assert.ok(reports.every((report, i) => i === 0 || report.received >= reports[i - 1].received));
  const fallback = { headers: { get: () => null }, body: null, arrayBuffer: async () => new Uint8Array([9, 8]).buffer };
  assert.deepEqual([...await readResponseBytes(fallback)], [9, 8]);
});

test('radar legend spans the product palette in its own unit', async () => {
  const { radarLegend } = await import('../radar/products.js');
  const ref = radarLegend('REF');
  assert.equal(ref.unit, 'dBZ');
  assert.deepEqual(ref.ticks, [-32, 40, 75]);
  assert.ok(ref.gradient.startsWith('linear-gradient(90deg,#4b4758 0.0%'));
  assert.ok(ref.gradient.includes('#eae6ff 100.0%'));
  const srm = radarLegend('SRM');
  assert.equal(srm.unit, 'm/s');
  assert.deepEqual(srm.ticks, radarLegend('VEL').ticks);
});

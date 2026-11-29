import test from 'node:test';
import assert from 'node:assert/strict';
import { omURL, omProfile, omRunISO, OM_LEVELS } from '../models/openmeteo.js';
import { runPool } from '../models/profile.js';

const init = Date.UTC(2026, 10, 29, 12);
function fixture() {
  const hours = 19, hourly = { time: Array.from({ length: hours }, (_, h) => new Date(init + h * 3600000).toISOString().slice(0, 16)) };
  const fill = (name, fn) => { hourly[name] = Array.from({ length: hours }, (_, h) => fn(h)); };
  fill('surface_pressure', () => 1000);
  fill('temperature_2m', () => 25); fill('dew_point_2m', () => 22);
  fill('wind_speed_10m', () => 10); fill('wind_direction_10m', () => 180);
  for (const L of OM_LEVELS) {
    fill('temperature_' + L + 'hPa', () => 20 - L / 50);
    fill('dew_point_' + L + 'hPa', () => 10 - L / 50);
    fill('wind_speed_' + L + 'hPa', () => 20);
    fill('wind_direction_' + L + 'hPa', () => 270);
    fill('geopotential_height_' + L + 'hPa', () => (1000 - L) * 8);
  }
  return { latitude: 30.08, longitude: -89.94, elevation: 3, hourly };
}

test('single-runs URL pins the exact model and initialization', () => {
  const u = new URL(omURL({ model: 'HRRR', init, target: [-89.93, 30.07] }));
  assert.equal(u.hostname, 'single-runs-api.open-meteo.com');
  assert.equal(u.searchParams.get('models'), 'ncep_hrrr_conus');
  assert.equal(u.searchParams.get('run'), '2026-11-29T12:00');
  assert.equal(u.searchParams.get('wind_speed_unit'), 'kn');
  assert.equal(omRunISO(init), '2026-11-29T12:00');
  assert.throws(() => omURL({ model: 'ECMWF', init, target: [0, 0] }), /not available/);
});

test('profile parsing masks below-ground levels and converts winds to u/v knots', () => {
  const p = omProfile(fixture(), init + 6 * 3600000);
  assert.ok(p);
  assert.equal(p.levels[0].p, 1000); // surface row at surface pressure
  assert.ok(p.levels.every(r => r.p <= 1000));
  assert.ok(!p.levels.some(r => r.p === 1000 && r !== p.levels[0])); // 1000 hPa level masked: at surface pressure
  const w = p.levels.find(r => r.p === 500);
  assert.ok(Math.abs(w.u - 20) < 1e-9 && Math.abs(w.v) < 1e-9); // 270° wind at 20 kt -> u=+20
  assert.equal(p.base, 3);
  assert.equal(omProfile(fixture(), init + 40 * 3600000), null); // hour not in run
});

test('runPool bounds concurrency and preserves order', async () => {
  let active = 0, peak = 0;
  const out = await runPool([1, 2, 3, 4, 5, 6, 7, 8, 9], 3, async n => {
    active++; peak = Math.max(peak, active);
    await new Promise(r => setTimeout(r, 5));
    active--; return n * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14, 16, 18]);
  assert.ok(peak <= 3 && peak > 1);
});

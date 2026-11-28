import test from 'node:test';
import assert from 'node:assert/strict';
import { forecastTimeLines } from '../models/time-label.js';
test('forecast timestamp uses fixed CST and minute lead', () => {
  const init = Date.UTC(2026,10,28,11);
  assert.deepEqual(forecastTimeLines('HRRR','IEM simulated reflectivity',init,init+645*60000), ['HRRR – simulated reflectivity','Init 11-28 11:00Z +10h45','Valid 11-28 15:45 LST']);
});
test('valid time crosses date boundary and does not observe DST', () => {
  const init = Date.UTC(2026,6,1,0);
  assert.equal(forecastTimeLines('GFS','Temperature',init,init)[2], 'Valid 06-30 18:00 LST');
});

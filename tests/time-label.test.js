import test from 'node:test';
import assert from 'node:assert/strict';
import { forecastTimeLines } from '../models/time-label.js';
test('forecast timestamp uses Central local time and minute lead', () => {
  const init = Date.UTC(2026,10,28,11);
  assert.deepEqual(forecastTimeLines('HRRR','IEM simulated reflectivity',init,init+645*60000,'America/Chicago'), ['HRRR – simulated reflectivity','Init 11-28 11:00Z +10h45','Valid Sat 11/28 3:45 PM']);
});
test('local time follows DST and handles date rollover', () => {
  const init = Date.UTC(2026,6,1,0);
  assert.equal(forecastTimeLines('GFS','Temperature',init,init,'America/Chicago')[2], 'Valid Tue 06/30 7:00 PM');
  assert.equal(forecastTimeLines('GFS','Temperature',init,init,'America/New_York')[2], 'Valid Tue 06/30 8:00 PM');
});

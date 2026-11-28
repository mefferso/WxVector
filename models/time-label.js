// Forecast valid times use fixed Central Standard Time (UTC-06), not daylight time.
const stamp = ms => new Date(ms).toISOString().slice(5, 16).replace('T', ' ');
export function forecastTimeLines(model, parameter, init, valid) {
  const minutes = Math.round((valid - init) / 60000);
  const lead = '+' + String(Math.floor(minutes / 60)).padStart(2, '0') + 'h' + String(minutes % 60).padStart(2, '0');
  return [model + ' – ' + parameter.replace(/^IEM /, ''), 'Init ' + stamp(init) + 'Z ' + lead, 'Valid ' + stamp(valid - 6 * 3600000) + ' LST'];
}

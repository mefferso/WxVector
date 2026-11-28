// Valid time uses the device's local civil time, including daylight saving.
const stamp = ms => new Date(ms).toISOString().slice(5, 16).replace('T', ' ');
export function forecastTimeLines(model, parameter, init, valid, timeZone) {
  const minutes = Math.round((valid - init) / 60000);
  const lead = '+' + String(Math.floor(minutes / 60)).padStart(2, '0') + 'h' + String(minutes % 60).padStart(2, '0');
  const formatter = new Intl.DateTimeFormat('en-US', { weekday:'short', month:'2-digit', day:'2-digit', hour:'numeric', minute:'2-digit', hour12:true, ...(timeZone ? {timeZone} : {}) });
  const parts = Object.fromEntries(formatter.formatToParts(new Date(valid)).map(({type,value})=>[type,value]));
  return [model + ' – ' + parameter.replace(/^IEM /, ''), 'Init ' + stamp(init) + 'Z ' + lead, 'Valid ' + parts.weekday + ' ' + parts.month + '/' + parts.day + ' ' + parts.hour + ':' + parts.minute + ' ' + parts.dayPeriod];
}

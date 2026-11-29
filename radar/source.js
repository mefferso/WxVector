export const ARCHIVE = 'https://unidata-nexrad-level2.s3.amazonaws.com/';
export const SOURCE_MAX_AGE = 18 * 60_000;
const DAY = 86_400_000;

export function utcDay(time) {
  return new Date(time).toISOString().slice(0, 10).replaceAll('-', '/');
}

export function parseVolume(key, id) {
  const match = key.match(/^\d{4}\/\d{2}\/\d{2}\/([A-Z0-9]{4})\/\1(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)_V\d{2}(?:\.gz)?$/);
  if (!match || match[1] !== id) return null;
  const [, , year, month, day, hour, minute, second] = match;
  const time = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
  return Number.isFinite(time) ? { key, time } : null;
}

async function listDay(id, time, signal) {
  const url = new URL(ARCHIVE);
  url.searchParams.set('list-type', '2');
  url.searchParams.set('prefix', `${utcDay(time)}/${id}/`);
  const frames = [];
  do {
    const response = await fetch(url, { cache: 'no-cache', signal });
    if (!response.ok) throw new Error(`Unidata radar index HTTP ${response.status}`);
    const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
    if (xml.documentElement.localName !== 'ListBucketResult') throw new Error('Invalid Unidata radar index');
    for (const item of xml.getElementsByTagName('Contents')) {
      const frame = parseVolume(item.getElementsByTagName('Key')[0]?.textContent || '', id);
      if (!frame) continue;
      frame.size = Number(item.getElementsByTagName('Size')[0]?.textContent);
      frame.published = Date.parse(item.getElementsByTagName('LastModified')[0]?.textContent);
      frames.push(frame);
    }
    const next = xml.getElementsByTagName('NextContinuationToken')[0]?.textContent;
    if (!next) return frames;
    url.searchParams.set('continuation-token', next);
  } while (true);
}

export async function listVolumes(id, signal, now = Date.now()) {
  const frames = await listDay(id, now, signal);
  if (now - Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`) < 95 * 60_000) {
    frames.push(...await listDay(id, now - DAY, signal));
  }
  return frames.filter(frame => frame.time >= now - 90 * 60_000 && frame.time <= now)
    .sort((a, b) => a.time - b.time);
}

// Read a fetch Response body as bytes, reporting cumulative download
// progress ({received, total}) when the server supplied a content length.
// Falls back to arrayBuffer() when the body is not a readable stream.
export async function readResponseBytes(response, onProgress) {
  const total = Number(response.headers?.get?.('content-length')) || null;
  const reader = response.body?.getReader?.();
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    onProgress?.({ received: bytes.length, total: total ?? bytes.length });
    return bytes;
  }
  const chunks = [];
  let received = 0, lastReport = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (received - lastReport >= 262144) { lastReport = received; onProgress?.({ received, total }); }
  }
  onProgress?.({ received, total: total ?? received });
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

export async function fetchStations() {
  try {
    const response = await fetch('https://api.weather.gov/radar/stations?stationType=WSR-88D', {
      signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
    if (!response.ok) throw new Error('Station API unavailable');
    const { features } = await response.json();
    const stations = features.filter(feature => feature.properties?.stationType === 'WSR-88D' &&
      feature.geometry?.type === 'Point').map(feature => ({
      id: feature.properties.id, name: feature.properties.name, coordinates: feature.geometry.coordinates,
    }));
    if (!stations.length) throw new Error('Empty WSR-88D catalog');
    return stations;
  } catch {
    // This catalog supplies locations only. Archive availability is always checked live.
    const response = await fetch('./radar-sites.json');
    if (!response.ok) throw new Error('Radar station catalog unavailable');
    return response.json();
  }
}

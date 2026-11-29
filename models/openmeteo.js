// Open-Meteo fast path for model point soundings.
//
// Verified 2026-11-29 against the live service:
// - Models: ncep_hrrr_conus, ncep_rrfs_conus, ncep_gfs_seamless all serve
//   pressure-level temperature, dew point, wind speed/direction and
//   geopotential height. IMPORTANT level caveat (verified 2026-11-29): the
//   Single Runs archive carries only the standard pressure levels for HRRR
//   (1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100, 50 hPa);
//   intermediate levels (975, 950, 900, 800, ...) return null there even
//   though the regular forecast API has them — the forecast API blends runs
//   and does not identify the serving run, so it is never used here. The
//   fast profile is therefore 13 pressure levels + the surface row, and the
//   level count is printed in its source label.
// - The Single Runs API (single-runs-api.open-meteo.com) selects an exact
//   initialization time with &run=<ISO hour> and ERRORS when that run is not
//   available — it never substitutes another run or model. This module
//   surfaces that error; callers must not fall back silently.
// - Free tier (no key): rate-limit headers report a 600 cost-unit/minute
//   window; one request here fetches every forecast hour for one
//   location/run, so sounding use costs a handful of units.
// - CORS: Access-Control-Allow-Origin: * (browser fetch works from the PWA).
// - Elevation: the provider adjusts 2 m / surface variables toward the DEM
//   elevation of the requested point (verified: at Denver, &elevation=0
//   moved T2m by ~11 °C and surface pressure by ~180 hPa). Pressure-level
//   fields are NOT elevation-adjusted. There is no provider switch to
//   disable the surface adjustment, so profiles here keep the provider's
//   surface row and say so in the source label; the native GRIB path remains
//   the grid-consistent option.
// - Below-ground masking: the provider returns values at pressure levels
//   below the terrain. Levels at or below the surface pressure are dropped;
//   only the surface row itself represents the ground.
export const OM_MODELS = { HRRR: 'ncep_hrrr_conus', RRFSH: 'ncep_rrfs_conus', GFS: 'ncep_gfs_seamless' };
export const OM_LEVELS = [1000, 975, 950, 925, 900, 850, 800, 750, 700, 650, 600, 550, 500, 450, 400, 350, 300, 250, 200, 150, 100, 70, 50];
const SURFACE_VARS = ['temperature_2m', 'dew_point_2m', 'wind_speed_10m', 'wind_direction_10m', 'surface_pressure'];

export function omRunISO(init) {
  return new Date(init).toISOString().slice(0, 13) + ':00';
}

export function omURL({ model, init, target }) {
  const omModel = OM_MODELS[model];
  if (!omModel) throw new Error('Open-Meteo fast path is not available for ' + model);
  const hourly = [...SURFACE_VARS];
  for (const level of OM_LEVELS) for (const variable of ['temperature', 'dew_point', 'wind_speed', 'wind_direction', 'geopotential_height']) {
    hourly.push(variable + '_' + level + 'hPa');
  }
  const params = new URLSearchParams({
    latitude: target[1], longitude: target[0], hourly: hourly.join(','),
    models: omModel, run: omRunISO(init), forecast_days: '4',
    wind_speed_unit: 'kn', timezone: 'GMT',
  });
  return 'https://single-runs-api.open-meteo.com/v1/forecast?' + params;
}

const rad = Math.PI / 180;
function windUV(speedKt, directionDeg) {
  if (!Number.isFinite(speedKt) || !Number.isFinite(directionDeg)) return { u: null, v: null };
  return { u: -speedKt * Math.sin(directionDeg * rad), v: -speedKt * Math.cos(directionDeg * rad) };
}

// Build one profile (WxVector levels format: knots, °C, hPa, metres) for the
// hour whose valid time matches `valid` (ms). Returns null when absent.
export function omProfile(data, valid) {
  const times = data?.hourly?.time || [];
  const stamp = t => Date.parse(t.endsWith('Z') ? t : t + 'Z');
  const i = times.findIndex(t => stamp(t) === valid);
  if (i < 0) return null;
  const at = name => { const v = data.hourly[name]?.[i]; return Number.isFinite(v) ? v : null; };
  const psfc = at('surface_pressure');
  if (psfc === null) return null;
  const base = Number.isFinite(data.elevation) ? data.elevation : 0;
  const surface = { p: psfc, z: base, t: at('temperature_2m'), td: at('dew_point_2m'), ...windUV(at('wind_speed_10m'), at('wind_direction_10m')) };
  const levels = [surface];
  for (const level of OM_LEVELS) {
    if (level >= psfc) continue; // below-ground masking: provider extrapolates under terrain
    const t = at('temperature_' + level + 'hPa'), z = at('geopotential_height_' + level + 'hPa');
    if (t === null || z === null) continue;
    levels.push({ p: level, z, t, td: at('dew_point_' + level + 'hPa'), ...windUV(at('wind_speed_' + level + 'hPa'), at('wind_direction_' + level + 'hPa')) });
  }
  if (levels.length < 4) return null;
  return { levels, base, coords: [data.longitude, data.latitude], elevation: base };
}

const cache = new Map();
export function omCacheKey({ model, init, target }) {
  return [model, init, target[0].toFixed(3), target[1].toFixed(3)].join('|');
}

// One request returns every forecast hour for this location/run; the parsed
// response is cached so stepping hours costs nothing. Errors (including
// "requested model run is not available") propagate — no substitution.
export async function fetchOMRun(request, signal, fetchImpl = fetch) {
  const key = omCacheKey(request);
  if (cache.has(key)) return cache.get(key);
  const promise = (async () => {
    const response = await fetchImpl(omURL(request), { signal });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('Open-Meteo returned a non-JSON response'); }
    if (data.error) throw new Error('Open-Meteo: ' + (data.reason || 'request failed'));
    if (!response.ok) throw new Error('Open-Meteo HTTP ' + response.status);
    return { data, bytes: text.length };
  })();
  cache.set(key, promise);
  promise.catch(() => { if (cache.get(key) === promise) cache.delete(key); });
  if (cache.size > 8) cache.delete(cache.keys().next().value);
  return promise;
}

export async function loadOMProfile(request, signal, fetchImpl) {
  const { data, bytes } = await fetchOMRun(request, signal, fetchImpl);
  const profile = omProfile(data, request.init + request.hour * 3_600_000);
  if (!profile) throw new Error('Open-Meteo run has no profile at the requested forecast hour');
  const label = request.model === 'RRFSH' ? 'RRFS' : request.model;
  return {
    ...profile, init: request.init, valid: request.init + request.hour * 3_600_000, hour: request.hour,
    model: request.model, bytes, networkBytes: null, provider: 'open-meteo', nativeFixedSTP: null,
    source: 'Open-Meteo fast profile · ' + label + ' via single-runs · ' + profile.levels.length + ' levels (standard pressure levels; provider-interpolated to point; surface row DEM-adjusted by provider)',
  };
}

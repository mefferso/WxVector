const RAD = Math.PI / 180;
const DEG = 1 / RAD;
export const EARTH_KM = 6371.0088;
const EFFECTIVE_KM = 4 * EARTH_KM / 3;
export const wrap = angle => ((angle % 360) + 360) % 360;
const signedAngle = angle => wrap(angle + 180) - 180;

export function beam(slant, elevation) {
  const angle = elevation * RAD;
  const radius = Math.hypot(EFFECTIVE_KM + slant * Math.sin(angle), slant * Math.cos(angle));
  return {
    height: radius - EFFECTIVE_KM,
    ground: EFFECTIVE_KM * Math.atan2(slant * Math.cos(angle), EFFECTIVE_KM + slant * Math.sin(angle)),
  };
}

export function slantRange(ground, elevation) {
  const angle = ground / EFFECTIVE_KM;
  return EFFECTIVE_KM * Math.sin(angle) / Math.cos(angle + elevation * RAD);
}

export function destination(origin, bearing, distance) {
  const [lon, lat] = origin;
  const phi = lat * RAD;
  const a = bearing * RAD;
  const d = distance / EARTH_KM;
  const nextLat = Math.asin(Math.sin(phi) * Math.cos(d) + Math.cos(phi) * Math.sin(d) * Math.cos(a));
  const lonOffset = Math.atan2(Math.sin(a) * Math.sin(d) * Math.cos(phi), Math.cos(d) - Math.sin(phi) * Math.sin(nextLat));
  return [lon + lonOffset * DEG, nextLat * DEG];
}

export function inverse(origin, target) {
  const lat1 = origin[1] * RAD;
  const lat2 = target[1] * RAD;
  const deltaLon = (target[0] - origin[0]) * RAD;
  const h = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return {
    distance: 2 * EARTH_KM * Math.asin(Math.sqrt(Math.min(1, h))),
    bearing: wrap(Math.atan2(Math.sin(deltaLon) * Math.cos(lat2),
      Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon)) * DEG),
  };
}

export function azimuthBounds(rays, index) {
  const { azimuth, spacing } = rays[index];
  const previous = rays.at(index - 1).azimuth;
  const next = rays[(index + 1) % rays.length].azimuth;
  const half = delta => delta > 0 && delta < 1.6 * spacing ? delta / 2 : spacing / 2;
  return [azimuth - half(wrap(azimuth - previous)), azimuth + half(wrap(next - azimuth))];
}

export function findGate(sweep, target) {
  const { distance, bearing } = inverse(sweep.origin, target);
  const index = sweep.rays.findIndex((ray, i) => {
    const angle = ray.azimuth + signedAngle(bearing - ray.azimuth);
    const [left, right] = azimuthBounds(sweep.rays, i);
    return angle >= left && angle < right;
  });
  if (index < 0) return null;
  const ray = sweep.rays[index];
  const range = slantRange(distance, ray.elevation);
  const gate = Math.floor((range - ray.first) / ray.step + 0.5);
  if (gate < 0 || gate >= ray.count) return null;
  const center = ray.first + gate * ray.step;
  return { ray, gate, range: center, height: beam(center, ray.elevation).height,
    raw: sweep.values[index * sweep.width + gate] };
}

export function mercator([lon, lat]) {
  const latitude = Math.max(-85.051129, Math.min(85.051129, lat)) * RAD;
  return [(180 + lon) / 360, (1 - Math.log(Math.tan(latitude) + 1 / Math.cos(latitude)) / Math.PI) / 2];
}

import { lambertConeConstant } from '@azohra/meteo.grib';
import { mercator } from '../radar/geometry.js';

const rad = Math.PI / 180;
const wrap = (lon, anchor) => ((((lon - anchor + 180) % 360) + 360) % 360) - 180 + anchor;

export function gridGeometry(grid) {
  const iSign = grid.iScansNegatively ? -1 : 1;
  const jSign = grid.jScansPositively ? 1 : -1;
  const { latitudeOfFirstGridPoint: latitude, longitudeOfFirstGridPoint: longitude } = grid;
  if (grid.kind === 'latlon') {
    const global = grid.ni * grid.iDirectionIncrement >= 359.99;
    const anchor = wrap(longitude, 0);
    const dx = iSign * grid.iDirectionIncrement;
    const dy = jSign * grid.jDirectionIncrement;
    return {
      global,
      coordinate(i, j) { return [anchor + i * dx, latitude + j * dy]; },
      fractional(lon, lat) {
        const raw = (wrap(lon, anchor) - anchor) / dx;
        return [global ? (raw + grid.ni) % grid.ni : raw, (lat - latitude) / dy];
      },
    };
  }
  if (grid.kind !== 'lambert' || (grid.projectionCentreFlag & 192)) throw new Error('Unsupported model grid projection');
  const n = lambertConeConstant(grid.latin1, grid.latin2);
  const firstParallel = grid.latin1 * rad;
  const anchor = wrap(grid.loV, 0);
  const rf = grid.earthRadiusM * Math.cos(firstParallel) * Math.tan(Math.PI / 4 + firstParallel / 2) ** n / n;
  const rho = lat => rf / Math.tan(Math.PI / 4 + lat * rad / 2) ** n;
  const rho0 = rho(grid.laD);
  const forward = (lon, lat) => {
    const theta = n * (wrap(lon, anchor) - anchor) * rad;
    const r = rho(lat);
    return [r * Math.sin(theta), rho0 - r * Math.cos(theta)];
  };
  const [x0, y0] = forward(longitude, latitude);
  return {
    global: false,
    coordinate(i, j) {
      const x = x0 + i * iSign * grid.dxM;
      const y = y0 + j * jSign * grid.dyM;
      const r = Math.hypot(x, rho0 - y);
      return [anchor + Math.atan2(x, rho0 - y) / (n * rad),
        (2 * Math.atan((rf / r) ** (1 / n)) - Math.PI / 2) / rad];
    },
    fractional(lon, lat) {
      const [x, y] = forward(lon, lat);
      return [(x - x0) / (iSign * grid.dxM), (y - y0) / (jSign * grid.dyM)];
    },
  };
}

export function storageIndex(grid, i, j) {
  if (grid.jPointsAreConsecutive) {
    const row = grid.alternativeRowScanning && i % 2 ? grid.nj - 1 - j : j;
    return i * grid.nj + row;
  }
  const column = grid.alternativeRowScanning && j % 2 ? grid.ni - 1 - i : i;
  return j * grid.ni + column;
}

export function gridMesh(grid) {
  const geometry = gridGeometry(grid);
  const origin = geometry.coordinate((grid.ni - 1) / 2, (grid.nj - 1) / 2);
  const [originX, originY] = mercator(origin);
  const increment = grid.kind === 'lambert' ? 16 : 8;
  const shape = [];
  const vertex = (i, j) => {
    const [x, y] = mercator(geometry.coordinate(i - 0.5, j - 0.5));
    return [x - originX, y - originY, i, j];
  };
  for (let j = 0; j < grid.nj; j += increment) {
    const south = Math.min(j + increment, grid.nj);
    for (let i = 0; i < grid.ni; i += increment) {
      const east = Math.min(i + increment, grid.ni);
      const a = vertex(i, j);
      const b = vertex(east, j);
      const c = vertex(i, south);
      const d = vertex(east, south);
      shape.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
  }
  return { origin, global: geometry.global, vertices: new Float32Array(shape) };
}

export function sampleGrid(frame, [lon, lat]) {
  const geometry = gridGeometry(frame.grid);
  const [i, j] = geometry.fractional(lon, lat).map(Math.round);
  const { ni, nj } = frame.grid;
  if (j < 0 || j >= nj || !geometry.global && (i < 0 || i >= ni)) return null;
  const column = (i + ni) % ni;
  return { value: frame.values[j * ni + column], coords: geometry.coordinate(column, j) };
}

import { MODEL_PRODUCTS } from './products.js';
import { sampleGrid } from './grid.js';

export function modelSampleText(current, target, compact = false) {
  if (!current) return 'No displayed forecast';
  const product = MODEL_PRODUCTS[current.productKey];
  if (!current.result) return compact ? 'Imagery · values unavailable' : 'IEM imagery · model point values unavailable';
  const sample = sampleGrid(current.result, target);
  if (!sample || !Number.isFinite(sample.value)) return 'No model grid value here';
  const value = sample.value.toFixed(product.digits ?? 1) + ' ' + product.unit;
  if (compact) return value;
  const [lon, lat] = sample.coords;
  const signedLon = ((lon + 540) % 360) - 180;
  return product.label + ': ' + value + '\n' + lat.toFixed(3) + '°, ' + signedLon.toFixed(3) + '° · nearest native grid cell';
}

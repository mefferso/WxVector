import { Map as MapLibreMap, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { RadarLayer } from './layer.js';

setWorkerUrl(new URL(mapWorkerUrl, document.baseURI).href);

const MOSAIC = 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/ridge::USCOMP-N0Q-0/{z}/{x}/{y}.png';
const empty = { type: 'FeatureCollection', features: [] };
const themeUrl = theme => `https://tiles.openfreemap.org/styles/${theme === 'dark' ? 'dark' : 'positron'}`;

export function makePane(id, theme, view, handlers) {
  const map = new MapLibreMap({
    container: id, style: themeUrl(theme), center: view.center, zoom: view.zoom,
    bearing: view.bearing || 0, maxPitch: 0, pitchWithRotate: false, maxZoom: 17,
  });
  const pane = { map, sweep: null, measurement: empty };
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.on('style.load', () => {
    const before = map.getStyle().layers.find(layer => layer.type === 'symbol')?.id;
    map.addSource('mosaic', { type: 'raster', tiles: [MOSAIC], tileSize: 256, maxzoom: 10,
      attribution: 'Radar mosaic: Iowa Environmental Mesonet' });
    map.addLayer({ id: 'mosaic', source: 'mosaic', type: 'raster', paint: {
      'raster-resampling': 'nearest', 'raster-fade-duration': 0,
    } }, before);
    pane.layer = new RadarLayer(pane.opacity);
    pane.layer.setSweep(pane.sweep);
    map.addLayer(pane.layer, before);
    pane.modelLayer = new RadarLayer(pane.modelOpacity ?? pane.opacity, true);
    pane.modelLayer.smooth = Boolean(pane.modelSmooth);
    map.addLayer(pane.modelLayer, before);
    restoreModel(pane);
    if (id === 'map') {
      map.addSource('stations', { type: 'geojson', data: pane.stations || empty });
      map.addLayer({ id: 'stations', type: 'circle', source: 'stations', paint: {
        'circle-radius': ['case', ['get', 'selected'], 7, 4],
        'circle-color': ['case', ['get', 'selected'], '#64d9ff', '#9eb9ce'],
        'circle-opacity': 0.9, 'circle-stroke-color': '#17222c', 'circle-stroke-width': 1.5,
      } });
    }
    map.addSource('measurement', { type: 'geojson', data: pane.measurement });
    map.addLayer({ id: 'measurement-line', type: 'line', source: 'measurement',
      filter: ['==', '$type', 'LineString'], paint: { 'line-color': '#62dcff', 'line-width': 2 } });
    map.addLayer({ id: 'measurement-points', type: 'circle', source: 'measurement',
      filter: ['==', '$type', 'Point'], paint: { 'circle-color': '#ffffff', 'circle-radius': 5,
        'circle-stroke-color': '#173844', 'circle-stroke-width': 1.5 } });
    map.addSource('user-location', { type:'geojson', data:pane.location || empty });
    map.addLayer({ id:'user-location-dot', source:'user-location', type:'circle', paint:{
      'circle-radius':5, 'circle-color':'#64d9ff', 'circle-stroke-color':'#ffffff', 'circle-stroke-width':1.3
    }});
    syncStyle(pane);
  });

  map.on('click', event => {
    if (!handlers.isMeasuring() && handlers.observation?.(pane,event.point)) return;
    const marker = handlers.showStations() && !handlers.isMeasuring() && map.getLayer('stations') &&
      map.queryRenderedFeatures(event.point, { layers: ['stations'] })[0];
    if (marker) handlers.site(marker.properties.id);
    else handlers.click(pane, event.lngLat.toArray());
  });
  map.on('error', event => handlers.error(event));
  map.on('webglcontextlost', () => handlers.error({ error: new Error('Map graphics context lost') }));
  return pane;
}

function syncStyle(pane) {
  const { map } = pane;
  if (map.getLayer('mosaic')) {
    map.setLayoutProperty('mosaic', 'visibility', pane.mosaic ? 'visible' : 'none');
    map.setPaintProperty('mosaic', 'raster-opacity', pane.opacity);
  }
  if (pane.modelLayer && map.getLayer('model-grid')) {
    pane.modelLayer.opacity = pane.modelOpacity ?? pane.opacity;
    if (map.getLayer('model-tiles')) map.setPaintProperty('model-tiles', 'raster-opacity', pane.modelOpacity ?? pane.opacity);
  }
  if (pane.layer && map.getLayer('level2-gates')) {
    pane.layer.opacity = pane.opacity;
    pane.layer.setSweep(pane.sweep);
  }
}

export function displayPane(pane, { sweep, opacity, mosaic }) {
  Object.assign(pane, { sweep, opacity, mosaic });
  syncStyle(pane);
}

export function setStations(pane, stations, selected) {
  pane.stations = { type: 'FeatureCollection', features: stations.map(station => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: station.coordinates },
    properties: { id: station.id, selected: station.id === selected },
  })) };
  pane.map.getSource('stations')?.setData(pane.stations);
}

export function setLocation(pane, coordinates) {
  pane.location = coordinates ? {type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates},properties:{}}]} : empty;
  pane.map.getSource('user-location')?.setData(pane.location);
}

export function setMeasurement(pane, points, line = points) {
  pane.measurement = { type: 'FeatureCollection', features: points.map(coordinates => ({
    type: 'Feature', geometry: { type: 'Point', coordinates },
  })) };
  if (points.length > 1) pane.measurement.features.push({
    type: 'Feature', geometry: { type: 'LineString', coordinates: line },
  });
  pane.map.getSource('measurement')?.setData(pane.measurement);
}

export function setTheme(pane, theme) {
  pane.map.setStyle(themeUrl(theme));
}

export function readView(map) {
  return { center: map.getCenter().toArray(), zoom: map.getZoom(), bearing: map.getBearing() };
}

export function syncMaps(a, b) {
  let syncing = false;
  const update = (from, to) => {
    if (syncing) return;
    syncing = true;
    try {
      to.jumpTo(readView(from));
    } finally {
      syncing = false;
    }
  };
  const first = () => update(a, b);
  const second = () => update(b, a);
  a.on('move', first);
  b.on('move', second);
  return () => {
    a.off('move', first);
    b.off('move', second);
  };
}

export function refreshMosaic(pane) {
  pane.map.getSource('mosaic')?.setTiles([MOSAIC + '?request=' + Math.floor(Date.now() / 300_000)]);
}

function restoreModel(pane) {
  const { map, modelFrame, modelTile } = pane;
  if (!map.getLayer('model-grid')) return;
  pane.modelLayer.setSweep(modelFrame || null);
  if (map.getSource('model-tiles') && pane.activeModelTile !== modelTile) {
    map.removeLayer('model-tiles');
    map.removeSource('model-tiles');
  }
  if (modelTile && !map.getSource('model-tiles')) {
    map.addSource('model-tiles', { type: 'raster', tiles: [modelTile], tileSize: 256, maxzoom: 10, attribution: 'HRRR imagery: Iowa Environmental Mesonet' });
    map.addLayer({ id: 'model-tiles', source: 'model-tiles', type: 'raster', paint: {
      'raster-opacity': pane.modelOpacity ?? pane.opacity, 'raster-resampling': 'nearest', 'raster-fade-duration': 0,
    } }, 'model-grid');
  }
  pane.activeModelTile = modelTile;
}

export function displayModel(pane, modelFrame, modelTile) {
  Object.assign(pane, { modelFrame, modelTile });
  restoreModel(pane);
}

export function setModelAppearance(pane, {opacity, smooth}={}) {
  if (opacity != null) pane.modelOpacity=opacity;
  if (smooth != null) pane.modelSmooth=smooth;
  if (pane.modelLayer) {
    pane.modelLayer.opacity=pane.modelOpacity ?? pane.opacity;
    pane.modelLayer.smooth=Boolean(pane.modelSmooth);
  }
  if (pane.map.getLayer('model-tiles')) pane.map.setPaintProperty('model-tiles','raster-opacity',pane.modelOpacity ?? pane.opacity);
  pane.map.triggerRepaint();
}

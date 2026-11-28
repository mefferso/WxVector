import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldPlan, parseIndex, rangeHeader } from '../models/grib.js';
import { gridGeometry, gridMesh, gridWindow, sampleGrid, storageIndex } from '../models/grid.js';
import { frameKeys, iemTiles, runPrefix } from '../models/source.js';

const init = Date.UTC(2026, 10, 28, 6);

test('RRFS subhourly sequence and IEM forecast minute are mapped to real valid times', () => {
  const prefix = runPrefix('RRFS', init);
  assert.equal(prefix, 'rrfs.20261128/06/rrfs.t06z.2dfld.3km.subh.f');
  assert.deepEqual(frameKeys('RRFS', prefix, [prefix + '004.conus.grib2.idx', prefix + '001.conus.grib2.idx',
    prefix + '001.ak.grib2.idx']), [
    { hour: 0.25, file: prefix + '001.conus.grib2' },
    { hour: 0.5, file: prefix + '001.conus.grib2' },
    { hour: 0.75, file: prefix + '001.conus.grib2' },
    { hour: 1, file: prefix + '001.conus.grib2' },
    { hour: 3.25, file: prefix + '004.conus.grib2' },
    { hour: 3.5, file: prefix + '004.conus.grib2' },
    { hour: 3.75, file: prefix + '004.conus.grib2' },
    { hour: 4, file: prefix + '004.conus.grib2' },
  ]);
  assert.match(iemTiles('REFD', init, 1.25), /REFD-F0075-202611280600/);
});

test('GRIB plans use exact levels, run, lead time, newest precipitation interval, and next distinct offset', () => {
  const rows = parseIndex([
    '1:0:d=2026112806:TMP:2 mb:2 hour fcst:',
    '2:100:d=2026112806:TMP:2 m above ground:2 hour fcst:',
    '3.1:200:d=2026112806:UGRD:10 m above ground:2 hour fcst:',
    '3.2:200:d=2026112806:VGRD:10 m above ground:2 hour fcst:',
    '4:330:d=2026112806:APCP:surface:0-2 hour acc fcst:',
    '5:400:d=2026112806:APCP:surface:1-2 hour acc fcst:',
    '6:500:d=2026112806:REFC:entire atmosphere:2 hour fcst:',
  ].join('\n'));
  assert.equal(fieldPlan(rows, 'temp', init, 2)[0].offset, 100);
  assert.deepEqual(fieldPlan(rows, 'wind', init, 2).map(rangeHeader), ['bytes=200-329', 'bytes=200-329']);
  assert.equal(fieldPlan(rows, 'qpf', init, 2)[0].time, '1-2 hour acc fcst');
  assert.throws(() => fieldPlan(rows, 'qpf', init, 1), /unavailable/);
  assert.throws(() => fieldPlan(rows, 'temp', init - 3_600_000, 2), /unavailable/);
});

test('Lambert grid round trip matches a known HRRR cell near New Orleans', () => {
  const grid = { kind: 'lambert', ni: 1799, nj: 1059, earthRadiusM: 6371229, iScansNegatively: false,
    jScansPositively: true, latitudeOfFirstGridPoint: 21.138123, longitudeOfFirstGridPoint: 237.280472,
    laD: 38.5, loV: 262.5, dxM: 3000, dyM: 3000, latin1: 38.5, latin2: 38.5, projectionCentreFlag: 0 };
  const geometry = gridGeometry(grid);
  const coordinates = geometry.coordinate(1138, 234);
  const [i, j] = geometry.fractional(...coordinates);
  assert.ok(Math.abs(i - 1138) < 1e-8 && Math.abs(j - 234) < 1e-8);
  assert.deepEqual(geometry.fractional(-90.1, 30.3).map(Math.round), [1138, 234]);
  assert.ok(Math.abs(coordinates[1] - 30.3067737833) < 1e-6);
  assert.equal(storageIndex(grid, 1138, 234), 422104);
});

test('global grid samples across the 360° seam and refuses an out of range latitude', () => {
  const grid = { kind: 'latlon', ni: 4, nj: 2, longitudeOfFirstGridPoint: 0, latitudeOfFirstGridPoint: 30,
    iDirectionIncrement: 90, jDirectionIncrement: 20, jScansPositively: false, iScansNegatively: false };
  const frame = { grid, values: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]) };
  assert.equal(sampleGrid(frame, [-90, 12]).value, 7);
  assert.equal(sampleGrid(frame, [-1, 30]).value, 0);
  assert.equal(sampleGrid(frame, [0, 80]), null);
  assert.equal(storageIndex({ ...grid, alternativeRowScanning: true }, 0, 1), 7);
});

test('Southeast window preserves native HRRR coordinates and reduces retained points', () => {
  const grid = { kind:'lambert',ni:1799,nj:1059,earthRadiusM:6371229,iScansNegatively:false,
    jScansPositively:true,latitudeOfFirstGridPoint:21.138123,longitudeOfFirstGridPoint:237.280472,
    laD:38.5,loV:262.5,dxM:3000,dyM:3000,latin1:38.5,latin2:38.5,projectionCentreFlag:0 };
  const window=gridWindow(grid,'se');
  assert.ok(window.width*window.height < grid.ni*grid.nj*0.6);
  const index=(234-window.j0)*window.width+1138-window.i0;
  const values=new Float32Array(window.width*window.height);
  values[index]=56.36;
  assert.ok(Math.abs(sampleGrid({grid,window,values},[-90.1,30.3]).value-56.36)<0.001);
  assert.equal(sampleGrid({grid,window,values},[-120,40]),null);
  const mesh=gridMesh(grid,window);
  assert.ok(mesh.vertices.length<gridMesh(grid).vertices.length);
});
test('Southeast crop of global model retains native cell indexing', () => {
  const grid={kind:'latlon',ni:1440,nj:721,longitudeOfFirstGridPoint:0,latitudeOfFirstGridPoint:90,
    iDirectionIncrement:0.25,jDirectionIncrement:0.25,jScansPositively:false,iScansNegatively:false};
  const window=gridWindow(grid,'se');
  assert.ok(window.width*window.height<20000);
  const [i,j]=gridGeometry(grid).fractional(-90,30).map(Math.round);
  const values=new Float32Array(window.width*window.height);
  values[(j-window.j0)*window.width+i-window.i0]=42;
  assert.equal(sampleGrid({grid,window,values},[-90,30]).value,42);
  assert.equal(sampleGrid({grid,window,values},[10,30]),null);
  assert.equal(gridMesh(grid,window).global,false);
});

test('smaller Gulf and local windows retain native resolution and New Orleans grid values',()=>{
 const grid={kind:'lambert',ni:1799,nj:1059,earthRadiusM:6371229,iScansNegatively:false,jScansPositively:true,latitudeOfFirstGridPoint:21.138123,longitudeOfFirstGridPoint:237.280472,laD:38.5,loV:262.5,dxM:3000,dyM:3000,latin1:38.5,latin2:38.5,projectionCentreFlag:0};
 const se=gridWindow(grid,'se'),gulf=gridWindow(grid,'gulf'),local=gridWindow(grid,'local');
 assert.ok(local.width*local.height<gulf.width*gulf.height&&gulf.width*gulf.height<se.width*se.height);
 for(const window of [gulf,local]){const values=new Float32Array(window.width*window.height);values[(234-window.j0)*window.width+1138-window.i0]=42;assert.equal(sampleGrid({grid,window,values},[-90.1,30.3]).value,42);}
 console.log('HRRR windows',JSON.stringify({se,gulf,local}));
});

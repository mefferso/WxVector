import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modelSampleText } from '../models/sample.js';
const grid={kind:'latlon',ni:2,nj:2,longitudeOfFirstGridPoint:0,latitudeOfFirstGridPoint:30,iDirectionIncrement:1,jDirectionIncrement:1,jScansPositively:false,iScansNegatively:false};
test('center sampling uses native displayed values including zero and missing data',()=>{
  const current={productKey:'temp',result:{grid,values:new Float32Array([0,56.4,NaN,70])}};
  assert.equal(modelSampleText(current,[0,30],true),'0.0 °F');
  assert.equal(modelSampleText(current,[1,30],true),'56.4 °F');
  assert.equal(modelSampleText(current,[0,29],true),'No model grid value here');
  assert.equal(modelSampleText(current,[10,30],true),'No model grid value here');
  assert.match(modelSampleText(current,[1,30]),/nearest native grid cell/);
});
test('center sampling never guesses raster imagery or absent forecast values',()=>{
  assert.equal(modelSampleText(null,[0,30],true),'No displayed forecast');
  assert.equal(modelSampleText({productKey:'iemRef',result:null},[0,30],true),'Imagery · values unavailable');
});

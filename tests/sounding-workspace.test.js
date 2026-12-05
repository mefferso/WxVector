import test from 'node:test';
import assert from 'node:assert/strict';
import {createSoundings} from '../soundings/viewer.js';

test('sounding viewer initializes and binds workspace controls without blocking application startup',()=>{
 const previous=globalThis.document,previousMedia=globalThis.matchMedia;
 globalThis.matchMedia=()=>({matches:false,addEventListener(){}});
 const elements=new Map();
 const get=id=>{if(!elements.has(id))elements.set(id,{value:'',hidden:false,style:{},parentNode:{insertBefore(){}},addEventListener(){},setAttribute(){},replaceChildren(){}});return elements.get(id);};
 globalThis.document={getElementById:get};
 try{
  const viewer=createSoundings({panes:()=>[],read:(_key,fallback)=>fallback,save(){},modelSelection(){throw Error('unexpected selection');}});
  assert.equal(typeof viewer.selectTarget,'function');
  assert.equal(typeof get('sounding-method-airport').onclick,'function');
  assert.equal(typeof get('sounding-open-forecast').onclick,'function');
  viewer.selectTarget([-90.1,30.3]);
  assert.equal(get('sounding-target').textContent,'30.300°, -90.100°');
  assert.equal(get('sounding-open-forecast').disabled,true);
 }finally{globalThis.document=previous;globalThis.matchMedia=previousMedia;}
});

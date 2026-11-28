import test from 'node:test';
import assert from 'node:assert/strict';
import {TOKEN_KEY,validPublicToken,readSynopticToken,saveSynopticToken,removeSynopticToken,testSynopticToken} from '../obs/credentials.js';
const fake='a'.repeat(32);
const storage=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};};
test('local storage accepts public token format, rejects keys and removes credential',()=>{
 const s=storage();
 assert.equal(readSynopticToken(s),'');
 assert.equal(validPublicToken('private-API-key'),false);
 assert.throws(()=>saveSynopticToken('private-API-key',s));
 saveSynopticToken(' '+fake+' ',s);
 assert.equal(s.getItem(TOKEN_KEY),fake);
 assert.equal(readSynopticToken(s),fake);
 removeSynopticToken(s);assert.equal(readSynopticToken(s),'');
});
test('test sends only a single direct HTTPS request for KMSY and does not cache it',async()=>{
 let calls=0;
 const fetcher=async(url,opts)=>{calls++;const u=new URL(url);assert.equal(u.origin,'https://api.synopticdata.com');assert.equal(u.pathname,'/v2/stations/latest');assert.equal(u.searchParams.get('token'),fake);assert.equal(u.searchParams.get('stid'),'KMSY');assert.equal(opts.cache,'no-store');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');return {ok:true,status:200,json:async()=>({SUMMARY:{RESPONSE_CODE:1},STATION:[{STID:'KMSY'}]})};};
 const r=await testSynopticToken(fake,{fetcher});assert.equal(r.ok,true);assert.equal(calls,1);assert.ok(!r.message.includes(fake));
});
test('test rejects unsuccessful summaries and never exposes token in errors',async()=>{
 for(const response of [{ok:false,status:403},{ok:false,status:429},{ok:true,status:200,json:async()=>({SUMMARY:{RESPONSE_CODE:2,RESPONSE_MESSAGE:fake}})},{ok:true,status:200,json:async()=>({SUMMARY:{RESPONSE_CODE:1},STATION:[]})}]){
 const r=await testSynopticToken(fake,{fetcher:async()=>response});assert.equal(r.ok,false);assert.ok(!r.message.includes(fake));
 }
 const r=await testSynopticToken(fake,{fetcher:async()=>{throw new Error(fake);}});assert.equal(r.ok,false);assert.ok(!r.message.includes(fake));
});

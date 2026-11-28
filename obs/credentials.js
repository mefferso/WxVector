// User-entered public data token only. No environment variables or build-time injection.
export const TOKEN_KEY='wx.synoptic.public-token';
export const validPublicToken=value=>typeof value==='string' && /^[a-f0-9]{32}$/i.test(value.trim());
export function readSynopticToken(storage=globalThis.localStorage){
  try {const value=storage.getItem(TOKEN_KEY);return validPublicToken(value)?value.trim():'';} catch{return '';}
}
export function saveSynopticToken(value,storage=globalThis.localStorage){
  if(!validPublicToken(value))throw new Error('Enter a 32-character hexadecimal public token, not a private API key.');
  const token=value.trim();
  storage.setItem(TOKEN_KEY,token);
  if(storage.getItem(TOKEN_KEY)!==token)throw new Error('Token could not be saved.');
}
export function removeSynopticToken(storage=globalThis.localStorage){
  storage.removeItem(TOKEN_KEY);
  if(storage.getItem(TOKEN_KEY)!==null)throw new Error('Token could not be removed.');
}
// Never surface provider response messages or fetch exceptions: either may include a request URL.
export async function testSynopticToken(token,{fetcher=globalThis.fetch,signal}={}){
  if(!validPublicToken(token))return {ok:false,message:'Save a valid public token first.'};
  const url=new URL('https://api.synopticdata.com/v2/stations/latest');
  url.searchParams.set('token',token.trim());
  url.searchParams.set('stid','KMSY');
  url.searchParams.set('vars','air_temp');
  url.searchParams.set('within','120');
  try{
    const response=await fetcher(url.toString(),{signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
    if(response.status===401||response.status===403)return {ok:false,message:'Synoptic denied access. Check token validity, account access and origin restrictions.'};
    if(response.status===429)return {ok:false,message:'Synoptic rate limit reached. Try again later.'};
    if(!response.ok)return {ok:false,message:'Synoptic returned HTTP '+Number(response.status)+'.'};
    const payload=await response.json();
    const code=Number(payload?.SUMMARY?.RESPONSE_CODE);
    if(code===1&&Array.isArray(payload.STATION)&&payload.STATION.some(s=>s.STID==='KMSY'))return {ok:true,message:'Connected successfully. KMSY observation received.'};
    if(code===2)return {ok:false,message:'Synoptic returned no recent KMSY observations. Token access not fully verified; try again later.'};
    return {ok:false,message:'Synoptic did not return a successful observation response. Check token and account access.'};
  }catch{return {ok:false,message:signal?.aborted?'Test canceled or timed out.':'Connection failed. Check your network and Synoptic browser access.'};}
}

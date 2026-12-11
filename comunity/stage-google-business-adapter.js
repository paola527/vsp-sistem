'use strict';
const {randomBytes,createHash}=require('node:crypto');
const scope='https://www.googleapis.com/auth/business.manage';
const callback='https://vsp-sistem-bridge-stage.onrender.com/api/comunity/networks/google/callback';
function configuration(env=process.env){return env.VSP_GOOGLE_BUSINESS_CLIENT_ID&&env.VSP_GOOGLE_BUSINESS_CLIENT_SECRET?{clientId:env.VSP_GOOGLE_BUSINESS_CLIENT_ID,clientSecret:env.VSP_GOOGLE_BUSINESS_CLIENT_SECRET}:null}
function begin(config){
 if(!config)throw Error('GOOGLE_NOT_CONFIGURED');
 const state=randomBytes(32).toString('base64url'),verifier=randomBytes(32).toString('base64url');
 const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 u.search=new URLSearchParams({client_id:config.clientId,redirect_uri:callback,response_type:'code',scope,access_type:'offline',prompt:'consent',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();
 return {url:u.toString(),state,verifier};
}
async function token(config,params,request=fetch){
 if(!config)throw Error('GOOGLE_NOT_CONFIGURED');
 const r=await request('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,...params}),redirect:'error',signal:AbortSignal.timeout(10000)});
 const b=await r.json();
 if(!r.ok)throw Error(b.error==='invalid_grant'?'GOOGLE_GRANT_INVALID':'GOOGLE_TOKEN_UNAVAILABLE');
 const permissions=b.scope?String(b.scope).split(/\s+/):null;
 if(permissions&&!permissions.includes(scope))throw Error('GOOGLE_SCOPE_MISSING');
 if(typeof b.access_token!=='string'||!b.access_token||String(b.token_type).toLowerCase()!=='bearer'||!Number.isFinite(b.expires_in)||b.expires_in<=0)throw Error('GOOGLE_INVALID_TOKEN_RESPONSE');
 return {accessToken:b.access_token,refreshToken:typeof b.refresh_token==='string'?b.refresh_token:null,expiresIn:b.expires_in,permissions};
}
const exchange=(c,code,verifier,r)=>token(c,{code,code_verifier:verifier,redirect_uri:callback,grant_type:'authorization_code'},r);
const refresh=(c,t,r)=>token(c,{refresh_token:t,grant_type:'refresh_token'},r);
async function discover(accessToken,request=fetch){
 if(typeof accessToken!=='string'||!accessToken)throw Error('GOOGLE_TOKEN_MISSING');
 const signal=AbortSignal.timeout(10000);
 const read=async u=>{
  const r=await request(u.toString(),{headers:{Authorization:'Bearer '+accessToken},redirect:'error',signal});
  if(!r.ok)throw Error(r.status===401?'GOOGLE_TOKEN_INVALID':r.status===403?'GOOGLE_PERMISSION_OR_QUOTA':'GOOGLE_DISCOVERY_UNAVAILABLE');
  return r.json();
 };
 async function collect(url,field,params,accept){
  const seen=new Set();let next='';
  for(let page=0;page<20;page++){
   const u=new URL(url);u.search=new URLSearchParams({...params,...(next?{pageToken:next}:{})}).toString();
   const b=await read(u),items=b[field]??[];
   if(!Array.isArray(items))throw Error('GOOGLE_INVALID_DISCOVERY');
   for(const item of items)accept(item);
   next=b.nextPageToken||'';if(!next)return;
   if(typeof next!=='string'||seen.has(next))throw Error('GOOGLE_PAGINATION_INVALID');seen.add(next);
  }
  throw Error('GOOGLE_PAGINATION_LIMIT');
 }
 // Enumerate actual authorized account resources before querying their locations.
 const parents=new Set(),locations=new Map();
 await collect('https://mybusinessaccountmanagement.googleapis.com/v1/accounts','accounts',{pageSize:'20'},a=>{
  if(typeof a.name!=='string'||!/^accounts\/[0-9]+$/.test(a.name))throw Error('GOOGLE_INVALID_ACCOUNT');
  parents.add(a.name);
 });
 for(const parent of parents){
  await collect('https://mybusinessbusinessinformation.googleapis.com/v1/'+parent+'/locations','locations',{readMask:'name,title',pageSize:'100'},x=>{
   if(typeof x.name!=='string'||!/^locations\/[0-9]+$/.test(x.name)||typeof x.title!=='string'||!x.title.trim())throw Error('GOOGLE_INVALID_LOCATION');
   locations.set(x.name,{accountId:x.name,name:x.title});
  });
 }
 return [...locations.values()];
}
module.exports={configuration,begin,exchange,refresh,discover,scope,callback};

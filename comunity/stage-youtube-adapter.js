'use strict';
const {randomBytes,createHash}=require('node:crypto');
const scope='https://www.googleapis.com/auth/youtube.readonly';
const uploadScope='https://www.googleapis.com/auth/youtube.upload';
const callback='https://vsp-sistem-bridge-stage.onrender.com/api/comunity/networks/youtube/callback';
function configuration(env=process.env){
  return env.VSP_YOUTUBE_CLIENT_ID&&env.VSP_YOUTUBE_CLIENT_SECRET?{clientId:env.VSP_YOUTUBE_CLIENT_ID,clientSecret:env.VSP_YOUTUBE_CLIENT_SECRET,...(env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'&&env.VSP_YOUTUBE_POSTING_MODE==='stage'?{requestUpload:true}:{})}:null;
}
function begin(config){
  if(!config)throw Error('YOUTUBE_NOT_CONFIGURED');
  const state=randomBytes(32).toString('base64url'),verifier=randomBytes(32).toString('base64url');
  const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search=new URLSearchParams({client_id:config.clientId,redirect_uri:callback,response_type:'code',scope:config.requestUpload?scope+' '+uploadScope:scope,access_type:'offline',prompt:'consent',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();
  return {url:u.toString(),state,verifier};
}
async function tokenRequest(config,params,request=fetch){
  if(!config)throw Error('YOUTUBE_NOT_CONFIGURED');
  const r=await request('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,...params}),redirect:'error',signal:AbortSignal.timeout(10000)});
  const b=await r.json();
  if(!r.ok&&b?.error==='invalid_client')throw Error('YOUTUBE_CLIENT_REJECTED');
  if(!r.ok)throw Error(b.error==='invalid_grant'?'YOUTUBE_GRANT_INVALID':'YOUTUBE_TOKEN_UNAVAILABLE');
  if(typeof b.access_token!=='string'||!b.access_token||String(b.token_type).toLowerCase()!=='bearer'||!Number.isFinite(b.expires_in)||b.expires_in<=0)throw Error('YOUTUBE_INVALID_TOKEN_RESPONSE');
  if(b.scope&&!String(b.scope).split(/\s+/).includes(scope))throw Error('YOUTUBE_SCOPE_MISSING');
  return {accessToken:b.access_token,refreshToken:typeof b.refresh_token==='string'?b.refresh_token:null,expiresIn:b.expires_in,permissions:b.scope?String(b.scope).split(/\s+/):null};
}
function exchange(config,code,verifier,request){
  return tokenRequest(config,{code,code_verifier:verifier,redirect_uri:callback,grant_type:'authorization_code'},request);
}
function refresh(config,refreshToken,request){
  return tokenRequest(config,{refresh_token:refreshToken,grant_type:'refresh_token'},request);
}
async function discover(accessToken,request=fetch){
  if(typeof accessToken!=='string'||!accessToken)throw Error('YOUTUBE_TOKEN_MISSING');
  const accounts=new Map(),seen=new Set();let next='';
  for(let page=0;page<20;page++){
    const u=new URL('https://youtube.googleapis.com/youtube/v3/channels');
    u.search=new URLSearchParams({part:'id,snippet',mine:'true',maxResults:'50',...(next?{pageToken:next}:{})}).toString();
    const r=await request(u.toString(),{headers:{Authorization:'Bearer '+accessToken},redirect:'error',signal:AbortSignal.timeout(10000)});
    if(r.status===403){
      let body;try{body=await r.json?.()}catch{body=null}
      const reason=body?.error?.errors?.[0]?.reason;
      if(reason==='accessNotConfigured'||body?.error?.details?.some?.(d=>d.reason==='SERVICE_DISABLED'))throw Error('YOUTUBE_API_DISABLED');
      if(['quotaExceeded','dailyLimitExceeded'].includes(reason))throw Error('YOUTUBE_QUOTA_EXCEEDED');
    }
    if(!r.ok)throw Error(r.status===401?'YOUTUBE_TOKEN_INVALID':r.status===403?'YOUTUBE_PERMISSION_OR_QUOTA':'YOUTUBE_DISCOVERY_UNAVAILABLE');
    const b=await r.json();if(!Array.isArray(b.items))throw Error('YOUTUBE_INVALID_DISCOVERY');
    for(const x of b.items){
      if(typeof x.id!=='string'||!/^UC[A-Za-z0-9_-]{22}$/.test(x.id)||typeof x.snippet?.title!=='string')throw Error('YOUTUBE_INVALID_CHANNEL');
      accounts.set(x.id,{accountId:x.id,name:x.snippet.title});
    }
    next=b.nextPageToken||'';if(!next)return [...accounts.values()];
    if(typeof next!=='string'||seen.has(next))throw Error('YOUTUBE_PAGINATION_INVALID');seen.add(next);
  }
  throw Error('YOUTUBE_PAGINATION_LIMIT');
}
async function discoverTarget(accessToken,target,request=fetch){
 const accounts=await discover(accessToken,request);
 if(target.kind==='id')return accounts.filter(a=>a.accountId===target.value);
 const u=new URL('https://youtube.googleapis.com/youtube/v3/channels');
 u.search=new URLSearchParams({part:'id',[target.kind==='legacy'?'forUsername':'forHandle']:target.value}).toString();
 const r=await request(u.toString(),{headers:{Authorization:'Bearer '+accessToken},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('ACCOUNT_LINK_MISMATCH');
 const b=await r.json();
 if(!Array.isArray(b.items)||b.items.length!==1)throw Error('ACCOUNT_LINK_MISMATCH');
 return accounts.filter(a=>a.accountId===b.items[0].id);
}
module.exports={configuration,begin,exchange,refresh,discover,discoverTarget,scope,callback};

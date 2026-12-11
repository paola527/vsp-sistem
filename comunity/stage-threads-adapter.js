'use strict';
const {randomBytes}=require('node:crypto');
const scope='threads_basic';
const callback='https://vsp-sistem-bridge-stage.onrender.com/api/comunity/networks/threads/callback';
const refreshBeforeMs=7*24*60*60*1000;
const requiresUnexpiredToken=true;
const graph='https://graph.threads.com';
function configuration(env=process.env){
 const clientId=env.VSP_THREADS_CLIENT_ID,clientSecret=env.VSP_THREADS_CLIENT_SECRET;
 return clientId&&clientSecret?{clientId,clientSecret}:null;
}
function begin(c){
 if(!c)throw Error('THREADS_NOT_CONFIGURED');
 const state=randomBytes(32).toString('base64url'),verifier=randomBytes(32).toString('base64url');
 const u=new URL('https://threads.com/oauth/authorize');
 u.search=new URLSearchParams({client_id:c.clientId,redirect_uri:callback,response_type:'code',scope,state}).toString();
 return {url:u.toString(),state,verifier};
}
async function call(path,params,method,request){
 try{
  const u=new URL(graph+path),init={method,redirect:'error',signal:AbortSignal.timeout(10000)};
  if(method==='POST'){init.headers={'Content-Type':'application/x-www-form-urlencoded'};init.body=new URLSearchParams(params);}
  else u.search=new URLSearchParams(params).toString();
  const r=await request(u.toString(),init),b=await r.json();
  if(r.status===401||b?.error?.code===190)throw Error('THREADS_TOKEN_INVALID');
  if(!r.ok||b?.error)throw Error(r.status===403?'THREADS_PERMISSION_OR_QUOTA':'THREADS_REQUEST_UNAVAILABLE');
  return b;
 }catch(e){if(['THREADS_TOKEN_INVALID','THREADS_PERMISSION_OR_QUOTA','THREADS_REQUEST_UNAVAILABLE'].includes(e?.message))throw Error(e.message);throw Error('THREADS_REQUEST_UNAVAILABLE');}
}
function longToken(b){
 if(typeof b?.access_token!=='string'||!b.access_token||String(b.token_type).toLowerCase()!=='bearer'||!Number.isFinite(b.expires_in)||b.expires_in<=0)throw Error('THREADS_INVALID_TOKEN_RESPONSE');
 // Threads refreshes the long-lived access token itself, not a separate refresh token.
 return {accessToken:b.access_token,refreshToken:b.access_token,expiresIn:b.expires_in,permissions:null};
}
async function exchange(c,code,_verifier,request=fetch){
 if(!c)throw Error('THREADS_NOT_CONFIGURED');
 const b=await call('/oauth/access_token',{client_id:c.clientId,client_secret:c.clientSecret,grant_type:'authorization_code',redirect_uri:callback,code},'POST',request);
 if(typeof b?.access_token!=='string'||!b.access_token)throw Error('THREADS_INVALID_TOKEN_RESPONSE');
 return longToken(await call('/access_token',{grant_type:'th_exchange_token',client_secret:c.clientSecret,access_token:b.access_token},'GET',request));
}
async function refresh(c,token,request=fetch){
 if(!c||typeof token!=='string'||!token)throw Error('THREADS_TOKEN_MISSING');
 return longToken(await call('/refresh_access_token',{grant_type:'th_refresh_token',access_token:token},'GET',request));
}
async function discover(token,request=fetch){
 if(typeof token!=='string'||!token)throw Error('THREADS_TOKEN_MISSING');
 const b=await call('/v1.0/me',{fields:'id,username',access_token:token},'GET',request);
 if(typeof b?.id!=='string'||!/^\d{1,32}$/.test(b.id)||typeof b.username!=='string'||!b.username.trim())throw Error('THREADS_INVALID_ACCOUNT');
 return [{accountId:b.id,name:b.username}];
}
module.exports={configuration,begin,exchange,refresh,discover,scope,callback,refreshBeforeMs,requiresUnexpiredToken};

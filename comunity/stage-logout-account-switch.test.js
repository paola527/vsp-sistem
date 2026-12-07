'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {attachUnifiedStage}=require('../vsp-stage-unified-wiring');
test('ESPN logout clears cookie, revokes Floot session and allows a different login',async()=>{
 const oldFetch=global.fetch,oldSecret=process.env.VSP_SOCIAL_BRIDGE_SECRET;
 process.env.VSP_SOCIAL_BRIDGE_SECRET='test-bridge-secret-with-at-least-32-bytes';
 const revoked=new Set();const calls=[];let server;
 try {
  global.fetch=async(url,init)=>{
   assert.match(String(url),/\.sandbox\.floot\.app\/_api\/comunity\/stage-auth/);
   const payload=JSON.parse(init.body);calls.push(payload);
   const session=payload.session;
   if(payload.operation==='login'){
    return {status:200,json:async()=>({ok:true,session:'floot_built_app_session='+ (payload.email.startsWith('one')?'one_token':'two_token')})};
   }
   if(payload.operation==='overview'){
    if(revoked.has(session))return {status:401,json:async()=>({ok:false})};
    return {status:200,json:async()=>({ok:true,role:'tenant',roleAuthority:'floot',tenants:[{id:session.includes('one_token')?'21':'22',name:'Allowed tenant',brands:[],pages:[],creations:[]}]})};
   }
   if(payload.operation==='logout'){
    revoked.add(session);return {status:200,json:async()=>({ok:true})};
   }
   return {status:400,json:async()=>({ok:false})};
  };
  const app=express();app.use(express.json());attachUnifiedStage({app,pool:{query:async()=>({rows:[]})}});
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  const request=async(method,path,body,cookie)=>{
   const headers={'content-type':'application/json'};if(cookie)headers.cookie=cookie;
   const r=await oldFetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
   return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')};
  };
  const first=await request('POST','/api/comunity/login',{email:'one@domain.mx',password:'secret12'});
  assert.equal(first.status,200);
  const firstCookie=first.cookie.split(';')[0];
  assert.equal((await request('GET','/api/comunity/tenants',undefined,firstCookie)).status,200);
  const end=await request('POST','/api/comunity/logout',{},firstCookie);
  assert.equal(end.status,200);assert.equal(end.data.ok,true);
  assert.match(end.cookie,/vsp_stage_session=/);assert.match(end.cookie,/Max-Age=0|Expires=/i);
  assert.equal(revoked.size,1);
  assert.equal((await request('GET','/api/comunity/tenants',undefined,firstCookie)).status,401);
  const again=await request('POST','/api/comunity/logout',{},undefined);
  assert.equal(again.status,200);assert.equal(again.data.alreadyLoggedOut,true);
  const second=await request('POST','/api/comunity/login',{email:'two@domain.mx',password:'secret12'});
  assert.equal(second.status,200);
  const secondCookie=second.cookie.split(';')[0];
  assert.notEqual(secondCookie,firstCookie);
  const secondTenants=await request('GET','/api/comunity/tenants',undefined,secondCookie);
  assert.equal(secondTenants.status,200);assert.equal(secondTenants.data.tenants[0].id,'22');
  console.log('ESPN logout: revoked, cookie expired, 401 on old session, 200 new account; PASS (Floot mocked)');
 } finally {
  if(server)await new Promise(r=>server.close(r));global.fetch=oldFetch;
  if(oldSecret===undefined)delete process.env.VSP_SOCIAL_BRIDGE_SECRET;else process.env.VSP_SOCIAL_BRIDGE_SECRET=oldSecret;
 }
});

'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {attachUnifiedStage}=require('../vsp-stage-unified-wiring');

test('ESPN P01/P06 registration, tenant-scoped Instagram, Meta OAuth authorization',async()=>{
 const oldFetch=global.fetch;
 const oldEnv={VSP_SOCIAL_BRIDGE_SECRET:process.env.VSP_SOCIAL_BRIDGE_SECRET,META_APP_ID:process.env.META_APP_ID,META_APP_SECRET:process.env.META_APP_SECRET,META_REDIRECT_URI:process.env.META_REDIRECT_URI};
 Object.assign(process.env,{VSP_SOCIAL_BRIDGE_SECRET:'test-bridge-secret-32-characters-long',META_APP_ID:'test-id',META_APP_SECRET:'test-app-secret',META_REDIRECT_URI:'https://vsp-sistem-bridge-stage.onrender.com/api/meta/callback'});
 const ops=[];
 const pool={async query(sql){return {rows:[]}}};
 const app=express();app.use(express.json());
 let server;
 try{
  global.fetch=async(url,init={})=>{
   const host=String(url);
   assert.match(host,/\.sandbox\.floot\.app\/_api\/comunity\/stage-auth$/);
   const b=JSON.parse(init.body);ops.push(b);
   if(b.operation==='register'){
     if(b.email==='existing@real.test')return {status:409,async json(){return {ok:false,code:'EMAIL_ALREADY_REGISTERED'}}};
     return {status:200,async json(){return {ok:true,session:'floot_built_app_session=member_token',tenantId:'55'}}};
   }
   if(b.operation==='overview')return {status:200,async json(){return {ok:true,role:'tenant',roleAuthority:'floot',tenants:[{
    id:'55',name:'New tenant',maxBrands:1,credits:0,
    brands:[{id:'77',name:'New tenant'}],pages:[],creations:[]
   }]}}};
   if(b.operation==='instagram_list')return {status:200,async json(){return {ok:true,instagram:[{ig_user_id:'12345',ig_username:'verified_ig',fb_page_id:'222',brand_id:'77'}]}}};
   if(b.operation==='health')return {status:200,async json(){return {ok:true}}};
   return {status:400,async json(){return {ok:false}}};
  };
  attachUnifiedStage({app,pool,geminiApiKey:''});
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  async function request(method,path,body,cookie){
    const headers={};if(body!==undefined)headers['Content-Type']='application/json';
    if(cookie)headers.Cookie=cookie;
    const r=await oldFetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,headers:r.headers,data:await r.json()};
  }
  const good={email:'new@business.mx',password:'superlongpassword',name:'New tenant'};
  assert.equal((await request('POST','/api/comunity/register',{...good,email:'a@example.test'})).status,400,'QA namespace forbidden');
  assert.equal((await request('POST','/api/comunity/register',{...good,password:'short'})).status,400);
  assert.equal((await request('POST','/api/comunity/register',{...good,email:'existing@real.test'})).status,409);
  const created=await request('POST','/api/comunity/register',good);
  assert.equal(created.status,201);
  assert.equal(created.data.tenantId,'55');
  const cookie=created.headers.get('set-cookie').split(';')[0];
  assert.match(cookie,/^vsp_stage_session=/);
  assert.match(created.headers.get('set-cookie'),/HttpOnly/i);
  assert.match(created.headers.get('set-cookie'),/Secure/i);
  const unauth=await request('GET','/api/comunity/tenants/55/instagram');
  assert.equal(unauth.status,401);
  const own=await request('GET','/api/comunity/tenants/55/instagram',undefined,cookie);
  assert.equal(own.status,200);
  assert.equal(own.data.instagram[0].ig_username,'verified_ig');
  assert.equal((await request('GET','/api/comunity/tenants/999/instagram',undefined,cookie)).status,403);
  assert.equal((await request('POST','/api/comunity/tenants/55/meta/connect',{brandId:'999'},cookie)).status,403);
  assert.equal((await request('POST','/api/comunity/tenants/999/meta/connect',{brandId:'77'},cookie)).status,403);
  assert.equal((await request('POST','/api/comunity/tenants/55/meta-pages/bridge',{fbPageId:'999',pageName:'fake',pageAccessToken:'fake'},cookie)).status,503,'legacy manual route not wired');
  assert.ok(ops.some(x=>x.operation==='register'));
  assert.ok(ops.some(x=>x.operation==='instagram_list'&&x.tenantId==='55'));
 }finally{
  if(server)await new Promise(r=>server.close(r));
  global.fetch=oldFetch;
  for(const [k,v] of Object.entries(oldEnv))if(v===undefined)delete process.env[k];else process.env[k]=v;
 }
});

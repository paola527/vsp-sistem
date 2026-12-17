'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createStageApp}=require('../vsp-stage-entrypoint');
const origin='https://vsp-sistem-bridge-stage.onrender.com';

test('CP16 subscription and flyer decisions stay on Render even when storage is offline',async t=>{
 const old=process.env.VSP_SOCIAL_BRIDGE_SECRET,request=global.fetch;
 process.env.VSP_SOCIAL_BRIDGE_SECRET='temporary-secret-for-offline-unit-tests';
 const app=createStageApp();
 const pool=app.locals.vspQaPool;
 app.locals.vspQaPool=null;
 const server=app.listen(0,'127.0.0.1');
 t.after(async()=>{global.fetch=request;server.close();await pool?.end();
  if(old===undefined)delete process.env.VSP_SOCIAL_BRIDGE_SECRET;else process.env.VSP_SOCIAL_BRIDGE_SECRET=old});
 await new Promise(r=>server.once('listening',r));
 let role='owner';const calls=[];
 global.fetch=async(url,options)=>{
  const {operation}=JSON.parse(options.body);calls.push(operation);
  if(operation!=='overview')return Response.json({ok:false},{status:409});
  return Response.json({ok:true,tenants:[{id:'1',role,brands:[{id:'5'}]}]});
 };
 const base='http://127.0.0.1:'+server.address().port+'/api/comunity/tenants/1/';
 const post=(path,body,from=origin)=>request(base+path,{method:'POST',body:JSON.stringify(body),
  headers:{'content-type':'application/json',origin:from,cookie:'vsp_stage_session=comunity.floot_built_app_session=fixture.jwt.sig'}});
 const status={capacity:10,action:'status'};
 const create={brandId:'5',requestId:require('node:crypto').randomUUID(),idea:'Café',aspectRatio:'1:1',quota:{remaining:99}};
 assert.equal((await post('cp16/subscription',status)).status,503);
 assert.equal((await post('creative/flyer',create)).status,503);
 assert.equal((await post('cp16/subscription',status,'https://invalid.example')).status,403);
 role='admin';
 assert.equal((await post('cp16/subscription',status)).status,403);
 role='member';
 assert.equal((await post('creative/flyer',create)).status,403);
 assert.deepEqual(calls,Array(5).fill('overview'));
});

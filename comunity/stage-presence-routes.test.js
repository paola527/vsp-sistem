'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createStageApp}=require('../vsp-stage-entrypoint');

test('Creator routes precede the tenant fallback and keep session, origin and tenant checks',async t=>{
  const request=global.fetch;
  const env={...process.env};
  Object.assign(process.env,{META_APP_ID:'123',META_APP_SECRET:'fixture',VSP_SOCIAL_BRIDGE_SECRET:'a'.repeat(48),META_REDIRECT_URI:'https://vsp-sistem-bridge-stage.onrender.com/api/meta/callback'});
  delete process.env.DATABASE_URL;
  global.fetch=async(url,init)=>{
    assert.ok(String(url).includes('.sandbox.floot.app'));
    const payload=JSON.parse(init.body);
    if(payload.operation==='overview')return Response.json({ok:true,tenants:[{id:'3',brands:[{id:'5'}]}]});
    return Response.json({ok:false},{status:403});
  };
  const app=createStageApp();
  const queries=[];
  app.locals.vspQaPool={async query(sql,params){queries.push({sql,params});return {rows:[]};}};
  const server=app.listen(0,'127.0.0.1');
  t.after(async()=>{global.fetch=request;process.env=env;await new Promise(r=>server.close(r));});
  await new Promise(r=>server.once('listening',r));
  const endpoint='http://127.0.0.1:'+server.address().port+'/api/comunity/tenants/';
  function call(route,method='GET',tenant='3',session='comunity',origin){
    return request(endpoint+tenant+'/meta-presence/'+route,{method,headers:{
      ...(session?{Authorization:'Bearer '+session+'.floot_built_app_session=fixture'}:{}),
      ...(origin?{Origin:origin}:{}),'Content-Type':'application/json'},body:method==='POST'?'{}':undefined});
  }
  assert.equal((await call('readiness','GET','3','')).status,401);
  assert.equal((await call('readiness','GET','4')).status,403);
  const own=await call('readiness');
  assert.equal(own.status,200);
  const body=await own.json();
  assert.equal(body.code,'CREATOR_CONSENT_REQUIRED');
  assert.equal(body.canCreate,false);
  assert.equal(body.permissions.pages_show_list.granted,null);
  assert.equal((await call('readiness','GET','3','qa')).status,403);
  assert.equal((await call('revoke','POST','3','comunity','https://other.invalid')).status,403);
  assert.equal((await call('revoke','POST')).status,200);
  assert.ok(queries.some(({sql,params})=>/DELETE FROM vsp_stage_meta_presence_grants/.test(sql)&&params?.[0]==='3'&&params[1]?.length===64));
  for(const action of ['categories','prepare','create']){
    assert.equal((await call(action,'POST','3','')).status,401);
    assert.equal((await call(action,'POST','4')).status,403);
    assert.equal((await call(action,'POST','3','qa')).status,403);
  }
  assert.equal((await call('unregistered')).status,503);
});

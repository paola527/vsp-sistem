'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {Pool}=require('pg');
const {randomUUID}=require('node:crypto');
const {createStageCalendarRouter}=require('./stage-calendar');
const url=process.env.DATABASE_URL;
const isolated=process.env.GITHUB_ACTIONS==='true' && process.env.NODE_ENV==='test' && url==='postgresql://comunity_test:local_ephemeral_ci_only@127.0.0.1:5432/comunity_test';
test('PostgreSQL 16 calendar: migration, 40 concurrent retries, conflicts, isolation, restart and failure recovery',async()=>{
 assert.ok(isolated,'This suite may run only against the ephemeral GitHub CI database');
 const schema='calendar_ci_'+randomUUID().replace(/-/g,'');
 const admin=new Pool({connectionString:url});
 let pool,server,base;
 const tenants=['alpha','beta'].map(id=>({id,brands:[{id:'brand',name:'Fixture'}]}));
 async function stop(){if(server){await new Promise(r=>server.close(r));server=null;}if(pool){await pool.end();pool=null;}}
 async function start(failFirst=false){
  pool=new Pool({connectionString:url,options:'-c search_path='+schema,max:12});
  const adapter={query:async(q,args)=>{if(failFirst&&/INSERT INTO vsp_stage_calendar/.test(q)){failFirst=false;throw Error('injected pre-write outage');}return pool.query(q,args);}};
  const app=express();app.use(express.json());
  app.use('/tenants/:tenantId/calendar',(req,res,next)=>{
   const t=tenants.find(t=>t.id===req.headers['x-ci-identity']);
   if(!t)return res.status(401).json({ok:false});
   req.vspSession={source:'comunity',tenants:[t]};next();
  },createStageCalendarRouter(adapter));
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port;
 }
 async function req(tenant,method,body,identity=tenant){
  const r=await fetch(base+'/tenants/'+tenant+'/calendar',{method,headers:{'content-type':'application/json','x-ci-identity':identity},body:body?JSON.stringify(body):undefined});
  return {status:r.status,data:await r.json()};
 }
 const payload={requestId:randomUUID(),title:'CI only',brandId:'brand',network:'Instagram',scheduledAt:null,conversions:1,cost:12.34,income:50};
 try{
  await admin.query('CREATE SCHEMA '+schema);
  await start();
  assert.equal((await req('alpha','GET',null,'')).status,401);
  assert.equal((await req('beta','POST',payload,'alpha')).status,403);
  const out=await Promise.all(Array.from({length:40},()=>req('alpha','POST',payload)));
  assert.equal(out.filter(x=>x.status===201).length,1);
  assert.equal(out.filter(x=>x.status===200&&x.data.replayed).length,39);
  assert.ok(out.every(x=>x.data.id===payload.requestId));
  assert.equal((await req('alpha','POST',{...payload,title:'conflict'})).status,409);
  assert.equal((await req('beta','POST',payload)).status,201);
  assert.equal((await req('alpha','GET')).data.rows.length,1);
  assert.equal((await req('beta','GET')).data.rows.length,1);
  assert.equal((await req('beta','GET',null,'alpha')).status,403);
  await stop();await start(true);
  const fresh={...payload,requestId:randomUUID()};
  assert.equal((await req('alpha','POST',fresh)).status,503);
  assert.equal((await req('alpha','GET')).data.rows.length,1);
  assert.equal((await req('alpha','POST',payload)).status,200);
  assert.equal((await req('alpha','POST',fresh)).status,201);
  await stop();await start();
  assert.equal((await req('alpha','GET')).data.rows.length,2);
  assert.equal((await req('beta','GET')).data.rows.length,1);
  assert.equal((await req('alpha','POST',fresh)).status,200);
  const rows=await pool.query('SELECT tenant_id,count(*)::int n FROM vsp_stage_calendar GROUP BY tenant_id ORDER BY tenant_id');
  assert.deepEqual(rows.rows,[{tenant_id:'alpha',n:2},{tenant_id:'beta',n:1}]);
  console.log('CI PostgreSQL: 40 concurrent HTTP requests, exactly one insert, 39 replays; 409 conflict; 403 cross-tenant; 503 injected failure and safe retry; persistent after two server/pool recreations.');
 }finally{await stop();await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await admin.end();}
});

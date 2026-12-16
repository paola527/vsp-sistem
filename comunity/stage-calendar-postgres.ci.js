'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {Pool}=require('pg');
const {randomUUID}=require('node:crypto');
const {createStageCalendarRouter}=require('./stage-calendar');
const url=process.env.DATABASE_URL;
const isolated=process.env.GITHUB_ACTIONS==='true' && process.env.NODE_ENV==='test' && url==='postgresql://comunity_test:local_ephemeral_ci_only@127.0.0.1:5432/comunity_test';
const stage=process.env.VSP_STAGE_CALENDAR_PROBE==='espn-20261210-b2' && process.env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag' && process.env.NODE_ENV==='test' && !!url && !isolated;
const expectedDb=stage?'vsp_sistem_comunity_db':'comunity_test';
const poolConfig={connectionString:url,connectionTimeoutMillis:5000,statement_timeout:10000,...(stage?{ssl:{rejectUnauthorized:false}}:{})};
test('PostgreSQL 16 calendar: migration, 40 concurrent retries, conflicts, isolation, restart and failure recovery',async()=>{
 assert.ok(isolated||stage,'This suite requires ephemeral CI or explicitly enabled Render STAGE');
 const schema='calendar_ci_'+randomUUID().replace(/-/g,'');
 const admin=new Pool({...poolConfig,max:1});
 let created=false;
 let pool,server,base;
 const tenants=['alpha','beta'].map(id=>({id,brands:[{id:'brand',name:'Fixture'}]}));
 async function stop(){if(server){await new Promise(r=>server.close(r));server=null;}if(pool){await pool.end();pool=null;}}
 async function start(failFirst=false){
  pool=new Pool({...poolConfig,options:'-c search_path='+schema,max:stage?4:12});
  const safeQuery=async(q,args)=>{const c=await pool.connect();try{const check=await c.query('SELECT current_database() db,current_schema() schema');assert.equal(check.rows[0].db,expectedDb);assert.equal(check.rows[0].schema,schema);return await c.query(q,args);}finally{c.release();}};
  const adapter={query:async(q,args)=>{if(failFirst&&/INSERT INTO vsp_stage_calendar/.test(q)){failFirst=false;throw Error('injected pre-write outage');}return safeQuery(q,args);}};
  const app=express();app.use(express.json());
  app.use('/tenants/:tenantId/calendar',(req,res,next)=>{
   const t=tenants.find(t=>t.id===req.headers['x-ci-identity']);
   if(!t)return res.status(401).json({ok:false});
   req.vspSession={source:'comunity',tenants:[t]};next();
  },createStageCalendarRouter(adapter));
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port;
 }
 async function req(tenant,method,body,identity=tenant){
  const r=await fetch(base+'/tenants/'+tenant+'/calendar',{method,headers:{'content-type':'application/json','x-ci-identity':identity},signal:AbortSignal.timeout(30000),body:body?JSON.stringify(body):undefined});
  return {status:r.status,data:await r.json()};
 }
 const payload={requestId:randomUUID(),title:'CI only',brandId:'brand',network:'Instagram',scheduledAt:null,conversions:1,cost:12.34,income:50};
 try{
  const identity=await admin.query('SELECT current_database() db, current_setting(\'server_version_num\')::int version');
  assert.equal(identity.rows[0].db,expectedDb);
  assert.ok(identity.rows[0].version>=160000&&identity.rows[0].version<170000);
  await admin.query('CREATE SCHEMA '+schema);created=true;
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
 }finally{try{await stop();if(created){await admin.query('DROP SCHEMA '+schema+' CASCADE');const check=await admin.query('SELECT 1 FROM pg_namespace WHERE nspname=$1',[schema]);assert.equal(check.rowCount,0);console.log('CALENDAR_PROBE_SCHEMA_CLEAN');}}finally{await admin.end();}}
});


// Network persistence regression: CI only, no provider calls or real user data.
test('STAGE network grants: isolated PostgreSQL concurrency, tenant binding, rollback and persistence',async(t)=>{
 if(!isolated){t.skip('Network suite is restricted to ephemeral GitHub CI');return;}
 const {ensure,save,bound,unlinkAccount}=require('./stage-provider-connections');
 const crypto=require('node:crypto');
 const schema='network_ci_'+randomUUID().replace(/-/g,'');
 const admin=new Pool({...poolConfig,max:1});
 const key=crypto.randomBytes(32);
 const seal=value=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);
  return [iv.toString('base64url'),Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]).toString('base64url'),c.getAuthTag().toString('base64url')].join('.');};
 const unseal=value=>{const [iv,data,tag]=value.split('.'),d=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url'));d.setAuthTag(Buffer.from(tag,'base64url'));return JSON.parse(Buffer.concat([d.update(Buffer.from(data,'base64url')),d.final()]).toString('utf8'));};
 let pool,created=false;
 const token={accessToken:'ci-fixture-access-only',refreshToken:'ci-fixture-refresh-only',expiresIn:3600,permissions:['fixture']};
 const fixture=[{accountId:'account-1',name:'Fixture'}];
 const open=()=>new Pool({...poolConfig,options:'-c search_path='+schema,max:8});
 const rows=async()=> (await pool.query('SELECT a.tenant_id,a.platform,a.account_id,a.grant_id,g.credential_encrypted FROM vsp_stage_network_accounts a JOIN vsp_stage_network_grants g USING(tenant_id,platform,grant_id) ORDER BY a.tenant_id,a.account_id')).rows;
 try{
  const db=await admin.query('SELECT current_database() AS db');assert.equal(db.rows[0].db,'comunity_test');
  await admin.query('CREATE SCHEMA '+schema);created=true;pool=open();
  assert.equal((await pool.query('SELECT current_schema() AS s')).rows[0].s,schema);
  await ensure(pool);await ensure(pool);
  await Promise.all(Array.from({length:20},()=>save(pool,seal,'alpha','youtube',token,fixture)));
  await save(pool,seal,'beta','youtube',token,fixture);
  const before=await rows();assert.equal(before.length,2);assert.deepEqual(before.map(r=>r.tenant_id),['alpha','beta']);
  assert.equal((await pool.query('SELECT count(*)::int n FROM vsp_stage_network_grants')).rows[0].n,2);
  for(const r of before){assert.ok(!r.credential_encrypted.includes(token.accessToken));assert.ok(bound(unseal(r.credential_encrypted),r.tenant_id,r.platform,r.grant_id));assert.ok(!bound(unseal(r.credential_encrypted),r.tenant_id==='alpha'?'beta':'alpha',r.platform,r.grant_id));}
  assert.throws(()=>unseal(before[0].credential_encrypted.replace(/\.[^.]+$/,' .invalid-tag')));
  await pool.query("ALTER TABLE vsp_stage_network_accounts ADD CONSTRAINT ci_reject_fixture CHECK(account_id <> 'fail')");
  await assert.rejects(save(pool,seal,'alpha','youtube',token,[{accountId:'new',name:'Temporary'},{accountId:'fail',name:'Rejected'}]),e=>e.code==='23514');
  assert.deepEqual(await rows(),before);
  assert.equal((await pool.query('SELECT count(*)::int n FROM vsp_stage_network_grants')).rows[0].n,2);
  await pool.end();pool=open();
  assert.deepEqual(await rows(),before);
  await save(pool,seal,'alpha','youtube',token,[{accountId:'account-1',name:'Fixture'},{accountId:'account-2',name:'Other'}]);
  assert.equal(await unlinkAccount(pool,'alpha','youtube','account-1'),true);
  assert.equal(await unlinkAccount(pool,'alpha','youtube','account-1'),false);
  assert.deepEqual((await rows()).map(r=>[r.tenant_id,r.account_id]),[['alpha','account-2'],['beta','account-1']]);
  assert.equal((await pool.query('SELECT count(*)::int n FROM vsp_stage_network_grants')).rows[0].n,2);
  assert.equal(await unlinkAccount(pool,'alpha','youtube','account-2'),true);
  assert.equal((await pool.query('SELECT count(*)::int n FROM vsp_stage_network_grants')).rows[0].n,1);
  await save(pool,seal,'alpha','youtube',token,fixture);
  assert.deepEqual((await rows()).map(r=>[r.tenant_id,r.account_id]),[['alpha','account-1'],['beta','account-1']]);
  console.log('LOCAL_UNLINK_CI: account deletion, shared grant preservation, idempotence, tenant isolation and reconnect');
  console.log('NETWORK_GRANTS_CI: 20 concurrent reconnects, 2 isolated tenants, encrypted fixture, rollback of partial writes, persistence after pool restart');
 }finally{try{if(pool)await pool.end();if(created)await admin.query('DROP SCHEMA '+schema+' CASCADE');}finally{await admin.end();}}
});

 
// PI: actual PostgreSQL uniqueness and durability; no external API or customer data.
test('PI shared dispatch PostgreSQL: concurrent calls, tenant isolation and uncertain result after restart',async(t)=>{
 if(!isolated){t.skip('PI suite runs only against ephemeral GitHub CI');return;}
 const engine=require('./stage-publication-engine');
 const schema='publication_ci_'+randomUUID().replace(/-/g,'');
 const admin=new Pool({...poolConfig,max:1});
 let pool,created=false,release,started;
 const open=()=>new Pool({...poolConfig,options:'-c search_path='+schema,max:12});
 const entered=new Promise(r=>{started=r}),gate=new Promise(r=>{release=r});
 let sends=0;
 const b={mediaId:'7',type:'post',text:'CI fixture',privacy:'PUBLIC'};
 const item={name:'CI fixture',url:'data:image/jpeg;base64,AAAA'};
 const arg=(tenant,target='facebook:3')=>({pool,scope:[tenant,'2','facebook:3'],b,item,target,send:async()=>{sends++;return {status:'published',externalId:'3_123'};}});
 try{
  const db=await admin.query('SELECT current_database() db,current_setting(\'server_version_num\')::int version');
  assert.equal(db.rows[0].db,'comunity_test');
  assert.ok(db.rows[0].version>=160000&&db.rows[0].version<170000);
  await admin.query('CREATE SCHEMA '+schema);created=true;pool=open();
  assert.equal((await pool.query('SELECT current_schema() s')).rows[0].s,schema);
  const first=engine.dispatch({...arg('alpha'),send:async()=>{sends++;started();await gate;return {status:'published',externalId:'3_123'};}});
  try{
   await Promise.race([entered,first.then(()=>{throw Error('Reservation completed before gate')})]);
   const concurrent=await Promise.all(Array.from({length:39},()=>engine.dispatch(arg('alpha'))));
   assert.ok(concurrent.every(x=>x.replayed===true&&x.status==='sending'));
   assert.equal(sends,1);
  }finally{release();await first;}
  assert.equal((await engine.dispatch(arg('alpha'))).externalId,'3_123');
  assert.equal(sends,1);
  assert.equal((await engine.dispatch(arg('beta'))).status,'published');
  assert.equal(sends,2);
  const uncertain=await engine.dispatch({...arg('alpha','facebook:4'),send:async()=>{sends++;throw Error('fixture timeout');}});
  assert.equal(uncertain.status,'uncertain');assert.equal(sends,3);
  await pool.end();pool=open();
  assert.equal((await engine.dispatch(arg('alpha'))).status,'published');
  assert.equal((await engine.dispatch(arg('alpha','facebook:4'))).status,'uncertain');
  assert.equal(sends,3);
  const rows=(await pool.query('SELECT tenant_id,target,status,external_id FROM vsp_cp16_immediate_publications ORDER BY tenant_id,target')).rows;
  assert.deepEqual(rows,[{tenant_id:'alpha',target:'facebook:3',status:'published',external_id:'3_123'},{tenant_id:'alpha',target:'facebook:4',status:'uncertain',external_id:null},{tenant_id:'beta',target:'facebook:3',status:'published',external_id:'3_123'}]);
  console.log('PI_POSTGRES_CI: 40 concurrent dispatches, one provider call, tenant isolation and no uncertain replay after restart; provider fixture only.');
 }finally{release();try{if(pool)await pool.end();if(created)await admin.query('DROP SCHEMA '+schema+' CASCADE');}finally{await admin.end();}}
});

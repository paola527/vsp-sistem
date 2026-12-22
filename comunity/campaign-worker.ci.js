'use strict';
// No external database. Exercise actual PostgreSQL locks and persistent job transitions.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const {randomUUID}=require('node:crypto');
const {ensure,enqueue,retry,runOne,status,resumeFree}=require('./campaign-worker');

test('worker isolates campaigns, recovers persisted media, fences leases and protects uncertain spend',async t=>{
 const pg=new PGlite();
 t.after(()=>pg.close());
 const db={connect:async()=>db,release(){},query:(s,p)=>p?pg.query(s,p):pg.exec(s)};
 await ensure(db);
 const args=['11','22','one'],id=randomUUID(),request=randomUUID();
 const save=async(requestId,kind='import')=>{
  const result=await db.query(`INSERT INTO vsp_cp16_media
   (tenant_id,brand_id,business_key,request_id,input_hash,kind,idea,media_url,approved_at,saved_at)
   VALUES ($1,$2,$3,$4,'hash',$5,'test','data',now(),now()) RETURNING id::text`,[...args,requestId,kind]);
  return {mediaId:result.rows[0].id};
 };
 await db.query(`INSERT INTO vsp_cp16_campaigns
  (tenant_id,brand_id,business_key,id,goal,plan,profile,flyer_request,video_request)
  VALUES ($1,$2,$3,$4,'goal','{}',false,$5,$6)`,[...args,id,request,randomUUID()]);
 const flyerId=(await save(request,'flyer')).mediaId;
 const opts={approved:true,flyerId,slots:['card1','feed'],paid:['card1']};
 assert.equal(await enqueue(db,args,id,{...opts,approved:false}),null);
 assert.equal(await enqueue(db,args,id,{...opts,paid:[]}),null);
 assert.equal(await enqueue(db,['11','22','other'],id,opts),null);
 assert.equal((await enqueue(db,args,id,opts)).rev,1);
 assert.equal(await status(db,['12','22','one'],id),null);
 const state=()=>status(db,args,id);
 const requests=[];
 const execute=async ({requestId,slot,paid})=>{
  requests.push(requestId);
  if(paid&&slot==='card1'){
   assert.equal(await runOne(db,()=>assert.fail('Second claim')),false);
   const row=await enqueue(db,args,id,{...opts,slots:['reel','horizontal'],paid:[]});
   assert.equal(row.state,'running');
  }
  return save(requestId);
 };
 await runOne(db,execute);
 const first=(await state()).completed.card1;
 assert.ok(first);
 await runOne(db,async()=>{throw Error('BUSY')});
 assert.equal((await state()).state,'queued');
 const due=()=>db.query("UPDATE vsp_cp16_pack_jobs SET due=now()-interval '1 second'");
 await due();
 for(let i=0;i<3;i++)await runOne(db,execute);
 assert.equal((await state()).state,'done');
 assert.equal((await enqueue(db,args,id,opts)).state,'done');
 const regen={...opts,replace:'card1',rev:(await state()).rev};
 await enqueue(db,args,id,regen);
 assert.equal(await enqueue(db,args,id,regen),null);
 let called=0;
 await runOne(db,async({requestId})=>{called++;requests.push(requestId);throw Error('LOST_RESPONSE')});
 assert.equal((await state()).state,'uncertain');
 await retry(db,args,id);
 await runOne(db,()=>{called++});
 assert.equal(called,1);
 assert.equal((await state()).state,'uncertain');
 const recovered=await save(requests.at(-1));
 await retry(db,args,id);
 await runOne(db,()=>{called++});
 assert.equal(called,1);
 assert.equal((await state()).completed.card1,recovered.mediaId);
 await runOne(db,execute);
 assert.equal((await state()).state,'done');
 assert.equal(new Set(requests).size,requests.length);
 await enqueue(db,args,id,{...regen,rev:(await state()).rev});
 await runOne(db,async({requestId})=>{requests.push(requestId);throw Error('STYLE_DUPLICATE')});
 const blocked=await retry(db,args,id);
 assert.equal(blocked.state,'uncertain');
 assert.equal(blocked.error,'STYLE_DUPLICATE');
 const fresh={...regen,slots:['card1'],rev:blocked.rev};
 assert.equal(await enqueue(db,args,id,{...fresh,approved:false}),null);
 assert.equal(await enqueue(db,args,id,{...fresh,rev:blocked.rev-1}),null);
 assert.deepEqual((await enqueue(db,args,id,fresh)).pending,['card1','feed']);
 assert.equal(await enqueue(db,args,id,fresh),null);
 await runOne(db,execute);
 await runOne(db,execute);
 assert.equal(new Set(requests).size,requests.length);
 assert.equal((await state()).state,'done');
 await enqueue(db,args,id,{...regen,rev:(await state()).rev});
 await db.query("UPDATE vsp_cp16_pack_jobs SET state='running',lease=$1,due=now()-interval '1 second'",[randomUUID()]);
 await runOne(db,()=>{called++});
 assert.equal(called,1);
 assert.equal((await state()).state,'uncertain');
});

test('card3 duplicate isolates its derivatives. Legacy recovery does not inherit old spending approval',async t=>{
 const pg=new PGlite();
 t.after(()=>pg.close());
 const db={connect:async()=>db,release(){},query:(s,p)=>p?pg.query(s,p):pg.exec(s)};
 await ensure(db);
 const args=['11','22','one'];
 const save=async(requestId,kind='import')=>{
  const result=await db.query(`INSERT INTO vsp_cp16_media
   (tenant_id,brand_id,business_key,request_id,input_hash,kind,idea,media_url,approved_at,saved_at)
   VALUES ($1,$2,$3,$4,'hash',$5,'test','data',now(),now()) RETURNING id::text`,[...args,requestId,kind]);
  return {mediaId:result.rows[0].id};
 };
 const paid=['card1','card2','card3','card4','card5','card6'];
 const slots=[...paid,'feed','square','landscape','display','story','story2','end','vertical','wide','animated'];
 for(const legacy of [false,true]){
  const id=randomUUID(),request=randomUUID();
  await db.query(`INSERT INTO vsp_cp16_campaigns
   (tenant_id,brand_id,business_key,id,goal,plan,profile,flyer_request,video_request)
   VALUES ($1,$2,$3,$4,'goal','{}',false,$5,$6)`,[...args,id,request,randomUUID()]);
  const flyerId=(await save(request,'flyer')).mediaId;
  const opts={approved:true,flyerId,slots,paid};
  await enqueue(db,args,id,opts);
  const calls=[],state=()=>status(db,args,id);
  const execute=async({slot,requestId,attemptVariant})=>{
   calls.push([slot,attemptVariant]);
   if(slot==='card3'&&!attemptVariant)throw Object.assign(Error('STYLE_DUPLICATE'),{match:'card1',score:97});
   return save(requestId);
  };
  await runOne(db,execute);await runOne(db,execute);
  if(legacy){
   await db.query("UPDATE vsp_cp16_pack_jobs SET context='{}',state='uncertain',error='STYLE_DUPLICATE' WHERE id=$1",[id]);
   assert.equal(await runOne(db,execute),false);
   assert.equal(await resumeFree(db,['11','22','other'],id),null);
   await resumeFree(db,args,id);
  }else await runOne(db,execute);
  const drain=async()=>{for(let i=0;i<25&&await runOne(db,execute);i++);};
  await drain();
  const blocked=await state();
  assert.ok(blocked.completed.feed);
  assert.ok(blocked.completed.square);
  assert.deepEqual(blocked.waiting.landscape,['card3']);
  assert.equal(blocked.issues.card3.code,'STYLE_DUPLICATE');
  if(legacy){
   assert.deepEqual(calls.map(x=>x[0]),['card1','card2','feed','square','end']);
   assert.equal(blocked.issues.card4.code,'APPROVAL_REQUIRED');
  }else{
   assert.ok(blocked.completed.animated);
   assert.deepEqual(blocked.issues.card3,{code:'STYLE_DUPLICATE',match:'card1',score:97});
  }
  await retry(db,args,id);await drain();
  assert.deepEqual(await state(),blocked);
  for(const replace of legacy?paid.slice(2):['card3']){
   const approved={...opts,slots:[replace],paid:[replace],replace,rev:(await state()).rev};
   assert.ok(await enqueue(db,args,id,approved));
   assert.equal(await enqueue(db,args,id,approved),null);
   await drain();
   assert.ok((await state()).completed[replace]);
  }
  assert.deepEqual(calls.filter(([s])=>s==='card3').at(-1),['card3',1]);
  assert.equal((await state()).state,'done');
  assert.deepEqual((await state()).issues,{});
 }
});

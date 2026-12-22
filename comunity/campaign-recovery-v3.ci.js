'use strict';
// Offline regression. Inject only the image provider response and video exports.
// The worker, PostgreSQL quota, reviews, gallery and still exports use production code.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const sharp=require('sharp');
const worker=require('./campaign-worker');
const {executor,command}=require('./campaign-production');
const {renderFlyer}=require('./render-flyers');
const {withTenant}=require('./render-subscriptions');
const {saveReview,inventory}=require('./campaign-exports');
const {videos}=require('./campaign-media');

async function jpeg(i){
 const buffer=await sharp({create:{width:1080,height:1350,channels:3,background:{r:25*i,g:75,b:105}}}).jpeg().toBuffer();
 return 'data:image/jpeg;base64,'+buffer.toString('base64');
}
test('card3 duplicate leaves unrelated outputs usable, retry requires one approval and preserves reviews',async t=>{
 const pg=new PGlite();
 t.after(()=>pg.close());
 const pool={connect:async()=>pool,release(){},async query(sql,params){
  if(!params)return pg.exec(sql);
  const result=await pg.query(sql,params);
  return {...result,rowCount:result.affectedRows};
 }};
 await worker.ensure(pool);
 const args=['11','22','offline'],scope={tenantId:args[0],brandId:args[1],businessKey:args[2]};
 const id=randomUUID(),request=randomUUID(),hash='a'.repeat(64);
 await pool.query("INSERT INTO vsp_cp16_coupons (code_hash,capacity,permanent,reserved_for,redeemed_by,redeemed_at) VALUES ($1,10,true,$2,$2,now())",[hash,args[0]]);
 await pool.query('INSERT INTO vsp_cp16_subscriptions (tenant_id,capacity,permanent,coupon_hash,activated_at) VALUES ($1,10,true,$2,now())',[args[0],hash]);
 await pool.query(`INSERT INTO vsp_cp16_campaigns
  (tenant_id,brand_id,business_key,id,goal,plan,profile,flyer_request,video_request,planner)
  VALUES ($1,$2,$3,$4,'Test',$5,false,$6,$7,'gemini')`,[...args,id,{title:'Test',slides:6},request,randomUUID()]);
 const flyerId=(await pool.query(`INSERT INTO vsp_cp16_media
  (tenant_id,brand_id,business_key,request_id,input_hash,kind,idea,media_url,approved_at,saved_at)
  VALUES ($1,$2,$3,$4,'hash','flyer','sample',$5,now(),now()) RETURNING id::text`,
  [...args,request,await jpeg(0)])).rows[0].id;
 const run=fn=>withTenant(pool,args[0],fn);
 const submit=opts=>run(db=>command(db,args,id,{slot:'produce',approved:true,flyerId,budgetVersion:'pack20-1',...opts}));
 const review=async()=> (await inventory(pool,args,id)).row.review;
 const count=async()=> (await pool.query("SELECT count(*)::int AS n FROM vsp_cp16_media WHERE kind='flyer' AND saved_at IS NOT NULL AND tenant_id=$1",[args[0]])).rows[0].n;
 const calls=[];
 async function style({store,requestId,index,attemptVariant,previousKeys}){
  calls.push({index,requestId,attemptVariant,previousKeys});
  if(index===2&&calls.filter(c=>c.index===2).length===1)
   throw Object.assign(Error('STYLE_DUPLICATE'),{match:'card1',score:97});
  const base={...scope,requestId,idea:'Style '+index,aspectRatio:'4:5'};
  const lookup=await store({...base,operation:'flyer_lookup'});
  const commit=await store({...base,operation:'flyer_commit',leaseId:lookup.data.leaseId,imageUrl:await jpeg(index+1)});
  const creationId=commit.data.id;
  await store({...base,operation:'flyer_approve',creationId});
  const saved=await store({...base,operation:'flyer_save',creationId});
  assert.equal(saved.data.saved,true);
  return saved.data;
 }
 async function drain(){
  for(let i=0;i<20;i++){
   const execute=executor(pool,()=>assert.fail('Unexpected provider request'),style);
   const worked=await worker.runOne(pool,async task=>{
    if(!Object.hasOwn(videos,task.slot))return execute(task);
    const saved=await renderFlyer(pool,{...scope,operation:'cp16_save',mode:'import',
     requestId:task.requestId,name:task.slot,url:'data:video/mp4;base64,AA=='});
    return {mediaId:saved.data.item.id};
   });
   if(!worked)return worker.status(pool,args,id);
  }
  assert.fail('Worker did not stop');
 }
 assert.equal((await submit({maxFlyers:6})).state,'queued');
 const blocked=await drain();
 assert.equal(blocked.state,'uncertain',JSON.stringify(blocked));
 assert.deepEqual(blocked.issues.card3,{code:'STYLE_DUPLICATE',match:'card1',score:97});
 assert.deepEqual(blocked.waiting.landscape,['card3']);
 assert.deepEqual(calls.map(c=>c.index),[0,1,2,3,4,5]);
 assert.equal(await count(),6); // sample + five accepted styles
 for(const key of ['feed','square','display','story','story2','end','animated'])assert.ok(blocked.completed[key],key);
 const changes={'facebook.feed':{text:'Approved copy',ids:[blocked.completed.feed],validated:true},
  'instagram.square':{text:'Independent',ids:[blocked.completed.square],validated:true}};
 const rev=(await review()).rev;
 assert.ok(await run(db=>saveReview(db,args,id,rev,changes)));
 const retry={replace:'card3',maxFlyers:1,rev:blocked.rev};
 assert.equal(await submit({...retry,approved:false}),null);
 assert.equal(await submit({...retry,maxFlyers:6}),null);
 assert.equal((await submit({slot:'resume-job'})).state,'uncertain');
 assert.equal((await drain()).state,'uncertain');
 assert.equal(calls.length,6);
 assert.equal((await submit(retry)).state,'queued');
 assert.equal(await submit(retry),null);
 assert.deepEqual((await review()).changes,changes);
 const done=await drain();
 assert.equal(done.state,'done',JSON.stringify(done));
 assert.equal(calls.length,7);
 assert.equal(calls[6].index,2);
 assert.equal(calls[6].attemptVariant,1);
 assert.notEqual(calls[6].requestId,calls[2].requestId);
 assert.deepEqual(calls[6].previousKeys,['card1','card2','card4','card5','card6']);
 for(const [key,value] of Object.entries(blocked.completed))assert.equal(done.completed[key],value,key);
 assert.equal(await count(),7);
 assert.equal(await submit(retry),null);
 assert.equal((await drain()).state,'done');
 assert.equal(calls.length,7);
 assert.deepEqual((await review()).changes,changes);
 assert.equal((await submit({replace:'card1',maxFlyers:1,rev:done.rev})).state,'queued');
 const after=(await review()).changes;
 assert.deepEqual(after['instagram.square'],changes['instagram.square']);
 assert.ok(!after['facebook.feed']?.validated);
});

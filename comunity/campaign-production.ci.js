'use strict';
// Offline only. Mock the six paid generations, exercise the production worker, media encoders
// and the real PostgreSQL gallery implementation. No account, AI request or publication.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const sharp=require('sharp');
const {ensure,runOne,status}=require('./campaign-worker');
const {renderFlyer}=require('./render-flyers');
const {verifyJPEG,videos,probe}=require('./campaign-media');
const {executor,command}=require('./campaign-production');

async function artwork(index){
 const background=['#53355f','#d75739','#16a085','#3866b2','#f4c940','#d44171','#198887','#ab6522'][index];
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350">'+
  '<rect width="1080" height="1350" fill="'+background+'"/>'+
  '<circle cx="'+(145+index*108)+'" cy="'+(180+index*138)+'" r="'+(88+index*8)+'" fill="white"/>'+
  '</svg>';
 const data=await sharp(Buffer.from(svg)).jpeg({quality:93}).toBuffer();
 return 'data:image/jpeg;base64,'+data.toString('base64');
}

test('approved styles persist across executor restart, produce gallery images and moving clips once', {timeout:180000},async t=>{
 const pg=new PGlite();
 t.after(()=>pg.close());
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'vsp-production-ci-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const pool={connect:async()=>pool,release(){},async query(sql,params){
  if(!params)return pg.exec(sql);
  const result=await pg.query(sql,params);
  return {...result,rowCount:result.affectedRows};
 }};
 await ensure(pool);
 const args=['11','22','test-business'],id=randomUUID(),request=randomUUID();
 const original=await artwork(7),scope={tenantId:args[0],brandId:args[1],businessKey:args[2]};
 const plan={title:'Test',slides:6,flyer:'Test sample',slide2:'Uno',slide3:'Dos',slide4:'Tres',slide5:'Cuatro',slide6:'Cinco'};
 await pool.query(`INSERT INTO vsp_cp16_campaigns
  (tenant_id,brand_id,business_key,id,goal,plan,profile,flyer_request,video_request,planner)
  VALUES ($1,$2,$3,$4,'Test',$5,false,$6,$7,'gemini')`,[...args,id,plan,request,randomUUID()]);
 const flyerId=(await pool.query(`INSERT INTO vsp_cp16_media
  (tenant_id,brand_id,business_key,request_id,input_hash,kind,idea,media_url,approved_at,saved_at)
  VALUES ($1,$2,$3,$4,'hash','flyer','sample',$5,now(),now()) RETURNING id::text`,
  [...args,request,original])).rows[0].id;
 const paid=['card1','card2','card3','card4','card5','card6'];
 const slots=[...paid,'feed','square','display','landscape','story','story2','end','vertical','wide','animated'];
 const approval={slot:'produce',approved:true,flyerId,maxFlyers:6,budgetVersion:'pack20-1'};
 const submit=(changes={})=>command(pool,args,id,{...approval,...changes});
 assert.equal(await submit({approved:false}),null);
 assert.equal(await submit({maxFlyers:5}),null);
 assert.equal((await submit()).denied,'FLYER_QUOTA_EXHAUSTED');
 assert.equal(await status(pool,args,id),null);
 const hash='a'.repeat(64);
 await pool.query(`INSERT INTO vsp_cp16_coupons
  (code_hash,capacity,permanent,reserved_for,redeemed_by,redeemed_at) VALUES ($1,10,true,$2,$2,now())`,[hash,args[0]]);
 await pool.query(`INSERT INTO vsp_cp16_subscriptions
  (tenant_id,capacity,permanent,coupon_hash,activated_at) VALUES ($1,10,true,$2,now())`,[args[0],hash]);
 const calls=[];
 const fakeStyle=async({scope:source,requestId,index,previous,original:reference,store})=>{
  assert.deepEqual(source,scope);
  assert.ok(reference===original);
  assert.equal(previous.length,index);
  calls.push(index);
  const saved=await store({...source,operation:'cp16_save',mode:'import',requestId,
   name:'Style '+index,url:await artwork(index)});
  assert.equal(saved.status,200);
  return saved.data.item;
 };
 const make=()=>executor(pool,()=>assert.fail('Unexpected paid request'),fakeStyle);
 let execute=make();
 assert.equal((await submit()).state,'queued');
 const read=mediaId=>renderFlyer(pool,{...scope,operation:'cp16_source',mediaId});
 for(const slot of slots){
  if(slot==='feed')execute=make();
  assert.equal(await runOne(pool,execute),true,slot);
  const job=await status(pool,args,id);
  assert.equal(job.error,null,slot+' failed: '+job.error);
  const mediaId=job.completed[slot];
  assert.ok(mediaId,slot);
  const {data:{item}}=await read(mediaId);
  assert.equal(item.id,mediaId);
  if(!videos[slot])await verifyJPEG(slot,item.url);
  else{
   assert.equal(item.type,'video');
   assert.match(item.url,/^data:video\/mp4;base64,/);
   const file=path.join(dir,slot+'.mp4');
   await fs.writeFile(file,Buffer.from(item.url.split(',')[1],'base64'));
   const [video]=await probe(file),[w,h,d]=videos[slot];
   assert.deepEqual([video.width,video.height,video.codec_name],[w,h,'h264']);
   assert.ok(Math.abs(Number(video.duration)-d)<0.2);
  }
 }
 const finished=await submit();
 assert.equal(finished.state,'done');
 assert.equal(await runOne(pool,execute),false);
 assert.equal(calls.length,6);
 assert.equal(new Set(calls).size,6);
 assert.equal(new Set(Object.values(finished.completed)).size,slots.length);
 assert.ok((await read(flyerId)).data.item.url===original);
 const gallery=async key=>(await renderFlyer(pool,{...scope,operation:'cp16_gallery',businessKey:key})).data.items;
 assert.equal((await gallery(scope.businessKey)).length,slots.length+1);
 assert.equal((await gallery('other-business')).length,0);
});

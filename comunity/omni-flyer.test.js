'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const omni=require('./fruta/omni');
const stage=require('./stage-video');
const credits=require('./fruta/credits');
const source=async(width,height)=>'data:image/png;base64,'+(await sharp({create:{width,height,channels:3,background:'red'}}).png().toBuffer()).toString('base64');
test('CP16 quotes two credits with Omni only and refuses configuration drift',()=>{
 const env={GEMINI_API_KEY:'fixture',VSP_FRUTA_OMNI_ENABLED:'true',VSP_VIDEO_CREDIT_COST:'2',VSP_VIDEO_ENABLED:'true',VSP_FRUTA_LIVE_CREDITS:'true'};
 assert.deepEqual(stage.omniFlyerConfig(env),{enabled:true,cost:2});
 for(const k of Object.keys(env))assert.equal(stage.omniFlyerConfig({...env,[k]:''}).enabled,false);
 assert.equal(stage.omniFlyerConfig({...env,VSP_VIDEO_CREDIT_COST:'3'}).enabled,false);
 assert.equal(credits.charge(9,true),3);
});
test('Omni uses a fitted first frame for five seconds and preserves the nine-second text request',async()=>{
 const bodies=[];
 const send=async(url,options)=>{
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/interactions');
  const b=JSON.parse(options.body);
  assert.equal(b.model,'gemini-omni-1.2-flash');
  bodies.push(b);
  return Response.json({status:'completed',outputs:[{type:'video',mime_type:'video/mp4',data:Buffer.from('0000ftyp').toString('base64')}]});
 };
 for(const [w,h] of [[80,100],[100,100],[160,90]]){
  await omni.flyer(await source(w,h),'fixture',send);
  const b=bodies.at(-1);
  assert.equal(b.response_format.duration,'5s');
  assert.equal(b.response_format.aspect_ratio,w>h?'16:9':'9:16');
  assert.equal(b.generation_config.video_config.task,'image_to_video');
  assert.equal(b.input[0].type,'image');
  const meta=await sharp(Buffer.from(b.input[0].data,'base64')).metadata();
  assert.deepEqual([meta.width,meta.height],w>h?[1280,720]:[720,1280]);
 }
 await omni.scene('Historia','fixture',send,9);
 assert.equal(bodies.length,4);
 assert.equal(bodies[3].input,'Historia');
 assert.equal(bodies[3].response_format.duration,'9s');
 assert.equal(bodies[3].generation_config,undefined);
});
test('no external URLs, automatic retries, provider fallback or malformed MP4',async()=>{
 let calls=0;
 const reject=async()=>{calls++;return new Response(null,{status:403})};
 await assert.rejects(omni.flyer('https://invalid.test','fixture',reject),/INVALID_SOURCE_IMAGE/);
 await assert.rejects(omni.flyer(await source(40,50),'fixture',reject),/OMNI_HTTP_403/);
 assert.equal(calls,1);
 assert.equal(await stage.validateMp4('MDAwMGZ0eXA='),false);
});
test('CP16 uses the scoped flyer once, releases on rejection and saves only verified MP4',async t=>{
 const scope={tenantId:'9',brandId:'8',businessKey:'test:9'};
 const flyerId='8000000000000011',url=await source(80,100);
 const env={GEMINI_API_KEY:'fixture',VSP_FRUTA_OMNI_ENABLED:'true',VSP_VIDEO_CREDIT_COST:'2',VSP_VIDEO_ENABLED:'true',VSP_FRUTA_LIVE_CREDITS:'true',VSP_FRUTA_TEST_CREDITS:'false'};
 for(const [k,v] of Object.entries(env)){
  const old=process.env[k];
  t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old});
  process.env[k]=v;
 }
 let post,get,holds=0,releases=0,saves=0,calls=0;
 const app={locals:{renderFlyer:async b=>{
  assert.equal(b.businessKey,scope.businessKey);
  if(b.operation==='cp16_source')return {status:200,data:{item:{type:'image',name:'test',creationId:flyerId,url}}};
  assert.equal(b.operation,'cp16_save');
  assert.equal(b.fruitDebit,true);
  assert.equal(b.url,'data:video/mp4;base64,'+mp4);
  saves++;return {status:200,data:{item:{id:'99'}}};
 }},post(path,...args){if(path.endsWith('/frutanovelas'))post=args.at(-1)},get(path,...args){if(path.endsWith('/:requestId'))get=args.at(-1)}};
 const res={set(){return this},json(d){return d}};
 require('./fruta/routes').mount({app,guard(){},cp16:{route:'/cp16',guard:[]},stageFail:(_,status,stage,code)=>({status,code})});
 t.mock.method(credits,'reserve',async(p,s,id,seconds)=>{assert.equal(seconds,5);holds++;return true});
 t.mock.method(credits,'ledger',async(p,s,cb)=>cb({}));
 t.mock.method(credits,'settle',async(db,s,id,spent)=>{assert.equal(spent,false);releases++});
 t.mock.method(credits,'finalize',async()=>{});
 const mp4=process.env.VSP_TEST_CLIP?require('node:fs').readFileSync(process.env.VSP_TEST_CLIP,'base64'):null;
 t.mock.method(globalThis,'fetch',async (endpoint,opt)=>{
  assert.match(endpoint,/^https:\/\/generativelanguage\.googleapis\.com\//);
  assert.equal(JSON.parse(opt.body).input[0].type,'image');
  if(++calls===1)return new Response(null,{status:403});
  return Response.json({status:'completed',steps:[{type:'model_output',content:[{type:'video',mime_type:'video/mp4',data:mp4}]}]});
 });
 const req={cp16:scope,flyer:scope,body:{requestId:crypto.randomUUID(),action:'render',flyerId,clips:[null],credits:2}};
 assert.equal((await post({...req,body:{...req.body,credits:1}},res)).status,409);
 assert.equal((await post({...req,cp16:{tenantId:'7'}},res)).status,400);
 for(const state of mp4?['failed','saved']:['failed']){
  req.body.requestId=crypto.randomUUID();
  assert.equal((await post(req,res)).state,'processing');
  let result;
  for(let i=0;i<150;i++){
   result=await get({...req,params:{requestId:req.body.requestId}},res);
   if(result.state!=='processing')break;
   await new Promise(resolve=>setTimeout(resolve,30));
  }
  assert.equal(result.state,state);
  assert.equal((await post(req,res)).state,state);
 }
 assert.equal(releases,1);assert.equal(saves,mp4?1:0);
 assert.equal(holds,saves+1);assert.equal(calls,holds);
});

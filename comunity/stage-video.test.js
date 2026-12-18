'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {config,validateMp4}=require('./stage-video');
test('video disabled unless explicit enable, credentials and positive authorized tariff',()=>{
 assert.equal(config({GEMINI_API_KEY:'test'}).enabled,false);
 assert.equal(config({GEMINI_API_KEY:'test',VSP_VIDEO_ENABLED:'true',VSP_VIDEO_CREDIT_COST:'0'}).enabled,false);
 assert.equal(config({GEMINI_API_KEY:'test',VSP_VIDEO_ENABLED:'true',VSP_VIDEO_CREDIT_COST:'3'}).enabled,true);
});
test('reject invalid media before credit settlement',async()=>{assert.equal(await validateMp4('AAAA'),false);assert.equal(await validateMp4('not base64!'),false);});

test('Animar rejects a changed quote and reuses the same video request',async t=>{
 const prior=process.env.VSP_CP16_SEEDANCE_ONLY;
 t.after(()=>{if(prior===undefined)delete process.env.VSP_CP16_SEEDANCE_ONLY;else process.env.VSP_CP16_SEEDANCE_ONLY=prior});
 process.env.VSP_CP16_SEEDANCE_ONLY='false';
 const {attachVideoRoutes}=require('./stage-video');
 const handlers={};
 const app={post:(path,...f)=>handlers[path]=f.at(-1),get:(path,...f)=>handlers[path]=f.at(-1)};
 let jobs=0,calls=0;
 const call=async(_,body)=>{
  assert.equal(body.operation,'video_prepare');
  assert.equal(body.cost,1);
  assert.equal(body.businessKey,'tiktok:123');
  jobs++;
  return {status:200,data:{ok:true,scopeVerified:true,start:false,state:'processing'}};
 };
 attachVideoRoutes({app,base:'/test',cp16:{route:'/cp',guard:[]},parse:()=>({session:'test'}),call,
  readConfig:()=>({enabled:true,cost:1}),provider:async()=>{calls++},stageFail:(_,status,stage,code)=>({status,code})});
 const req={vspSession:{source:'comunity'},params:{tenantId:'1'},cp16:{business:{brandId:'12',key:'tiktok:123'}},
  body:{creationId:'42',requestId:require('node:crypto').randomUUID(),aspectRatio:'9:16',prompt:'Animar',confirmedCost:2}};
 const res={set(){return this},json:d=>d};
 const post=handlers['/cp/creative/video'];
 assert.equal((await post(req,res)).code,'VIDEO_PRICE_CHANGED');
 assert.equal(jobs,0);
 req.body.confirmedCost=1;
 assert.equal((await post(req,res)).state,'processing');
 assert.equal(jobs,1);
 assert.equal(calls,0);
});

test('Omni accepts video in model steps, never a user input or a mismatched interaction',async()=>{
 const {omniVideo}=require('./omni-video-provider');
 const clip={type:'video',data:'AAAA',mime_type:'video/mp4'};
 const read=(type,id='job')=>omniVideo({operation:'status',enabled:true,id:'job',key:'test',
   performFetch:async()=>({ok:true,json:async()=>({id,status:'completed',steps:[{type,content:[clip]}]})})});
 assert.equal((await read('model_output')).video.data,clip.data);
 assert.equal((await read('user_input')).code,'VIDEO_PROVIDER_NO_MP4');
 assert.equal((await read('model_output','other')).code,'VIDEO_PROVIDER_INVALID_ID');
});
test('Animar rejects an unverified business and invalid video before settlement',async()=>{
 const {attachVideoRoutes}=require('./stage-video');
 let status,scopeVerified=false,calls=0,settlements=0;
 const app={post(){},get(path,...handlers){if(path.endsWith('/:requestId'))status=handlers.at(-1)}};
 attachVideoRoutes({app,base:'/test',cp16:{route:'/cp',guard:[]},parse:()=>({session:'test'}),
  call:async(_,body)=>{if(body.operation==='video_settle')settlements++;return {status:200,data:{ok:true,state:'processing',providerId:'example',scopeVerified}}},
  readConfig:()=>({enabled:true,cost:1}),provider:async()=>{calls++;return {status:200,video:{data:'AAAA'}}},stageFail:(_,code,stage,reason)=>reason});
 const req={vspSession:{source:'comunity'},params:{tenantId:'1',requestId:require('node:crypto').randomUUID()},cp16:{business:{brandId:'12',key:'tiktok:123'}}};
 assert.equal(await status(req,{}),'VIDEO_SCOPE_UNVERIFIED');
 assert.equal(calls,0);
 scopeVerified=true;
 assert.equal(await status(req,{}),'MP4_DURATION_OR_INTEGRITY_UNVERIFIED');
 assert.equal(calls,1);assert.equal(settlements,0);
});

test('CP16 Seedance stays off without the live ledger and authorized five-second rate',()=>{
 const {flyerConfig}=require('./stage-video');
 const env={VSP_VIDEO_ENABLED:'true',VSP_VIDEO_CREDIT_COST:'2',VSP_FRUTA_LIVE_CREDITS:'true',
  BYTEPLUS_API_KEY:'fixture',BYTEPLUS_VIDEO_ENABLED:'true',BYTEPLUS_GENERATION_ENABLED:'true'};
 assert.deepEqual(flyerConfig(env),{enabled:true,cost:2});
 for(const key of Object.keys(env))assert.equal(flyerConfig({...env,[key]:undefined}).enabled,false);
 assert.equal(flyerConfig({...env,VSP_VIDEO_CREDIT_COST:'3'}).enabled,false);
 assert.equal(flyerConfig({...env,VSP_FRUTA_TEST_CREDITS:'true'}).enabled,false);
});

test('Seedance rejects a different job, a foreign download host and unverified video',async()=>{
 const {animateFlyer}=require('./stage-video');
 const request=async task=>animateFlyer('data:image/png;base64,AAAA',
  {startVideo:async()=>({id:'a'}),readVideo:async()=>task},
  async()=>new Response('invalid'),async()=>{});
 await assert.rejects(request({id:'b'}),/INVALID_VIDEO_JOB/);
 await assert.rejects(request({id:'a',status:'succeeded',content:{video_url:'https://example.org/video'}}),/VIDEO_SOURCE_INVALID/);
 await assert.rejects(request({id:'a',status:'succeeded',content:{video_url:'https://test.bytepluses.com/video'}}),/INTEGRITY_UNVERIFIED/);
});

test('CP16 Seedance-only mode cannot submit five-second video to a fallback provider',async t=>{
 const prior=process.env.VSP_CP16_SEEDANCE_ONLY;
 t.after(()=>{if(prior===undefined)delete process.env.VSP_CP16_SEEDANCE_ONLY;else process.env.VSP_CP16_SEEDANCE_ONLY=prior});
 process.env.VSP_CP16_SEEDANCE_ONLY='true';
 const handlers={},app={post:(path,...f)=>handlers[path]=f.at(-1),get:(path,...f)=>handlers[path]=f.at(-1)};
 const forbidden=()=>assert.fail('unexpected provider');
 require('./stage-video').attachVideoRoutes({app,base:'/test',cp16:{route:'/cp',guard:[]},call:forbidden,
  readConfig:forbidden,provider:forbidden,stageFail:(_,status,stage,code)=>({status,code})});
 const req={vspSession:{source:'comunity'},cp16:{business:{brandId:'1'}},query:{}};
 const res={set(){return this},json:v=>v};
 assert.equal(handlers['/cp/creative/video/config'](req,res).enabled,false);
 assert.deepEqual(await handlers['/cp/creative/video'](req,res),{status:409,code:'VIDEO_SCOPE_FORBIDDEN'});
 req.query.gallery='render';
 assert.deepEqual(handlers['/cp/creative/video/config'](req,res),{ok:true,...require('./stage-video').flyerConfig()});
});

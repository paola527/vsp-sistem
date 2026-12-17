'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {config,validateMp4}=require('./stage-video');
test('video disabled unless explicit enable, credentials and positive authorized tariff',()=>{
 assert.equal(config({GEMINI_API_KEY:'test'}).enabled,false);
 assert.equal(config({GEMINI_API_KEY:'test',VSP_VIDEO_ENABLED:'true',VSP_VIDEO_CREDIT_COST:'0'}).enabled,false);
 assert.equal(config({GEMINI_API_KEY:'test',VSP_VIDEO_ENABLED:'true',VSP_VIDEO_CREDIT_COST:'3'}).enabled,true);
});
test('reject invalid media before credit settlement',async()=>{assert.equal(await validateMp4('AAAA'),false);assert.equal(await validateMp4('not base64!'),false);});

test('Animar rejects a changed quote and reuses the same video request',async()=>{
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

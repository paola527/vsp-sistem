'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createStageApp}=require('../vsp-stage-entrypoint');
const imageUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
test('Flyer HTTP: authenticated scope, Groq before Gemini, previous image, quota, refusal and retry without automatic fallback',async t=>{
 const original=global.fetch;
 const keys=['GROQ_API_KEY','GEMINI_API_KEY','VSP_SOCIAL_BRIDGE_SECRET'];
 const old=keys.map(k=>process.env[k]);
 keys.forEach(k=>process.env[k]='test-fixture-not-a-key-0123456789abcdef');
 const steps=[];let mode='',body,input;
 const server=createStageApp().listen(0,'127.0.0.1');
 t.after(()=>{server.close();global.fetch=original;keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i])});
 await new Promise(r=>server.once('listening',r));
 const quota={plan:'V1',remaining:2,limit:2};
 global.fetch=async(url,init)=>{
  if(url.startsWith('https://api.groq.com/')){
   steps.push('groq');
   return Response.json({choices:[{finish_reason:'stop',message:{content:'Usa luz de tarde'}}]});
  }
  if(url.startsWith('https://generativelanguage.googleapis.com/')){
   steps.push('gemini');body=JSON.parse(init.body);
   if(mode==='failed')return Response.json({},{status:429});
   return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:imageUrl.split(',')[1]}}]}}]});
  }
  assert.match(url,/\.sandbox\.floot\.app\/_api\/comunity\/stage-auth$/);
  const b=JSON.parse(init.body);
  if(b.operation==='overview')return Response.json({ok:true,tenants:[{id:'1',role:'owner',brands:[{id:'10'}]}]});
  steps.push(b.operation);input=b;
  if(b.operation==='flyer_lookup'){
   if(mode==='blocked')return Response.json({ok:false,code:'SUBSCRIPTION_UNCONFIRMED'},{status:409});
   if(mode==='replay')return Response.json({ok:true,found:true,id:'8',imageUrl,quota,revisions:1});
   return Response.json({ok:true,found:false,sourceImage:imageUrl,quota,credits:0});
  }
  if(b.operation==='flyer_commit')return Response.json({ok:true,id:'8',quota,revisions:1,credits:0});
  return Response.json({ok:true,quota,drafts:[]});
 };
 const root='http://127.0.0.1:'+server.address().port+'/api/comunity/tenants/';
 const post={brandId:'10',idea:'Oferta',requestId:randomUUID(),aspectRatio:'4:5',parentId:'7',businessKey:'facebook:9',quota:{remaining:100}};
 const request=(payload,tenant='1',suffix='',auth=true)=>original(root+tenant+'/creative/flyer'+suffix,{
  method:payload?'POST':'GET',body:payload?JSON.stringify(payload):undefined,
  headers:{'content-type':'application/json',...(auth?{cookie:'vsp_stage_session=comunity.floot_built_app_session=fixture.jwt.sig'}:{})}});
 assert.equal((await request(post,'1','',false)).status,401);
 assert.equal((await request(post,'2')).status,403);
 assert.equal((await request({...post,brandId:'99'})).status,403);
 assert.equal((await request(null,'1','/drafts?brandId=10')).status,200);
 assert.equal(input.operation,'flyer_drafts');
 steps.length=0;
 const result=await (await request(post)).json();
 assert.deepEqual(steps,['flyer_lookup','groq','gemini','flyer_commit']);
 assert.equal(input.businessKey,undefined);assert.equal(input.quota,undefined);assert.equal(input.parentId,'7');
 assert.equal(result.imageUrl,imageUrl);assert.equal(result.optimizer,'groq');assert.equal(result.revisions,1);assert.equal(result.quota.remaining,2);
 assert.match(body.contents[0].parts[1].text,/Usa luz de tarde/);
 assert.equal(body.contents[0].parts[0].inlineData.data,imageUrl.split(',')[1]);
 assert.equal(body.generationConfig.imageConfig.aspectRatio,'4:5');
 mode='failed';steps.length=0;assert.equal((await request(post)).status,429);
 assert.deepEqual(steps,['flyer_lookup','groq','gemini','flyer_release']);
 mode='replay';steps.length=0;assert.equal((await (await request(post)).json()).replayed,true);
 assert.deepEqual(steps,['flyer_lookup']);
 mode='blocked';steps.length=0;assert.equal((await request(post)).status,409);
 assert.deepEqual(steps,['flyer_lookup']);
});

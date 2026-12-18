'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {decode,mount}=require('./campaign');
const fields=['title','flyer','visual','dialogue','facebook','instagram','tiktok','calendar','tracking'];
const plan=Object.fromEntries(fields.map(k=>[k,'Texto de '+k]));
test('campaign requires each deliverable and drops unsolicited instructions',()=>{
 assert.deepEqual(decode(JSON.stringify({...plan,publish:true})),plan);
 for(const key of fields)assert.throws(()=>decode(JSON.stringify({...plan,[key]:' '})));
 assert.throws(()=>decode(JSON.stringify({...plan,visual:'x'.repeat(71)})));
});
test('campaign routes reuse business authorization and reject invalid input before AI',async()=>{
 const routes={},guard=()=>{};
 const app={get:(path,...args)=>routes.get=args,post:(path,...args)=>routes.post=args};
 mount({app,cp16:{route:'/cp16',guard:[guard]},stageFail:(_,status)=>status,ask:()=>assert.fail()});
 assert.equal(routes.get[0],guard);assert.equal(routes.post[0],guard);
 const post=routes.post.at(-1);
 const req={cp16:{tenantId:'1',business:{brandId:'2'}},vspSession:{source:'comunity'},body:{brandId:'4'}};
 assert.equal(await post(req),403);
 req.body.brandId='2';
 assert.equal(await post(req),400);
 req.body.requestId=require('node:crypto').randomUUID();
 req.body.goal=' '.repeat(4);
 assert.equal(await post(req),400);
 req.vspSession.source='qa';
 assert.equal(await routes.get.at(-1)(req),403);
});
test('campaign transfer opens only the selected composer and resets targets',async()=>{
 const {pautar}=await import('./cp16/pautar.mjs');
 for(const intent of ['publish','schedule','campaign']){
  const item={id:'33',type:'image',name:'Flyer'};
  const s={tenant:{id:'1'},active:{brandId:'2',key:'a'},items:[item],item,intent,accounts:[],
   campaignTransfer:{tenant:'1',brand:'2',key:'a',mediaId:'33',text:'Oferta',calendar:'Viernes'}};
  const html=pautar(s);
  assert.equal(s.pauta.mediaId,'33');assert.equal(s.pauta.text,'Oferta');
  assert.deepEqual(s.pauta.targets,[]);assert.ok(!s.pauta.immediateConsent);
  assert.equal(s.pauta.view,intent==='publish'?'post':intent);
  if(intent==='schedule')assert.match(html,/Viernes/);
  assert.equal(s.campaignTransfer,undefined);
 }
});

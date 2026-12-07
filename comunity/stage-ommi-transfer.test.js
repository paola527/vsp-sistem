'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const {attachUnifiedStage}=require('../vsp-stage-unified-wiring');
test('ESPN Ommi ID 3 identity-only activation and guarded transfer routes',async()=>{
 const prev=global.fetch,secret=process.env.VSP_SOCIAL_BRIDGE_SECRET;
 process.env.VSP_SOCIAL_BRIDGE_SECRET='bridge-secret-for-isolated-test-0000000000';
 let server;const operations=[];
 try{
 global.fetch=async(url,init)=>{
   assert.match(String(url),/sandbox\.floot\.app/);
   const b=JSON.parse(init.body);operations.push(b);
   if(b.operation==='register_identity')return {status:200,json:async()=>({ok:true,session:'floot_built_app_session=ed_token',hasBusiness:false})};
   if(b.operation==='overview'){
     const admin=b.session==='floot_built_app_session=paola_token';
     const hasOmmi=admin||b.session==='floot_built_app_session=ed_token';
     return {status:200,json:async()=>({ok:true,role:admin?'super_admin':'tenant',roleAuthority:'floot',tenants:hasOmmi?[{id:'3',name:'Ommi mx',role:'owner',brands:[{id:'1',name:'Ommi'}],pages:[]}]:[]})};
   }
   if(b.operation==='transfer_prepare')return {status:200,json:async()=>({ok:true,inviteCode:'a'.repeat(64),tenantId:'3'})};
   if(b.operation==='transfer_accept')return {status:200,json:async()=>({ok:true,accepted:true})};
   if(b.operation==='transfer_verify')return {status:200,json:async()=>({ok:true,accessVerified:true})};
   if(b.operation==='transfer_finalize')return {status:200,json:async()=>({ok:true,finalized:true})};
   return {status:400,json:async()=>({ok:false})};
 };
 const app=express();app.use(express.json());attachUnifiedStage({app,pool:{query:async()=>({rows:[]})}});
 server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 async function req(path,body,cookie){const r=await prev(base+path,{method:'POST',headers:{'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});return {code:r.status,data:await r.json()};}
 const admin='vsp_stage_session='+encodeURIComponent('comunity.floot_built_app_session=paola_token');
 const user='vsp_stage_session='+encodeURIComponent('comunity.floot_built_app_session=ed_token');
 assert.equal((await req('/api/comunity/activate-identity',{email:'test@real.com',password:'short',displayName:'Eduardo'})).code,400);
 assert.equal((await req('/api/comunity/activate-identity',{email:'ed@real.com',password:'twelvecharactersplus',displayName:'Eduardo'})).code,201);
 assert.equal((await req('/api/comunity/ommi-transfer/prepare',{targetEmail:'ed@real.com'})).code,401);
 assert.equal((await req('/api/comunity/ommi-transfer/prepare',{targetEmail:'ed@real.com'},user)).code,403);
 assert.equal((await req('/api/comunity/ommi-transfer/prepare',{targetEmail:'ed@real.com'},admin)).code,200);
 assert.equal((await req('/api/comunity/ommi-transfer/accept',{inviteCode:'a'.repeat(64)},user)).code,200);
 assert.equal((await req('/api/comunity/ommi-transfer/verify',{},user)).code,200);
 assert.equal((await req('/api/comunity/ommi-transfer/finalize',{},user)).code,403);
 assert.equal((await req('/api/comunity/ommi-transfer/finalize',{},admin)).code,200);
 assert.ok(operations.some(o=>o.operation==='register_identity'));
 assert.ok(operations.filter(o=>o.operation==='transfer_finalize').length===1);
 console.log('ESPN identity activation, transfer roles, no automatic mutation by UI: PASS (mocked Floot)');
 }finally{if(server)await new Promise(r=>server.close(r));global.fetch=prev;if(secret===undefined)delete process.env.VSP_SOCIAL_BRIDGE_SECRET;else process.env.VSP_SOCIAL_BRIDGE_SECRET=secret}
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const {attachUnifiedStage}=require('../vsp-stage-unified-wiring');
test('ESPN page inventory/selection, page-plan authority, and isolation',async()=>{
 const oldFetch=global.fetch,oldSecret=process.env.VSP_SOCIAL_BRIDGE_SECRET;
 process.env.VSP_SOCIAL_BRIDGE_SECRET='isolated-stage-inventory-bridge-secret-32';
 let server;
 try{
  global.fetch=async(url,init)=>{
   assert.match(String(url),/sandbox\.floot\.app/);
   const body=JSON.parse(init.body);
   const admin=String(body.session||'').includes('admin_token');
   const self=body.tenantId==='3';
   const authorized=admin||String(body.session||'').includes('member_token');
   if(body.operation==='overview')return {status:200,json:async()=>({ok:true,role:admin?'super_admin':'tenant',roleAuthority:'floot',tenants:authorized?[{id:'3',name:'Ommi mx',brands:[{id:'10',name:'Ommi'}],pages:[],creations:[],campaigns:[]}]:[]})};
   if(body.operation==='meta_inventory')return {status:self?200:403,json:async()=>self?({ok:true,pages:[{fb_page_id:'111',page_name:'Ommi',selected:false}],selectedCount:0,planPageLimit:null,metaAccount:'Titular verificado'}):({ok:false})};
   if(body.operation==='meta_select'){
     if(!self)return {status:403,json:async()=>({ok:false,code:'TENANT_FORBIDDEN'})};
     if(body.selectedPageIds.includes('999'))return {status:403,json:async()=>({ok:false,code:'PAGE_NOT_IN_META_INVENTORY'})};
     return {status:409,json:async()=>({ok:false,code:'PAGE_LIMIT_NOT_CONFIGURED'})};
   }
   if(body.operation==='meta_page_limit_set')return {status:200,json:async()=>({ok:true,tenantId:body.tenantId,maxPages:body.maxPages})};
   return {status:400,json:async()=>({ok:false})};
  };
  const app=express();app.use(express.json());attachUnifiedStage({app,pool:{query:async()=>({rows:[]})}});
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  const cookie=x=>'vsp_stage_session='+encodeURIComponent('comunity.floot_built_app_session='+x);
  async function req(method,url,body,c){
   const response=await oldFetch(base+url,{method,headers:{'content-type':'application/json',...(c?{cookie:cookie(c)}:{})},body:body===undefined?undefined:JSON.stringify(body)});
   return {status:response.status,data:await response.json()};
  }
  const route='/api/comunity/tenants/3/meta-page-inventory';
  assert.equal((await req('GET',route)).status,401);
  assert.equal((await req('GET',route,undefined,'unassigned_token')).status,403);
  const discovered=await req('GET',route,undefined,'member_token');
  assert.equal(discovered.status,200);assert.equal(discovered.data.metaAccount,'Titular verificado');
  assert.equal(discovered.data.planPageLimit,null);
  assert.equal((await req('POST','/api/comunity/tenants/3/meta-page-selection',{selectedPageIds:['1','1']},'member_token')).status,400);
  assert.equal((await req('POST','/api/comunity/tenants/3/meta-page-selection',{selectedPageIds:['999']},'member_token')).status,403);
  assert.equal((await req('POST','/api/comunity/tenants/3/meta-page-selection',{selectedPageIds:['111']},'member_token')).status,409);
  assert.equal((await req('POST','/api/comunity/super-admin/tenants/3/page-limit',{maxPages:2},'member_token')).status,403);
  assert.equal((await req('POST','/api/comunity/super-admin/tenants/3/page-limit',{maxPages:-1},'admin_token')).status,400);
  const allowed=await req('POST','/api/comunity/super-admin/tenants/3/page-limit',{maxPages:2},'admin_token');
  assert.equal(allowed.status,200);assert.equal(allowed.data.maxPages,2);
  const url='/api/comunity/super-admin/tenants/3/page-limit';
  assert.equal((await req('POST',url,{maxPages:10},'member_token')).status,403);
  assert.equal((await req('POST',url,{maxPages:10},'admin_token')).data.maxPages,10);
  assert.equal((await req('POST',url,{maxPages:11},'admin_token')).status,400);
  console.log('ESPN inventory, tenant isolation, plan cap and super-admin permission checks PASS (mock Floot)');
 }finally{
  if(server)await new Promise(r=>server.close(r));
  global.fetch=oldFetch;
  if(oldSecret===undefined)delete process.env.VSP_SOCIAL_BRIDGE_SECRET;else process.env.VSP_SOCIAL_BRIDGE_SECRET=oldSecret;
 }
});

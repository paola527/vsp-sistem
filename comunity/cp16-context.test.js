'use strict';
 const {test}=require('node:test'),assert=require('node:assert/strict');
 const {businessContext,validateSelection}=require('./cp16-context');
 const tenant={id:'3',role:'owner',brands:[{id:'4'}]};
 function fixture(limit=2){
  const platforms=['facebook','instagram','tiktok','youtube','telegram','whatsapp'];
  const networks=platforms.map((platform,i)=>({platform,accounts:[{name:platform,accountId:String(i+1),validity:'identity_verified'}]}));
  return {tenant,registry:{networks,tenantId:'3'},inventory:{planPageLimit:limit,unlimitedPages:limit===null,canManagePages:true,pages:[
   {fb_page_id:'1',page_name:'Tienda',brand_id:'4',selected:true}
  ]},instagram:[{ig_user_id:'2',fb_page_id:'1'}]};
 }
 test('UI12/19 CP16 uses Floot plan, verified choices and unified Meta parent; never a client quota',()=>{
  for(const n of [1,2,3,5,8,10,null]){
   const f=fixture(n),c=businessContext(f);
   assert.equal(c.networks.length,6);assert.equal(c.options.length,5);assert.equal(c.options[0].accounts.length,2);
   assert.equal(c.limit,n||'unlimited');
   const keys=['facebook:1','tiktok:3','telegram:5','youtube:4'];
   const result=validateSelection(c,tenant,{keys,limit:999,brandId:'4',confirmed:true});
   if(n&&n<4)assert.equal(result.error,'PLAN_PAGE_LIMIT');
   else {assert.equal(result.channels.length,3);assert.deepEqual(result.selectedPageIds,['1'])}
   assert.equal(validateSelection(c,tenant,{keys:['facebook:9']}).error,'UNVERIFIED_ACCOUNT');
   assert.equal(validateSelection(c,tenant,{keys:['facebook:1','facebook:1']}).error,'INVALID_SELECTION');
  }
  const f=fixture(8);
  assert.equal(validateSelection(businessContext(f),tenant,{keys:['telegram:5'],brandId:'9',confirmed:true}).error,'BRAND_NOT_AUTHORIZED');
  f.inventory.canManagePages=false;
  assert.equal(validateSelection(businessContext(f),tenant,{keys:['facebook:1']}).error,'MANAGE_ROLE_REQUIRED');
  f.registry.tenantId='7';assert.throws(()=>businessContext(f),/MISMATCH/);
 });
 test('UI18/20 CP16 local unlink, loss and expiry clear active files from memory only',async()=>{
  const {reconcile}=await import('./cp16/connections.mjs');
  const f=fixture(),c=businessContext(f);
  const s={tenant,accounts:c.options[0].accounts,choices:[c.options[0]],active:c.options[0],items:[{id:1}],screen:'gallery'};
  reconcile(s,c);assert.equal(s.items.length,1);
  f.disabled=['facebook:1'];
  assert.deepEqual(businessContext(f).options[0].accounts.map(a=>a.platform),['instagram']);
  for(const n of f.registry.networks)n.accounts[0].validity='expired_or_revoked';
  reconcile(s,businessContext(f));assert.equal(s.screen,'net');assert.equal(s.active,null);assert.equal(s.items.length,0);
 });
 test('UI10/11 CP16 no session or malformed input never reaches registration, login, reset or operations',async t=>{
  const server=require('../vsp-stage-entrypoint').createStageApp().listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port+'/api/comunity/';
  for(const p of ['login','register','password-reset/request','password-reset/confirm','tenants/3/cp16/select','tenants/3/cp16/meta-link']){
   const r=await fetch(url+p,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
   assert.equal(r.status,p.startsWith('tenants')?401:400);
  }
 });

 test('ER-09 requires affirmative confirmation for additions and counts disconnected pages permanently',()=>{
  const f=fixture(3);f.inventory.pages.push({fb_page_id:'7',page_name:'Nueva',brand_id:'4',selected:false});
  f.registry.networks[0].accounts.push({accountId:'7',name:'Nueva',validity:'identity_verified'});
  f.disabled=['facebook:1','instagram:2'];
  const c=businessContext(f);
  assert.equal(c.occupied,1);
  assert.equal(validateSelection(c,tenant,{keys:['facebook:7']}).error,'DEFINITIVE_CONFIRMATION_REQUIRED');
  assert.equal(validateSelection(c,tenant,{keys:['facebook:7'],confirmed:'true'}).error,'DEFINITIVE_CONFIRMATION_REQUIRED');
  assert.deepEqual(validateSelection(c,tenant,{keys:['facebook:7'],confirmed:true}).selectedPageIds,['7']);
  f.inventory.planPageLimit=1;
  assert.equal(validateSelection(businessContext(f),tenant,{keys:['facebook:7'],confirmed:true}).error,'PLAN_PAGE_LIMIT');
  f.inventory.planPageLimit=3;
  assert.deepEqual(validateSelection(businessContext(f),tenant,{keys:['facebook:7'],confirmed:true}).selectedPageIds,['7']);
 });
 test('ER-09 business choices are recovered from authoritative state after login',async()=>{
  const {reconcile}=await import('./cp16/connections.mjs');const f=fixture(3);const s={tenant,screen:'net',choices:[],accounts:[]};
  reconcile(s,businessContext(f));assert.equal(s.choices[0].key,'facebook:1');
 });

test('VP09: WhatsApp uses authoritative tenant and brand assignment, capacity and verified identity',()=>{
 const f=fixture(2);
 const c=businessContext(f);
 const w=c.options.find(x=>x.key==='whatsapp:6');
 assert.equal(w.managed,false);
 assert.equal(validateSelection(c,tenant,{keys:[w.key],brandId:'4'}).error,'DEFINITIVE_CONFIRMATION_REQUIRED');
 assert.deepEqual(validateSelection(c,tenant,{keys:[w.key],brandId:'4',confirmed:true}).channels,[{platform:'whatsapp',accountId:'6',brandId:'4'}]);
 assert.equal(validateSelection(c,tenant,{keys:[w.key],brandId:'9',confirmed:true}).error,'BRAND_NOT_AUTHORIZED');
 f.inventory.channels=[{platform:'whatsapp',account_id:'6',brand_id:'4'}];
 const managed=businessContext(f);
 assert.equal(managed.occupied,2);assert.equal(managed.options.find(x=>x.key===w.key).managed,true);
 f.inventory.channels[0].brand_id='9';
 assert.equal(businessContext(f).options.some(x=>x.key===w.key),false);
 f.inventory.channels[0].brand_id='4';f.registry.networks[5].accounts[0].validity='expired_or_revoked';
 assert.equal(businessContext(f).options.some(x=>x.key===w.key),false);
});

'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const adapter=fs.readFileSync(path.join(__dirname,'..','vsp-comunity-reorganization-stage.js'),'utf8');
test('STAGE DOM: all static controls wired; navigation, account, calendar, busy guard',async()=>{
 const dom=new JSDOM(html,{url:'https://vsp-sistem-bridge-stage.onrender.com/',runScripts:'outside-only'});
 const w=dom.window,d=w.document,$=id=>d.getElementById(id);const errors=[];
 w.addEventListener('error',e=>errors.push(e.message));
 w.HTMLElement.prototype.scrollIntoView=function(){};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.fetch=async(input)=>{
  const pathname=new URL(String(input)).pathname;
  if(pathname==='/api/comunity/status')return {ok:true,status:200,json:async()=>({ok:true,databaseConfigured:true})};
  return {ok:false,status:401,json:async()=>({ok:false})};
 };
 try{
  for(const script of d.querySelectorAll('script:not([src])'))w.eval(script.textContent);
  await new Promise(r=>setTimeout(r,10));w.eval(adapter);
  // Signed-out visitors can prepare a prompt. Generation requires a verified account and quota.
  assert.equal($('copy').disabled,false);
  assert.equal($('creative-generate').hidden,true);
  assert.equal($('creative-enter').hidden,false);
  assert.ok($('creative-enter').href.endsWith('/cp-ui-16?studio=1#acceso'));
  assert.equal($('approve').hidden,true);
  assert.equal(d.querySelectorAll('.vsp-carousel>a').length,5);
  for(const id of ['creative-generate','creative-regenerate','creative-edit','creative-animate','vsp-save-gallery'])
   assert.equal($(id).disabled,true,id);
  for(const form of d.querySelectorAll('form'))assert.equal(typeof form.onsubmit,'function',form.id);
  const tracked=['vsp-show-all','cv-header-meta-connect','cv-header-account','cv-header-logout','vsp-store-load'];
  for(const b of d.querySelectorAll('button[id]')){
   if(b.type==='submit')assert.ok(b.form&&typeof b.form.onsubmit==='function',b.id);
   else if(!tracked.includes(b.id))assert.equal(typeof b.onclick,'function',b.id);
  }
  for(const [hash,id] of [['#studio','studio'],['#calendario','calendario'],['#publicidad-pausada','publicidad-pausada'],['#comunity','comunity']]){
   d.querySelector('a[href="'+hash+'"]').click();assert.ok($(id).classList.contains('vsp-module-active'),hash);
  }
  $('vsp-show-all').click();assert.equal($('vsp-main').dataset.vspExpanded,'false');
  $('cv-forgot-password').click();assert.equal($('cv-password-reset').hidden,false);
  $('cv-reset-back').click();assert.equal($('cv-password-reset').hidden,true);
  $('cv-header-account').click();assert.equal($('vsp-main').dataset.vspPane,'account');
  $('nextMonth').click();$('prevMonth').click();$('today').click();assert.ok($('day').value);$('allDays').click();assert.equal($('day').value,'');
  const sel=$('cv-tenant');sel.replaceChildren(new w.Option('A','a'),new w.Option('B','b'));sel.value='a';
  await new Promise(r=>setTimeout(r,10));sel.disabled=true;
  const cards=$('cv-business-cards').querySelectorAll('button');
  assert.equal(cards.length,2);cards[1].click();assert.equal(sel.value,'a','dynamic card must not bypass disabled tenant selector');
  // Exercise the public tenant-change handler; renderNetworks is private to the app closure.
  sel.disabled=false;sel.value='b';sel.dispatchEvent(new w.Event('change',{bubbles:true}));
  await new Promise(r=>setTimeout(r,10));
  $('cv-net-available-tab').click();
  assert.equal($('cv-net-available').hidden,false);
  assert.equal($('cv-net-connected').hidden,true);
  assert.equal($('cv-net-available-tab').textContent,'Sin conectar (12)');
  assert.equal($('cv-net-connected-tab').textContent,'Conectadas (0)');
  assert.equal($('cv-net-available').querySelectorAll('button').length,12);
  const icons=[...d.querySelectorAll('[data-network-icon]')];
  assert.equal(icons.length,12);assert.equal(new Set(icons.map(i=>i.dataset.networkIcon)).size,12);
  for(const i of icons){assert.equal(i.namespaceURI,'http://www.w3.org/2000/svg');assert.ok(i.querySelector('path').getAttribute('d').length>20);assert.equal(i.parentElement.getAttribute('aria-hidden'),'true');}
  assert.deepEqual(errors,[]);
  console.log('STAGE DOM wiring: '+d.querySelectorAll('form').length+' forms; '+d.querySelectorAll('button[id]').length+' named buttons; navigation and busy guard.');
 }finally{w.close();}
});

test('STAGE DOM: owner disconnects one account, preserves siblings, blocks non-owner and stale tenant',async()=>{
 const dom=new JSDOM(html,{url:'https://vsp-sistem-bridge-stage.onrender.com/',runScripts:'outside-only'});
 const w=dom.window,d=w.document,$=id=>d.getElementById(id);
 const wait=()=>new Promise(r=>setTimeout(r,20));
 const account=id=>({accountId:id,name:'Account '+id,validity:'identity_verified'});
 const networks=accounts=>[{platform:'youtube',status:'registered',linkAvailable:true,accounts}];
 const calls=[];let release;
 w.confirm=()=>true;
 w.fetch=async(input,opts)=>{
  const path=new URL(String(input)).pathname;
  if(path==='/api/comunity/status')return {ok:true,status:200,json:async()=>({ok:true,databaseConfigured:true})};
  if(path.endsWith('/networks/youtube/disconnect')){
   calls.push({path,body:JSON.parse(opts.body)});
   if(release===null)await new Promise(r=>{release=r;});
   return {ok:true,status:200,json:async()=>({ok:true,disconnected:true,removed:true,providerRevoked:false})};
  }
  if(path.endsWith('/network-registry'))return {ok:true,status:200,json:async()=>({ok:true,tenantId:'a',networks:networks([account('2')])})};
  return {ok:false,status:401,json:async()=>({ok:false})};
 };
 try{
  for(const script of d.querySelectorAll('script:not([src])'))w.eval(script.textContent.replace("    cvEl('net-connected-tab').onclick=", "    window.__networkFixture=(id,role,data)=>{tenants=[{id,role}];cvEl('tenant').replaceChildren(new Option(id,id));tenantRevision++;netRegistry=data;renderNetworks();};\n    cvEl('net-connected-tab').onclick="));
  await wait();
  const seed=(id,role,accounts)=>w.__networkFixture(id,role,networks(accounts));
  const buttons=()=>[...$('cv-net-connected').querySelectorAll('button[aria-label^="Desconectar "]')];
  seed('a','member',[account('1')]);assert.equal(buttons()[0].disabled,true);
  seed('a','owner',[account('1'),account('2')]);
  assert.equal(buttons().length,2);
  w.confirm=()=>false;await buttons()[0].onclick();assert.equal(calls.length,0);
  w.confirm=()=>true;await buttons()[0].onclick();
  assert.deepEqual(calls,[{path:'/api/comunity/tenants/a/networks/youtube/disconnect',body:{accountId:'1',confirm:true}}]);
  assert.equal(buttons().length,1);assert.match(buttons()[0].getAttribute('aria-label'),/Account 2/);assert.equal(buttons()[0].disabled,false);
  release=null;
  const pending=buttons()[0].onclick();await wait();assert.equal(typeof release,'function');
  seed('b','owner',[account('3')]);release();await pending;
  assert.equal(buttons().length,1);assert.match(buttons()[0].getAttribute('aria-label'),/Account 3/);
 }finally{w.close();}
});

test('STAGE DOM: configured networks are enabled after initial authenticated load and business switch',async()=>{
 const dom=new JSDOM(html,{url:'https://vsp-sistem-bridge-stage.onrender.com/',runScripts:'outside-only'});
 const w=dom.window,d=w.document,$=id=>d.getElementById(id);
 const all=['facebook','instagram','tiktok','whatsapp','youtube','google','linkedin','x','pinterest','threads','telegram','snapchat'];
 const ok=data=>({ok:true,status:200,json:async()=>({ok:true,...data})});
 w.fetch=async(input)=>{
  const path=new URL(String(input)).pathname;
  if(path.endsWith('/status'))return ok({databaseConfigured:true});
  if(path==='/api/comunity/tenants')return ok({tenants:[{id:'a',name:'A',role:'owner'},{id:'b',name:'B',role:'owner'}]});
  const m=path.match(/\/tenants\/(a|b)\/(.+)$/);
  if(m){const [,id,route]=m;
   if(route==='brands')return ok({brands:[{id:'brand',name:'Brand'}]});
   if(route==='pages')return ok({pages:[]});
   if(route==='instagram')return ok({instagram:[]});
   if(route==='meta-page-inventory')return ok({pages:[],planPageLimit:3});
   if(route==='network-registry')return ok({tenantId:id,networks:all.map(platform=>({platform,status:'not_registered',accounts:[],linkAvailable:platform!=='x'}))});
   if(route==='calendar')return ok({rows:[]});
  }
  return {ok:false,status:401,json:async()=>({ok:false})};
 };
 const wait=async()=>{for(let i=0;i<100&&$('cv-tenant').disabled;i++)await new Promise(r=>setTimeout(r,5));assert.equal($('cv-tenant').disabled,false);};
 const assertButtons=()=>{const rows=[...$('cv-net-available').children];assert.equal(rows.length,12);for(const row of rows){const key=row.querySelector('[data-network-icon]').dataset.networkIcon;assert.equal(row.querySelector('button').disabled,key==='x',key);}};
 try{
  for(const script of d.querySelectorAll('script:not([src])'))w.eval(script.textContent);
  await wait();assert.equal($('cv-tenant').value,'a');assertButtons();
  $('cv-tenant').value='b';$('cv-tenant').dispatchEvent(new w.Event('change',{bubbles:true}));
  await wait();assert.equal($('cv-tenant').value,'b');assertButtons();
 }finally{w.close();}
});


test('STAGE DOM: an authorized platform permits reconnecting another account without unlinking existing siblings',async()=>{
 const dom=new JSDOM(html,{url:'https://vsp-sistem-bridge-stage.onrender.com/',runScripts:'outside-only'});
 const w=dom.window,d=w.document,$=id=>d.getElementById(id),calls=[];
 const registry=[{platform:'youtube',status:'registered',linkAvailable:true,accounts:[{accountId:'2',name:'Existing channel',validity:'identity_verified'}]}];
 w.fetch=async(input,opts)=>{
  const url=new URL(String(input));
  if(url.pathname.endsWith('/status'))return {ok:true,status:200,json:async()=>({ok:true,databaseConfigured:true})};
  if(url.pathname.endsWith('/networks/youtube/connect')){calls.push({path:url.pathname,method:opts.method,body:JSON.parse(opts.body)});return {ok:false,status:503,json:async()=>({ok:false,code:'PROVIDER_NOT_CONFIGURED'})};}
  return {ok:false,status:401,json:async()=>({ok:false})};
 };
 try{
  for(const script of d.querySelectorAll('script:not([src])'))w.eval(script.textContent.replace("    cvEl('net-connected-tab').onclick=", "    window.__networkFixture=(id,data)=>{tenants=[{id,role:'owner'}];cvEl('tenant').replaceChildren(new Option(id,id));tenantRevision++;netRegistry=data;renderNetworks();};\n    cvEl('net-connected-tab').onclick="));
  await new Promise(r=>setTimeout(r,20));
  w.__networkFixture('a',registry);
  const find=()=>[...$('cv-net-connected').querySelectorAll('button')].find(b=>b.textContent==='Enlazar otra cuenta');
  const old=find();assert.ok(old);assert.equal(old.disabled,false);await old.onclick();
  assert.deepEqual(calls,[{path:'/api/comunity/tenants/a/networks/youtube/connect',method:'POST',body:{}}]);
  assert.match($('cv-net-connected').textContent,/Existing channel/);assert.equal(find().disabled,false);
  w.__networkFixture('b',registry);await old.onclick();assert.equal(calls.length,1,'stale detached button cannot authorize another business');
 }finally{w.close();}
});

test('GF: brand drafts accessible from plan and network views without assigning capacity',async()=>{
 const {planView,networkView}=await import('./cp16/views.mjs');
 const tenant={id:'77',role:'owner',brands:[{id:'10'}]};
 const state={tenant,tenants:[tenant],accounts:[],options:[]};
 for(const view of [planView,networkView]){
  tenant.role='owner';
  assert.ok(view(state,[]).includes('/?negocio=77#studio'));
  tenant.role='reader';
  assert.ok(!view(state,[]).includes('/?negocio=77#studio'));
 }
 assert.equal(state.limit,undefined);
});

test('GF: owner can open plan selection without losing a draft or preselecting capacity',async()=>{
 const {estudio}=await import('./cp16/estudio.mjs');
 const state={screen:'ads',tenant:{id:'24',role:'owner'},studio:{open:true,quota:{plan:null},prompt:'Mi idea'}};
 assert.match(estudio(state),/cuenta=24#planes/);
 assert.match(estudio(state),/Mi idea/);
 assert.doesNotMatch(estudio(state),/capacity=/);
 state.tenant.role='admin';assert.doesNotMatch(estudio(state),/data-plan-link/);
 state.tenant.role='owner';state.studio.quota={plan:'V1',remaining:1,limit:2};
 assert.doesNotMatch(estudio(state),/data-plan-link/);
});


test('LP2B shared studio binds visitor controls to the public adapter and opens save only on Guardar',async()=>{
 const {estudio,bindEstudio}=await import('./cp16/estudio.mjs');
 const dom=new JSDOM('<div id="root"></div>',{url:'https://vsp-sistem-bridge-stage.onrender.com/landing'});
 const root=dom.window.document.getElementById('root');
 const state={guest:true,screen:'ads',accounts:[],items:[],studio:{channels:[],targets:[],prompt:'',quota:{remaining:3,limit:3},drafts:[]}};
 let saves=0,generations=0;
 const api={generate:async(idea,aspectRatio)=>{generations++;return {id:'demo',idea,aspectRatio,url:'data:image/png;base64,AAAA',type:'image',revisions:0,quota:{remaining:0,limit:3},drafts:[{id:'demo',name:idea}]}},save:async()=>{saves++;return {pending:true}}};
 const originalRAF=globalThis.requestAnimationFrame;globalThis.requestAnimationFrame=()=>0;
 const ctx={api,notice:()=>{},live:()=>true,sameSession:()=>true,render(){root.innerHTML=estudio(state);bindEstudio(root,state,ctx)}};
 try{
  ctx.render();
  const input=root.querySelector('[data-field=prompt]');input.value='Mi flyer';input.oninput();
  root.querySelector('[data-studio=generate]').click();await new Promise(r=>setImmediate(r));
  assert.equal(generations,1);assert.equal(saves,0);
  assert.ok(root.querySelector('[data-studio=edit]'));assert.ok(root.querySelector('[data-studio=animate-preview]'));
  root.querySelector('[data-studio=save]').click();await new Promise(r=>setImmediate(r));
  assert.equal(saves,1);assert.equal(state.studio.preview.saved,undefined);assert.equal(state.studio.quota.remaining,0);
 }finally{globalThis.requestAnimationFrame=originalRAF;dom.window.close()}
});

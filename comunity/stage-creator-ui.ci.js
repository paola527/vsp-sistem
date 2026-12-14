'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
const ready = {
  canCreate:true, ownerName:'Ana',
  permissions:{pages_show_list:{requested:true,granted:true,usable:true},
    pages_manage_metadata:{requested:true,granted:true,usable:null}}
};

async function openCreator(t, respond = () => ({canCreate:false})) {
  const dom = new JSDOM(source('index.html'), {
    url:'https://vsp-sistem-bridge-stage.onrender.com/?red=creador#cv-accounts', runScripts:'outside-only',
    pretendToBeVisual:true
  });
  const w = dom.window, $ = id => w.document.getElementById(id), calls=[], errors=[];
  t.after(() => { w.close(); assert.deepEqual(errors,[]); });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.addEventListener('error', e => errors.push(e.message));
  const ok = data => ({ok:true,status:200,json:async()=>({ok:true,...data})});
  w.fetch = async (url, init) => {
    const pathname = new URL(url).pathname;
    if(pathname.endsWith('/status'))return ok({});
    if(pathname==='/api/comunity/tenants')return ok({tenants:[{id:'1',name:'Negocio A',role:'owner'},{id:'2',name:'Negocio B',role:'owner'}]});
    const match=pathname.match(/\/tenants\/([12])\/(.+)$/);
    if(match){
      const [,tenant,route]=match;
      if(route.startsWith('meta-presence/')||route==='meta/connect'){
        const call={tenant,route,body:init.body&&JSON.parse(init.body)};
        calls.push(call);
        return ok(await respond(call));
      }
      if(route==='brands')return ok({brands:[{id:'7'+tenant,name:'B'+tenant}]});
      if(route==='pages')return ok({pages:[]});
      if(route==='meta-page-inventory')return ok({pages:[],planPageLimit:2});
      if(route==='instagram')return ok({instagram:[]});
      if(route==='network-registry')return ok({tenantId:tenant,networks:[]});
      if(route==='creations')return ok({creations:[{id:'80',approved:true,idea:'Sol',image_url:image},{id:'81',approved:false,idea:'Hidden',image_url:image}]});
      if(route==='calendar')return ok({rows:[]});
    }
    return {ok:false,status:401,json:async()=>({ok:false})};
  };
  for (const script of w.document.querySelectorAll('script:not([src])'))w.eval(script.textContent);
  w.eval(source('vsp-comunity-reorganization-stage.js'));
  const change = (id,value,event='change') => { $(id).value=value; $(id).dispatchEvent(new w.Event(event,{bubbles:true})); };
  for(let n=0;n<50&&!$('cv-presence')?.open;n++)await tick();
  await tick();
  assert.ok($('cv-presence')?.open && $('cv-meta-tools')?.open);
  assert.equal($('cv-presence').hidden,false);
  return {w,$,calls,change};
}

test('Creator • assisted flow reuses approved gallery, copies text, clears private drafts on switch',async t=>{
  const {w,$,calls,change}=await openCreator(t);
  assert.equal($('cp-assist').href,'https://www.facebook.com/pages/create/');
  assert.match($('cp-assist').rel,/noopener/);
  assert.equal($('cp-automatic').hidden,true);
  const name='Sol <img src=x>';
  change('cp-name',name,'input');change('cp-category','Restaurante','input');change('cp-about','Cocina local','input');
  assert.equal($('cp-preview-name').textContent,name);
  assert.equal($('cp-preview-name').children.length,0);
  assert.equal($('cp-cover-gallery').options.length,2);
  change('cp-cover-gallery','80');
  assert.equal($('cp-cover-save').href,image);
  let copied;
  w.navigator.clipboard={writeText:async text=>{copied=text;}};
  $('cp-copy').click();await tick();
  assert.equal(copied,[name,'Restaurante','Cocina local'].join('\n'));
  $('cp-prepare').click();$('cp-create').click();
  assert.ok(calls.every(c=>c.route==='meta-presence/readiness'));
  change('cv-tenant','2');await tick();
  assert.equal($('cp-name').value,'');assert.equal($('cp-cover-save').hasAttribute('href'),false);
  assert.equal($('cp-preview-name').textContent.includes(name),false);
});

test('Creator • opt-in is separate, sync preserves draft, stale grant cannot enable a different tenant',async t=>{
  let release,late=false;
  const {w,$,calls,change}=await openCreator(t,({tenant,route})=>{
    if(route==='meta/connect')return {authUrl:'https://www.facebook.com/v27.0/dialog/oauth'};
    if(late&&tenant==='1'&&route==='meta-presence/readiness')return new Promise(r=>{release=r;});
    return {canCreate:false};
  });
  const popup={closed:false,location:{assign:()=>{}},close:()=>{}};
  w.open=()=>popup;
  change('cp-name','Solar','input');
  $('cp-authorize').click();assert.ok(!calls.find(c=>c.route==='meta/connect'));
  $('cp-opt-in').click();$('cp-authorize').click();await tick();
  assert.deepEqual(calls.find(c=>c.route==='meta/connect')?.body,{brandId:'71',presenceConsent:true});
  w.dispatchEvent(new w.MessageEvent('message',{origin:w.location.origin,source:popup,data:{type:'VSP_META_SYNCED',count:1}}));
  await tick();await tick();
  assert.equal($('cp-name').value,'Solar');
  late=true;$('cp-check').click();await tick();assert.ok(release);
  change('cv-tenant','2');await tick();release(ready);await tick();
  assert.equal($('cp-automatic').hidden,true);
  assert.equal($('cp-name').value,'');
  assert.ok(!calls.find(c=>c.route==='meta-presence/categories'));
});

test('Creator • preparation cannot publish, edits invalidate consent and repeated clicks send exactly once',async t=>{
  const {w,$,calls,change}=await openCreator(t,({route})=>{
    if(route==='meta-presence/readiness')return ready;
    if(route==='meta-presence/categories')return {categories:[{apiName:'RESTAURANT',name:'Restaurante'}]};
    if(route==='meta-presence/prepare')return {confirmation:'only-this-draft',ownerName:'Ana'};
    if(route==='meta-presence/create')return {linked:false,pageId:'2345'};
  });
  $('cp-check').click();await tick();
  assert.equal($('cp-automatic').hidden,false);
  change('cp-name','Solar','input');change('cp-official','RESTAURANT');change('cp-about','Cocina local','input');
  $('cp-prepare').click();await tick();
  assert.match($('cp-summary').textContent,/Ana/);
  assert.match($('cp-summary').textContent,/Solar/);
  assert.match($('cp-summary').textContent,/Negocio A/);
  assert.match($('cp-review').textContent,/10 minutos/);
  assert.equal($('cp-create').disabled,true);
  $('cp-approve').click();change('cp-name','Solar Norte','input');
  $('cp-create').click();assert.equal(calls.filter(c=>c.route.endsWith('/create')).length,0);
  assert.equal($('cp-approve').checked,false);
  $('cp-prepare').click();await tick();
  $('cp-approve').click();$('cp-create').click();$('cp-create').click();await tick();
  const creates=calls.filter(c=>c.route.endsWith('/create'));
  assert.equal(creates.length,1);
  assert.deepEqual(creates[0].body,{brandId:'71',name:'Solar Norte',category:'RESTAURANT',about:'Cocina local',cover:'',logo:'',consent:true,confirmation:'only-this-draft'});
  assert.equal($('cp-approve').checked,false);
  assert.match($('cp-result').textContent,/sincroniza/i);
});

test('Creator • image limits, local grant removal and exact page-plan controls',async t=>{
  const {w,$,calls}=await openCreator(t,({route})=>{
    if(route==='meta-presence/revoke')return {localGrantRemoved:true};
    if(route==='meta-presence/categories')return {categories:[{apiName:'RESTAURANT',name:'Restaurante'}]};
    return ready;
  });
  const plan=$('cv-page-limit-admin').elements;
  assert.deepEqual(Array.from(plan.pagePlan.options,o=>o.value),['','1','2','3','5','8','10','unlimited']);
  assert.equal(plan.pagePlan.value,'');assert.equal(plan.maxPages,undefined);
  const upload=file=>{
    Object.defineProperty($('cp-logo-file'),'files',{value:[file],configurable:true});
    $('cp-logo-file').dispatchEvent(new w.Event('change'));
  };
  upload(new w.File([new Uint8Array(1536*1024+1)],'large.png',{type:'image/png'}));
  assert.match($('cp-media-status').textContent,/1.5 MB/);
  assert.equal($('cp-logo-save').hasAttribute('href'),false);
  upload(new w.File([Buffer.from(image.split(',')[1],'base64')],'small.png',{type:'image/png'}));
  for(let n=0;n<20&&!$('cp-logo-save').href;n++)await tick();
  assert.equal($('cp-logo-save').href,image);
  $('cp-logo-clear').click();assert.equal($('cp-logo-save').hasAttribute('href'),false);
  $('cp-forget').click();await tick();
  assert.equal($('cp-automatic').hidden,true);
  assert.match($('cp-access').textContent,/retirado/);
  assert.deepEqual(calls.find(c=>c.route.endsWith('/revoke')),{tenant:'1',route:'meta-presence/revoke',body:{}});
});

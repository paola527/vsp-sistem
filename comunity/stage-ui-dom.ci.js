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

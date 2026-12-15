'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.join(__dirname,'landing',n),'utf8');
test('independent landing: exact five capacities, existing access and fail-closed purchase',()=>{
 const html=read('index.html'),js=read('landing.mjs'),css=read('landing.css');
 assert.deepEqual([...html.matchAll(/name="capacity" value="(\d+)"/g)].map(m=>Number(m[1])),[1,3,5,8,10]);
 assert.match(html,/href="\/cp-ui-16#acceso"/);
 assert.match(html,/disabled>Comenzar<\/button>/);
 assert.match(js,/data\.grantsCapacity!==false/);
 assert.match(js,/cp16\/plan-request/);
 assert.match(js,/request\('register','POST'/);
 assert.match(css,/@media\(max-width:480px\)/);
 assert.ok(js.includes("visual.mjs")&&read("visual.mjs").includes("/cp-ui-16/globe.mjs"));
});

test('both public landing addresses serve one white subscription flow, with a separate login',async t=>{
 const server=require('../vsp-stage-entrypoint').createStageApp().listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port;
 const html=await (await fetch(url+'/landing')).text();
 const faq=html.split('<section id="faq">')[1];
 assert.ok(faq);
 assert.equal((faq.match(/<details>/g)||[]).length,10);
 assert.equal((html.match(/<details(?:\s[^>]*)?>/g)||[]).length,11);
 assert.match(html,/<details id="guest-options">/);
 assert.ok(html.indexOf('id="guest-options"')>html.indexOf('</form>',html.indexOf('id="guest-brief"')));
 assert.equal((html.match(/class="benefitrow"/g)||[]).length,6);
 assert.equal(html,await (await fetch(url+'/landing/visual.html')).text());
 assert.match(html,/id="coupon"/);
 assert.doesNotMatch(html,/<iframe\b|id="creative-frame"/);
 assert.match(html,/id="guest-register" method="post"/);
 assert.match(html,/id="guest-login" method="post" hidden/);
 for(const id of ['guest-kit','guest-cta','guest-color','guest-tone','guest-cancel','guest-refresh'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(read('guest.mjs'),/kitFields/);
 assert.doesNotMatch(read('landing.mjs'),/creative-frame|frame\.contentWindow|frame\.src/);
 const studio=await (await fetch(url+'/?landing=1')).text();
 for(const id of ['copy','creative-generate','creative-regenerate','approve','export','vsp-save-gallery','vsp-animate-form'])
  assert.ok(studio.includes('id="'+id+'"'),id);
 assert.doesNotMatch(html,/Maqueta visual|pendientes de definición|Sin conexiones ni cobros/);
 for(const p of ['plan-request','subscription']){
  const r=await fetch(url+'/api/comunity/tenants/3/cp16/'+p,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  assert.equal(r.status,401);
 }
 assert.equal((await fetch(url+'/cp-ui-16/comunitySubscriptions.tsx')).status,404);
});

test('anonymous creative landing controls and origin restriction',async t=>{
 const server=require('../vsp-stage-entrypoint').createStageApp().listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port;
 const html=await (await fetch(url+'/landing')).text();
 for(const id of ['guest-idea','guest-generate','guest-edit','guest-regenerate','guest-animate','guest-save','guest-register','guest-gallery'])assert.ok(html.includes('id="'+id+'"'),id);
 for(const asset of ['/landing/guest.mjs','/cp-ui-16/flyer.mjs','/cp-ui-16/design.mjs','/cp-ui-16/session.mjs'])assert.equal((await fetch(url+asset)).status,200,asset);
 assert.equal((await fetch(url+'/api/comunity/landing-creative/generate',{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://foreign.example'},body:'{}'})).status,403);
});

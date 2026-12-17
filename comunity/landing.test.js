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
 assert.equal((faq.match(/<details(?:\s[^>]*)?>/g)||[]).length,10);
 const demo=html.match(/<section id="frutanovelas-demo"[^>]*>[\s\S]*?<\/section>/)?.[0];
 assert.ok(demo,'Frutanovelas section exists');
 assert.equal((demo.match(/<details(?:\s[^>]*)?>/g)||[]).length,1);
 assert.match(demo,/<details[^>]*id="frutanovelas-example"/);
 assert.equal((html.match(/<details(?:\s[^>]*)?>/g)||[]).length,11);
 assert.ok(html.indexOf('id="guest-studio"')<html.indexOf('id="frutanovelas-demo"'));
 assert.ok(html.indexOf('id="frutanovelas-demo"')<html.indexOf('id="beneficios"'));
 assert.equal((html.match(/class="benefitrow"/g)||[]).length,6);
 assert.equal(html,await (await fetch(url+'/landing/visual.html')).text());
 assert.match(html,/id="coupon"/);
 assert.doesNotMatch(html,/<iframe\b|id="creative-frame"/);
 assert.match(html,/id="guest-register" method="post"/);
 assert.match(html,/id="guest-login" method="post" hidden/);
 assert.match(read('guest.mjs'),/import \{estudio,bindEstudio\} from '\/cp-ui-16\/estudio.mjs'/);
 assert.match(read('guest.mjs'),/root.innerHTML=estudio\(state\)/);
 assert.match(read('guest.mjs'),/bindEstudio\(root,state/);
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
 for(const id of ['guest-studio','guest-register','guest-gallery'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.doesNotMatch(html,/id="guest-(idea|generate|edit|regenerate|animate|save)"/);
 for(const asset of ['/landing/guest.mjs','/cp-ui-16/estudio.mjs','/cp-ui-16/main.css','/cp-ui-16/estudio.css','/cp-ui-16/design.css','/cp-ui-16/flyer.mjs','/cp-ui-16/design.mjs','/cp-ui-16/session.mjs'])assert.equal((await fetch(url+asset)).status,200,asset);
 assert.equal((await fetch(url+'/api/comunity/landing-creative/generate',{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://foreign.example'},body:'{}'})).status,403);
});


test('LP2B: shared creative controls; simplified member studio and guest-only options',async()=>{
 const {estudio}=await import('./cp16/estudio.mjs');
 const base={screen:'ads',accounts:[],studio:{channels:[],targets:[],prompt:'',quota:{remaining:3,limit:3}}};
 const member=estudio({...base,studio:{...base.studio,quota:{remaining:3,limit:3,plan:'V3'}}});
 const guest=estudio({...base,guest:true,studio:{...base.studio}});
 for(const selector of ['data-field="prompt"','data-pick','data-voice','data-studio="generate"','data-field="visualStyle"']){
  assert.ok(member.includes(selector),selector);assert.ok(guest.includes(selector),selector);
 }
 for(const selector of ['class="idea-more"','data-studio="refresh"','data-field="ratio"','data-logo','data-tint','data-style']){
  assert.ok(!member.includes(selector),selector);assert.ok(guest.includes(selector),selector);
 }
 for(const field of ['cta','background','tone'])assert.ok(guest.includes('data-field="'+field+'"'));
 assert.match(guest,/3 de 3 generaciones gratuitas/);
 const preview={id:'1',url:'data:image/png;base64,AAAA',type:'image',idea:'Demo',revisions:0};
 for(const state of [{...base,studio:{...base.studio,preview}},{...base,guest:true,studio:{...base.studio,preview}}]){
  const view=estudio(state);
  for(const action of ['edit','regenerate','animate-preview','save','new'])assert.ok(view.includes('data-studio="'+action+'"'),action);
 }
 assert.match(estudio({...base,guest:true,studio:{...base.studio,quota:{remaining:0,limit:3}}}),/data-studio="generate"[\s\S]*?disabled/);
});
test('LP2B: guest transport uses existing server quota, no private API or save before explicit action',async()=>{
 const {guestStudioClient}=await import('./cp16/flyer.mjs');
 const calls=[];let saves=0;
 const api=guestStudioClient(async()=>{saves++;return {pending:true}},async(path,opts)=>{
  calls.push([path,opts]);return {ok:true,json:async()=>({ok:true,pieces:[],remaining:3,kit:{},claimed:false})};
 });
 assert.equal((await api.list()).quota.remaining,3);
 assert.equal(saves,0);
 assert.equal((await api.save()).pending,true);assert.equal(saves,1);
 assert.equal(calls.length,1);assert.equal(calls[0][0],'/api/comunity/landing-creative');
});
test('LP2B: visitor can save after spending all three generations; member quota remains protected',async()=>{
 const {estudio}=await import('./cp16/estudio.mjs');
 const studio={channels:[],targets:[],prompt:'Demo',quota:{remaining:0,limit:3},preview:{id:'third',url:'data:image/png;base64,AAAA',type:'image',idea:'Demo',revisions:0}};
 const button=(html,id)=>html.match(new RegExp('<button[^>]*data-studio="'+id+'"[^>]*>'))?.[0];
 const guest=estudio({screen:'ads',guest:true,accounts:[],studio:{...studio}});
 assert.ok(button(guest,'save'));assert.doesNotMatch(button(guest,'save'),/\bdisabled\b/);
 for(const id of ['edit','regenerate'])assert.match(button(guest,id),/\bdisabled\b/);
 const member=estudio({screen:'ads',accounts:[],studio:{...studio}});
 assert.match(button(member,'save'),/\bdisabled\b/);
});

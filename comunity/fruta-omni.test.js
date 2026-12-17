'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {scene,probe}=require('./fruta/omni');
test('Omni makes a single bounded POST and reads model video only',async()=>{
 let count=0;
 const send=async(url,opts)=>{
  count++;assert.equal(opts.method,'POST');
  assert.deepEqual(JSON.parse(opts.body).response_format,{type:'video',duration:'3s',resolution:'360p',aspect_ratio:'9:16'});
  return {ok:true,json:async()=>({status:'completed',steps:[{type:'model_output',content:[{type:'video',mime_type:'video/mp4',data:Buffer.from('0000ftyp').toString('base64')}]}],usage:{total_tokens:6010}})};
 };
 assert.equal((await scene('test','mock',send)).tokens,6010);
 assert.equal(count,1);
 await assert.rejects(scene('test','mock',async()=>{count++;return {ok:false,status:429}}),/HTTP_429/);
 assert.equal(count,2);
});
test('One audit even on repeated starts and provider failure',async t=>{
 t.mock.method(console,'info',()=>{});
 t.mock.method(Date,'now',()=>Date.parse('2026-12-17T15:00:00Z'));
 let claimed=false,n=0;
 const pool={query:async sql=>{
  if(sql.startsWith('INSERT')&&!claimed){claimed=true;return {rows:[{}]}}
  return {rows:[]};
 }};
 const run=until=>probe(pool,{VSP_OMNI_PROBE_UNTIL:until,GEMINI_API_KEY:'mock'},async()=>{n++;throw Error('timeout')});
 await run('2026-12-17T14:59:00Z');assert.equal(n,0);
 await Promise.all([1,2].map(()=>run('2026-12-17T15:15:00Z')));
 assert.equal(n,1);
});
test('The commercial quote covers margin and fees and requires all inputs',()=>{
 const {quote,pricing,live}=require('./fruta/credits');
 assert.deepEqual(quote(['200','1000','400','300']),{units:10,cents:2675,seconds:3});
 assert.equal(quote(['200','1000','9000','300']),null);
 assert.equal(pricing({VSP_FRUTA_LIVE_CREDITS:'true'}),null);
 assert.equal(live({VSP_FRUTA_LIVE_CREDITS:'true',VSP_FRUTA_TEST_CREDITS:'true'}),false);
});
test('Ordinary accounts lack the Google balance controls by default',async()=>{
 const {estudio}=await import('./cp16/estudio.mjs');
 const s={items:[],active:{key:'telegram:1',brandId:'1'},tenant:{role:'owner'},screen:'ads'};
 estudio(s);
 Object.assign(s.studio.fruit,{summary:{scenes:1,seconds:9,frames:270},script:{metadata:{aspect_ratio:'9:16'},scenes:[{duration:'9s',caption:'Hola'}]}});
 assert.doesNotMatch(estudio(s),/fruit-direct|fruit-ring/);
 s.providerAdmin=true;
 assert.match(estudio(s),/fruit-direct/);
 assert.match(estudio(s),/fruit-ring/);
});
test('Three dialogue lines request one 9s video without retries',async()=>{
 let calls=0;
 await assert.rejects(scene('a / b / c','mock',async(url,opts)=>{
  calls++;assert.equal(JSON.parse(opts.body).response_format.duration,'9s');
  return {ok:false,status:429};
 },9),/HTTP_429/);
 assert.equal(calls,1);
 await assert.rejects(scene('x','mock',null,12),/OMNI_INPUT/);
});
test('Advertising separates Google billing from VSP credits and accepts plain dialogue',async()=>{
 const {estudio}=await import('./cp16/estudio.mjs');
 const s={items:[],active:{key:'telegram:1',brandId:'1'},tenant:{role:'owner'},screen:'ads'};
 assert.doesNotMatch(estudio(s),/aistudio.google.com|JSON/);
 s.providerAdmin=true;
 s.studio.fruit.wallet={enabled:false};
 assert.match(estudio(s),/aistudio\.google\.com\/billing/);
 assert.match(estudio(s),/tienda VSP está desactivada/);
 assert.match(estudio(s),/Consultar créditos VSP del negocio/);
});
test('Pizza and fork reach Gemini without forced fruit characters',async()=>{
 const {fruitScript}=await import('./cp16/estudio.mjs');
 const {directPrompt}=require('./fruta/routes');
 const f={visual:'Una pizza con un tenedor',text:'La pizza pregunta ¿Quién tiene hambre?',title:'Cena',ratio:'9:16'};
 for(const visual of [f.visual,'']){
  const script=fruitScript({...f,visual});
  const input=directPrompt(script);
  assert.match(input,/pizza/);
  if(visual)assert.match(input,/tenedor/);
  assert.doesNotMatch(input,/Manzana|Pera|apple|pear/i);
  assert.equal((await require('./frutanovelas-offline').validateScript(script)).seconds,9);
 }
});
test('A scoped owner can use Gemini without global admin or cross-tenant access',async()=>{
 const {eligible}=require('./fruta/access');
 const session={source:'comunity',roleAuthority:'floot',role:'tenant',viewerId:'123',tenants:[{id:'45',role:'owner'},{id:'46',role:'owner'}]};
 const env={VSP_FRUTA_OWNER_SCOPE:'123:45'};
 assert.equal(eligible(session,'45',env),true);
 assert.equal(require('./admin-providers').allowed(session),false);
 assert.equal(eligible(session,'45',{}),false);
 assert.equal(eligible(session,'46',env),false);
 for(const patch of [{source:'qa'},{roleAuthority:null},{viewerId:'124'},{tenants:[{id:'45',role:'admin'}]}])
  assert.equal(eligible({...session,...patch},'45',env),false);
 const {estudio,fruitScript}=await import('./cp16/estudio.mjs');
 const s={items:[],active:{key:'telegram:1',brandId:'1'},tenant:{role:'owner',fruitDirect:true},screen:'ads'};
 estudio(s);
 const f=s.studio.fruit;
 f.visual='Pizza y tenedor';f.script=fruitScript(f);f.summary={seconds:9,scenes:1,frames:270};
 assert.match(estudio(s),/fruit-direct/);
 assert.doesNotMatch(estudio(s),/fruit-create|Súper Admin/);
 f.access=false;
 assert.doesNotMatch(estudio(s),/fruit-direct|fruit-create/);
});

test('Nine seconds and 500 characters reach the original provider without truncation',async()=>{
 const {fruitScript,estudio}=await import('./cp16/estudio.mjs');
 const {directPrompt,omniScript}=require('./fruta/routes');
 const {charge}=require('./fruta/credits');
 const input={text:'a'.repeat(499)+'Z',title:'Prueba',ratio:'9:16',visual:'x'.repeat(70)};
 const script=fruitScript(input);
 assert.equal(omniScript(script),true);
 assert.equal((await require('./frutanovelas-offline').validateScript(script)).frames,270);
 assert.throws(()=>fruitScript({...input,text:input.text+'x'}),/500/);
 assert.equal(omniScript({...script,scenes:[{...script.scenes[0],caption:input.text+'x'}]}),false);
 assert.equal(omniScript({...script,scenes:[{...script.scenes[0],duration:'3s'}]}),false);
 assert.equal(charge(9,true),3);assert.equal(charge(9,false),2);assert.equal(charge(3,true),1);
 const prompt=directPrompt(script);assert.ok(prompt.endsWith(input.text));
 let calls=0;await assert.rejects(scene(prompt,'mock',async(url,opts)=>{
  calls++;const body=JSON.parse(opts.body);assert.equal(body.input,prompt);assert.equal(body.response_format.duration,'9s');return {ok:false,status:429};
 },9),/HTTP_429/);assert.equal(calls,1);
 const s={items:[],active:{key:'telegram:1',brandId:'1'},tenant:{role:'owner'},screen:'ads'};estudio(s);
 s.studio.fruit.text=input.text;assert.ok(estudio(s).includes('500/500 caracteres'));
});

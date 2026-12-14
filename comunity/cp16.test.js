'use strict';
 const {test}=require('node:test'),assert=require('node:assert/strict');
 const {createStageApp}=require('../vsp-stage-entrypoint');
 test('CP16 allowlisted isolated UI, assets and protected root',async t=>{
  const server=createStageApp().listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));t.after(()=>server.close());
  const get=path=>fetch('http://127.0.0.1:'+server.address().port+path);
  const page=await get('/cp-ui-16');
  assert.equal(page.status,200);assert.match(await page.text(),/CP-UI-16/);
  assert.match(page.headers.get('content-security-policy'),/script-src 'self'/);
  for(const file of ['main','views','globe','ui','estudio','pautar','vectors']){
   assert.match((await get('/cp-ui-16/'+file+'.mjs')).headers.get('content-type'),/javascript/);
  }
  assert.equal((await get('/cp-ui-16/package.json')).status,404);
  assert.doesNotMatch(await (await get('/')).text(),/cp-ui-16\/main/);
 });
 test('CP16 panel, five destinations, disabled operations and verified marks',async()=>{
  const {panel,networkView,enabled,businessView,agentView,access}=await import('./cp16/views.mjs');
  const {networks}=await import('./cp16/ui.mjs');
  assert.deepEqual(networks,['facebook','instagram','tiktok','youtube','telegram']);
  const s={screen:'net',tenants:[],accounts:[],choices:[],options:[],registry:[{platform:'facebook',accounts:[{validity:'not_checked'}]}]};
  assert.equal(panel(s).match(/<button/g).length,7);
  assert.equal(panel(s).match(/disabled/g).length,6);
  assert.doesNotMatch(networkView(s),/Conexión verificada/);
  assert.match(access({screen:'confirm'}),/pattern="\[0-9\]\{8\}"/);
  const b={key:'facebook:2',name:'<script>',platform:'facebook',validity:'identity_verified'};
  s.registry[0].accounts=s.accounts=s.options=[b];s.limit=1;
  assert.match(networkView(s),/Conexión verificada/);
  assert.match(businessView(s),/Seleccione el negocio/);assert.doesNotMatch(businessView(s),/checked/);
  assert.equal(enabled(s,'business'),true);assert.equal(enabled(s,'ads'),false);
  s.choices=[b];s.active=b;assert.equal(enabled(s,'ads'),true);
  assert.doesNotMatch(panel(s)+agentView(s),/<script>/);
  s.accounts=[];assert.equal(enabled(s,'ads'),false);
 });
 test('CP16 gallery action order, program calendar only on request, campaign sections',async()=>{
  const {estudio}=await import('./cp16/estudio.mjs'),{pautar}=await import('./cp16/pautar.mjs');
  const s={screen:'gallery',item:{name:'Foto',id:1,type:'image',url:''},accounts:[]};s.items=[s.item];
  assert.match(estudio(s),/Animar[\s\S]+Programar[\s\S]+Pautar[\s\S]+Publicar[\s\S]+Agente IA/);
  s.screen='pautar';assert.doesNotMatch(pautar(s),/Guardar programación/);
  s.intent='schedule';assert.match(pautar(s),/Guardar programación/);
  s.intent='campaign';const text=pautar(s);
  for(const word of ['Objetivo','Contenido','Público','Ubicación','Plataformas','Presupuesto','Duración','Pago','Revisión'])assert.ok(text.includes(word),word);
 });

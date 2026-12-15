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
  for(const file of ['main','views','globe','ui','estudio','pautar','vectors','design','flyer']){
   assert.match((await get('/cp-ui-16/'+file+'.mjs')).headers.get('content-type'),/javascript/);
  }
  assert.equal((await get('/cp-ui-16/package.json')).status,404);
  assert.doesNotMatch(await (await get('/')).text(),/cp-ui-16\/main/);
 });
 test('CP16 panel, five destinations, disabled operations and verified marks',async()=>{
  const {panel,settingsView,networkView,enabled,businessView,agentView,access}=await import('./cp16/views.mjs');
  const {networks}=await import('./cp16/ui.mjs');
  assert.deepEqual(networks,['facebook','instagram','tiktok','youtube','telegram']);
  const s={screen:'net',tenants:[],accounts:[],choices:[],options:[],registry:[{platform:'facebook',accounts:[{validity:'not_checked'}]}]};
  assert.equal(panel(s).match(/<button/g).length,5);
  assert.equal(panel(s).match(/disabled/g).length,3);
  assert.match(panel(s),/Inicio.*Crear.*Galería.*Calendario.*Mi negocio/);
  assert.doesNotMatch(panel(s),/Redes|Pautar|Agente IA/);
  assert.match(settingsView(s),/Redes.*Mis negocios.*Negocio activo.*Pautar.*Agente IA/);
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

 test('Quick creation: one prompt, format by message and platform, no extra approval screen',async()=>{
  const {estudio}=await import('./cp16/estudio.mjs');
  const {formatFor}=await import('./cp16/design.mjs');
  for(const [idea,channels,expected] of [['Oferta',['instagram'],'4:5'],['Oferta',['tiktok'],'9:16'],
    ['Oferta',['youtube'],'16:9'],['Historia',['facebook'],'9:16'],['Flyer',[],'1:1'],
    ['Ofertas para Instagram',['youtube'],'4:5'],['Formato 1:1',['tiktok'],'1:1']])
   assert.equal(formatFor(idea,channels),expected);
  assert.equal(formatFor('Historia',['instagram'],'16:9'),'16:9');
  const s={screen:'ads',active:{name:'Prueba'},tenant:{id:'1',role:'owner'}};
  const create=estudio(s),main=create.split('<details')[0];
  assert.equal((main.match(/<textarea/g)||[]).length,1);
  assert.match(main,/data-photo.*|data-voice/);assert.match(main,/Crear imagen/);
  assert.doesNotMatch(main,/Google Flow|Gemini|Groq|Aprobar|data-studio="open"|data-studio="save"/);
  s.studio.quota={plan:'V3',remaining:6,limit:6};
  s.studio.preview={type:'image',name:'Flyer',url:'data:image/png;base64,AAAA',revisions:5};
  const review=estudio(s);
  assert.match(review,/0 de 5 revisiones/);
  assert.match(review,/disabled aria-label="Editar"/);
  assert.match(review,/disabled aria-label="Regenerar"/);
  assert.match(review,/Guardar en galería/);
  assert.doesNotMatch(review,/Aprobar/);
 });
 test('Auto-select only a managed and authorized business, never choose among unrelated options',async()=>{
  const {resumeBusiness}=await import('./cp16/connections.mjs');
  const option={managed:true,brandId:'1',key:'facebook:99',accounts:[{platform:'facebook'}]};
  const s={tenant:{id:'55'},options:[option],occupied:1,limit:1,canManage:false};
  assert.equal(resumeBusiness(s),false);s.canManage=true;
  s.limit=0;assert.equal(resumeBusiness(s),false);s.limit=3;
  s.options.push({...option,key:'instagram:2'});assert.equal(resumeBusiness(s),false);
  s.options[1].managed=false;
  assert.equal(resumeBusiness(s),true);assert.equal(s.active.key,option.key);
  assert.equal(s.choices.length,1);
 });

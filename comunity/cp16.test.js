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
 test('CP16 panel, seven frozen destinations in two rows, disabled operations and verified marks',async()=>{
  const {panel,settingsView,networkView,enabled,businessView,agentView,access}=await import('./cp16/views.mjs');
  const {networks}=await import('./cp16/ui.mjs');
  assert.deepEqual(networks,['facebook','instagram','tiktok','youtube','telegram']);
  const s={screen:'net',tenants:[],accounts:[],choices:[],options:[],registry:[{platform:'facebook',accounts:[{validity:'not_checked'}]}]};
  const nav=panel(s);
  assert.equal(nav.match(/<button/g).length,7);
  assert.equal(nav.match(/disabled/g).length,6);
  assert.deepEqual([...nav.matchAll(/data-action="([^"]+)"/g)].map(m=>m[1]),['net','business','active','ads','gallery','pautar','agent']);
  assert.match(nav,/class="grid3"[\s\S]*data-action="net"[\s\S]*data-action="business"[\s\S]*data-action="active"[\s\S]*class="grid4"[\s\S]*data-action="ads"[\s\S]*data-action="gallery"[\s\S]*data-action="pautar"[\s\S]*data-action="agent"/);
  assert.match(nav,/aria-label="Sin negocio activo"/);
  assert.doesNotMatch(nav,/data-action="(?:home|calendar|my-business)"/);
  assert.match(settingsView(s),/Redes.*Mis negocios.*Negocio activo.*Pautar.*Agente IA/);
  assert.doesNotMatch(networkView(s),/Conexión verificada/);
  assert.match(access({screen:'confirm'}),/pattern="\[0-9\]\{8\}"/);
  const b={key:'facebook:2',name:'<script>',platform:'facebook',validity:'identity_verified'};
  s.registry[0].accounts=s.accounts=s.options=[b];s.limit=1;
  assert.match(networkView(s),/Conexión verificada/);
  assert.match(businessView(s),/Seleccione el negocio/);assert.doesNotMatch(businessView(s),/checked/);
  assert.equal(enabled(s,'business'),true);assert.equal(enabled(s,'ads'),false);
  s.choices=[b];s.active=b;assert.equal(enabled(s,'ads'),true);
  assert.equal(panel(s).match(/disabled/g),null);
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

 test('Single brand uses the authorized brand scope without a network, inferred plan or unrelated pieces',async()=>{
  const {singleBrand}=await import('./cp16/design.mjs');
  const {enabled}=await import('./cp16/views.mjs');
  const {reconcile}=await import('./cp16/connections.mjs');
  const {estudio,brandMedia}=await import('./cp16/estudio.mjs');
  const brand={id:'10',name:'Tienda 1'},tenant={id:'44',role:'owner',brands:[brand]};
  const s={screen:'ads',tenant,registry:[],options:[],accounts:[],choices:[],items:[],limit:null};
  assert.equal(singleBrand(s),brand);
  assert.equal(enabled(s,'ads'),true);assert.equal(enabled(s,'gallery'),true);
  assert.equal(enabled(s,'agent'),false);assert.equal(enabled(s,'pautar'),false);
  assert.match(estudio(s),/Tienda 1/);
  s.studio.prompt='Fin de semana';
  const context={tenantId:'44',networks:[],options:[],limit:null,occupied:0,canManage:false};
  reconcile(s,context);
  assert.equal(s.studio.prompt,'Fin de semana');assert.equal(s.limit,null);
  const item={id:1,brand_id:'10',image_url:'data:image/png;base64,AAAA'};
  assert.deepEqual(brandMedia([item,{...item,id:2,brand_id:'11'},{...item,id:3,cp16_business:'facebook:27'}],'10').map(x=>x.id),['1']);
  s.studio.preview={type:'image',name:'Guardado',saved:true,url:item.image_url,revisions:1};
  const saved=estudio(s);
  assert.match(saved,/Guardado en galería/);assert.match(saved,/data-studio="share-saved"/);
  assert.match(saved,/data-studio="download"/);assert.doesNotMatch(saved,/data-studio="save"/);
  tenant.brands.push({id:'11'});assert.equal(singleBrand(s),null);
  tenant.brands.pop();tenant.role='member';assert.equal(singleBrand(s),null);
  tenant.role='owner';s.limit=1;s.options=[{managed:true,brandId:'10'}];assert.equal(singleBrand(s),null);
 });

 test('CP16 Pautar recovers the authorized business gallery and ignores stale responses',async()=>{
  const {refreshPautaMedia}=await import('./cp16/pautar.mjs');
  const s={items:[{id:'1',url:'data:image/png;base64,AA=='}]},p={mediaId:'1'};
  const api={gallery:async()=>({items:[{id:'1',type:'image'},{id:'2',type:'video'}]})};
  assert.equal(await refreshPautaMedia(s,p,api,()=>true),true);
  assert.deepEqual(s.items.map(x=>x.id),['1','2']);
  assert.equal(s.items[0].url,'data:image/png;base64,AA==');
  assert.equal(p.mediaId,'1');
  assert.equal(await refreshPautaMedia(s,p,{gallery:async()=>({items:[]})},()=>false),false);
  assert.equal(s.items.length,2);assert.equal(p.mediaId,'1');
  await assert.rejects(refreshPautaMedia(s,p,{gallery:async()=>({})},()=>true),/lista válida/);
  assert.equal(await refreshPautaMedia(s,p,{gallery:async()=>({items:[{id:'2'}]})},()=>true),true);
  assert.equal(p.mediaId,'');assert.deepEqual(s.items.map(x=>x.id),['2']);
 });

test('CP16 Pautar distinguishes stored drafts and local publication records from provider statistics',async()=>{
 const {pautar,recordedPieces}=await import('./cp16/pautar.mjs');
 const items=[{id:'1',name:'Borrador A',status:'draft',type:'image'},{id:'2',name:'Registro B',status:'published',type:'video'},{id:'3',name:'No confirmado',status:'pending',type:'image'}];
 assert.deepEqual(recordedPieces(items,'draft').map(x=>x.id),['1']);
 assert.deepEqual(recordedPieces(items,'published').map(x=>x.id),['2']);
 const s={items,accounts:[]};pautar(s);s.pauta.galleryState='ready';s.pauta.view='drafts';
 assert.match(pautar(s),/Borrador A/);assert.doesNotMatch(pautar(s),/Registro B/);
 s.pauta.view='published';assert.match(pautar(s),/Registro B/);assert.match(pautar(s),/entrega al proveedor no está verificada/);assert.doesNotMatch(pautar(s),/Borrador A/);
 s.pauta.view='stats';assert.match(pautar(s),/No hay métricas del proveedor verificadas/);
 s.pauta.view='drafts';s.pauta.galleryState='error';assert.doesNotMatch(pautar(s),/Borrador A/);
});

test('CP16 video polls existing job, rejects invalid media and ignores stale business',async()=>{
 const {pollVideo}=await import('./cp16/flyer.mjs');
 const job={requestId:'one-job',prompt:'Animar'};
 let calls=0;
 const api={videoState:async id=>{assert.equal(id,'one-job');return ++calls===1?{state:'processing'}:{state:'ready',id:'12',videoUrl:'data:video/mp4;base64,AAAA'}}};
 const result=await pollVideo(api,job,{wait:async()=>{},maxPolls:3});
 assert.equal(result.id,'12');assert.equal(result.type,'video');assert.equal(calls,2);
 await assert.rejects(pollVideo({videoState:async()=>({state:'ready',id:'12',videoUrl:'data:image/png;base64,AAAA'})},job),/video válido/);
 assert.equal(await pollVideo(api,job,{alive:()=>false}),null);
 await assert.rejects(pollVideo({videoState:async()=>({state:'failed'})},job),/no generó/);
});

 test('Existing style selector: recover previous style, keep idea clean and never duplicate style on regeneration',async()=>{
  const {visualStyles,styledIdea,splitStyledIdea}=await import('./cp16/design.mjs');
  const {estudio}=await import('./cp16/estudio.mjs');
  for(const style of visualStyles){
   const stored=styledIdea('Dos cafés',style);
   assert.deepEqual(splitStyledIdea(stored),{idea:'Dos cafés',visualStyle:style});
   assert.equal(styledIdea(stored,style),stored);
   assert.equal(styledIdea(stored,''),'Dos cafés');
   const s={screen:'ads',accounts:[],studio:{prompt:'Dos cafés',visualStyle:style,channels:[],targets:[],quota:{remaining:1,limit:3}}};
   const html=estudio(s);
   assert.match(html,/data-field="visualStyle"/);
   assert.doesNotMatch(html,/Estilo visual solicitado:/);
  }
  assert.deepEqual(splitStyledIdea('Oferta\nEstilo visual solicitado: Caricatura\nEstilo visual solicitado: Fotografía hiperrealista'),{idea:'Oferta',visualStyle:'Fotografía hiperrealista'});
 });

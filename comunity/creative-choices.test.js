'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
test('Espacio Creativo Visual preserves studio access and separates demos from actions',async()=>{
 const {estudio}=await import('./cp16/estudio.mjs');
 const state=()=>({screen:'ads',tenant:{id:1,role:'owner'},accounts:[],items:[],active:{key:'test',name:'Test'}});
 const s=state();
 assert.equal((estudio(s).match(/data-ev="/g)||[]).length,5);
 s.studio.prompt='Mi producto';
 for(const [index,title] of ['Motor creativo','Foto de producto','Historia para redes','Animar flyer','VSP Animations'].entries()){
  s.studio.creativeChoice=index;
  const panel=estudio(s).split('class="ev-card"')[1].split('</div>')[0];
  assert.ok(panel.includes('<strong>'+title+'</strong>'));
  assert.equal(panel.includes('data-ev-use'),index!==4);
  if(index===0)assert.equal((panel.match(/data-ev-use="style-/g)||[]).length,6);
  if(index===1)assert.match(panel,/Subir mi foto.*Describir producto/);
  if(index===3)assert.doesNotMatch(panel,/data-ev-use="gallery"/);
  assert.doesNotMatch(estudio(s),/Frutanovela/i);
  assert.equal(s.studio.prompt,'Mi producto');
 }
 for(const change of [{guest:true},{active:null},{tenant:{role:'editor'}}])
  assert.doesNotMatch(estudio({...state(),...change}),/data-ev="/);
});

test('Publicidad: una sola entrada a Kimi con marca, sin arrastrar una campaña a otro negocio',async()=>{
 const {estudio}=await import('./cp16/estudio.mjs');
 const {switchBusiness}=await import('./cp16/connections.mjs');
 const s={screen:'ads',tenant:{id:1,role:'owner'},accounts:[],items:[],active:{key:'facebook:1',brandId:'7',name:'Tienda'}};
 const view=estudio(s);
 assert.deepEqual([...view.matchAll(/data-ev="(\d+)"/g)].map(m=>m[1]),['0','1','2','3','4','5']);
 assert.equal(view.match(/Campaña completa/g).length,1);
 assert.match(view,/data-campaign-slot tabindex="-1" hidden/);
 s.studio.creativeChoice=5;
 assert.match(estudio(s),/data-campaign-slot tabindex="-1">/);
 s.campaign={goal:'Tienda'};s.campaignTransfer={text:'Privado'};
 switchBusiness(s,{key:'facebook:2',brandId:'8',accounts:[]});
 assert.equal(s.campaign,null);assert.equal(s.campaignTransfer,null);assert.equal(s.studio,null);
 assert.doesNotMatch(estudio(s),/Privado/);
});

test('Resultados: solo piezas con recibos de destinos verificados sin duplicar una pieza por red',async()=>{
 const {pautar}=await import('./cp16/pautar.mjs');
 const s={accounts:['facebook','instagram'].map(platform=>({platform,accountId:'1',validity:'identity_verified'})),items:[]};
 pautar(s);
 const row={mediaId:'8',target:'facebook:1',externalId:'abc',status:'published',title:'Promo'};
 Object.assign(s.pauta,{view:'stats',immediateHistoryState:'ready',immediateHistory:[
   row,{...row,target:'instagram:1'},{...row,target:'facebook:9',mediaId:'9',title:'Ajena'},
   {...row,status:'uncertain',mediaId:'6',title:'Incierta'}]});
 const html=pautar(s);
 assert.equal(html.match(/data-preview-published="8"/g).length,1);
 assert.doesNotMatch(html,/Ajena|Incierta/);
});

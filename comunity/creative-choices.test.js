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

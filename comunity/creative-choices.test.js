'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
test('Espacio Creativo Visual preserves studio access and separates demos from actions',async()=>{
 const {estudio}=await import('./cp16/estudio.mjs');
 const state=()=>({screen:'ads',tenant:{id:1,role:'owner'},accounts:[],items:[],active:{key:'test',name:'Test'}});
 const s=state();
 assert.equal((estudio(s).match(/data-ev="/g)||[]).length,6);
 s.studio.prompt='Mi producto';
 for(const [index,title] of ['Flyer promocional','Foto de producto','Video corto','Historia para redes','Animación IA','Frutanovelas IA'].entries()){
  s.studio.creativeChoice=index;
  const panel=estudio(s).split('class="ev-card"')[1].split('</div>')[0];
  assert.ok(panel.includes('<strong>'+title+'</strong>'));
  assert.equal(panel.includes('data-ev-use'),![2,4].includes(index));
  assert.equal(s.studio.prompt,'Mi producto');
 }
 for(const change of [{guest:true},{active:null},{tenant:{role:'editor'}}])
  assert.doesNotMatch(estudio({...state(),...change}),/data-ev="/);
});

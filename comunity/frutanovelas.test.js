'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validateScript}=require('./frutanovelas-offline');
const source=require('../vendor/dramas-reales/examples/guion_frutinovela.json');
test('Frutanovelas: Python validates the original episode without provider calls',async()=>{
 assert.deepEqual(await validateScript(source),{scenes:14,seconds:74,frames:2220,providerCalls:0});
});
test('Frutanovelas: reject invalid order, duration, character and oversized scripts',async()=>{
 for(const bad of [{scene:2},{duration:'0s'},{characters_in_scene:['nonexistent']},{motion_prompt:''}]){
  await assert.rejects(validateScript({...source,scenes:[{...source.scenes[0],...bad}]}),/INVALID_SCRIPT/);
 }
 await assert.rejects(validateScript({text:'a'.repeat(262145)}),/INVALID_SCRIPT_SIZE/);
});
test('Frutanovelas: editor below flyer requires active business and management role',async()=>{
 const {estudio}=await import('./cp16/estudio.mjs');
 const s={items:[],tenant:{role:'owner'},screen:'ads'};
 assert.doesNotMatch(estudio(s),/data-fruit-panel/);
 s.active={key:'telegram:1',brandId:'1'};
 const html=estudio(s);
 assert.match(html,/Crear imagen[\s\S]*data-fruit-panel/);
 assert.equal(html.split('data-fruit-panel').length,2);
 assert.doesNotMatch(estudio({...s,screen:'gallery'}),/data-fruit-panel/);
 assert.doesNotMatch(estudio({...s,guest:true}),/data-fruit-panel/);
 s.tenant.role='viewer';
 assert.doesNotMatch(estudio(s),/data-fruit-panel/);
});

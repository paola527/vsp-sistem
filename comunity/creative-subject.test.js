'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {classifySubject,fidelityContract}=require('./creative-subject');
test('Kimi only supplies a closed subject category; the literal brief is untouched',async()=>{
 const idea='pizza hiperrealista';
 const got=await classifySubject(idea,{key:'fixture',request:async(url,opts)=>{
  assert.equal(url,'https://api.moonshot.ai/v1/chat/completions');
  assert.equal(JSON.parse(opts.body).messages.at(-1).content,idea);
  return Response.json({choices:[{finish_reason:'stop',message:{content:'{"category":"platillo"}'}}]});
 }});
 assert.deepEqual(got,{category:'platillo',optimizer:'kimi'});
 assert.match(fidelityContract(got.category),/exclusivamente ese sujeto/);
 assert.match(fidelityContract(got.category),/prioridad sobre el estilo/);
});
test('invalid extra creative text, provider failure and missing key cannot override the original brief',async()=>{
 for(const content of ['{"category":"platillo","prompt":"añade cerveza"}','{"category":"invalido"}','no JSON']){
  assert.deepEqual(await classifySubject('pizza',{key:'fixture',request:async()=>Response.json({choices:[{finish_reason:'stop',message:{content}}]})}),{category:'indeterminado',optimizer:'original'});
 }
 assert.equal((await classifySubject('pizza',{key:'fixture',request:async()=>{throw Error('offline')}})).optimizer,'original');
 assert.equal((await classifySubject('pizza',{key:'',request:async()=>{throw Error('unexpected')}})).optimizer,'original');
 assert.match(fidelityContract('indeterminado'),/mantenlo aislado/);
 assert.match(fidelityContract('escena'),/contexto únicamente cuando esté solicitado/);
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {classifyIdea,fidelityDirection}=require('./creative-fidelity');
const env={VSP_GROQ_PROMPT_ENABLED:'true',GROQ_API_KEY:'fixture-only',VSP_GROQ_PROMPT_MODEL:'fixture-model'};
test('CD06: disabled or unconfigured Groq does not make a network call',async()=>{
 const request=()=>{assert.fail('Unexpected provider call')};
 assert.deepEqual(await classifyIdea('pizza',{env:{GROQ_API_KEY:'fixture'},request}),{source:'original',category:null});
 assert.equal((await classifyIdea('pizza',{env:{...env,VSP_GROQ_PROMPT_MODEL:''},request})).reason,'not_configured');
});
test('CD06: Groq can classify without rewriting original commercial content',async()=>{
 const idea='Camarones a la plancha por $250';
 const r=await classifyIdea(idea,{env,request:async(url,init)=>{
  assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
  const body=JSON.parse(init.body);
  assert.equal(body.messages[1].content,idea);
  assert.equal(body.model,'fixture-model');
  return Response.json({choices:[{finish_reason:'stop',message:{content:'platillo'}}]});
 }});
 assert.deepEqual(r,{source:'groq',category:'platillo'});
 assert.match(fidelityDirection(r.category),/platillo solicitado como protagonista/);
 assert.match(fidelityDirection('escena'),/contexto que el usuario pidió/);
 assert.match(fidelityDirection(null),/No inventes personas, marcas, precios/);
});
test('CD06: rejects arbitrary directions, incomplete responses and provider failures',async()=>{
 for(const content of ['platillo: agrega cerveza','marca nueva','']) {
  const result=await classifyIdea('pizza',{env,request:async()=>Response.json({choices:[{finish_reason:'stop',message:{content}}]})});
  assert.equal(result.source,'original');assert.equal(result.category,null);
 }
 assert.equal((await classifyIdea('pizza',{env,request:async()=>Response.json({}, {status:429})})).reason,'provider_error');
 assert.equal((await classifyIdea('pizza',{env,request:async()=>{throw Error('network')}})).reason,'provider_unavailable');
});

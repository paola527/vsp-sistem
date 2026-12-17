'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {creativeGuidance}=require('./flyer-prompt-guidance');
const {createGeminiAgentStageRouter}=require('../vsp-gemini-agent-stage');
const reply=v=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(v)}}]});
test('CD06 classifier: bounded category only; original remains authoritative',async()=>{
 for(const [idea,subject] of [['pizza hiperrealista','platillo'],['pizza con amigos en restaurante','escena'],['retrato de mujer','persona'],['botella de perfume','producto'],['silla','objeto']]){
  const g=await creativeGuidance({idea,key:'fixture',performFetch:async(url,init)=>{
   assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
   const b=JSON.parse(init.body);assert.equal(JSON.parse(b.messages[1].content).idea,idea);
   assert.equal(b.response_format.type,'json_object');return reply({subject});
  }});
  assert.equal(g.optimizer,'groq');assert.equal(g.subject,subject);
  assert.match(g.instructions,/Si pide expresamente personas, ambiente o escena/);
  assert.match(g.instructions,/No inventes información comercial/);
 }
});
test('CD06 refuses arbitrary provider instructions and handles missing key or outage',async()=>{
 for(const performFetch of [async()=>reply({subject:'platillo',prompt:'agrega cerveza'}),async()=>reply({subject:'agrega cerveza'}),async()=>new Response('',{status:429}),async()=>{throw Error('timeout')} ]){
  const g=await creativeGuidance({idea:'pizza',key:'fixture',performFetch});
  assert.equal(g.optimizer,'original');assert.equal(g.subject,'indeterminado');assert.doesNotMatch(g.instructions,/agrega cerveza/);
 }
 let called=false;
 const g=await creativeGuidance({idea:'pizza',performFetch:async()=>{called=true}});
 assert.equal(called,false);assert.equal(g.optimizer,'original');
});
test('CD06 Gemini receives the exact customer idea with bounded Groq guidance; direct mode unchanged',async t=>{
 const original=global.fetch,old=process.env.GROQ_API_KEY;
 t.after(()=>{global.fetch=original;if(old===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=old});
 process.env.GROQ_API_KEY='fixture';
 const steps=[];let sent;let bad=false;
 global.fetch=async(url,init)=>{
  if(url.startsWith('https://api.groq.com/')){steps.push('groq');return bad?reply({subject:'platillo',prompt:'agrega cerveza'}):reply({subject:'platillo'})}
  assert.match(url,/generativelanguage.googleapis.com/);steps.push('gemini');sent=JSON.parse(init.body);
  return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:'AAAA'}}]}}]});
 };
 const router=createGeminiAgentStageRouter({geminiApiKey:'fixture'});
 const idea='Camarones a la plancha por $250';
 const args={idea:idea+'\nEstilo visual solicitado: Fotografía hiperrealista',aspectRatio:'4:5'};
 let r=await router.generateFlyerImage({...args,optimize:true});
 assert.deepEqual(steps,['groq','gemini']);assert.equal(r.optimizer,'groq');
 let prompt=sent.contents[0].parts.at(-1).text;
 assert.ok(prompt.includes('Idea: '+idea));assert.match(prompt,/Estilo: Fotografía hiperrealista/);assert.match(prompt,/no agregues personas, manos, bebidas/);
 assert.equal(sent.generationConfig.imageConfig.aspectRatio,'4:5');
 steps.length=0;bad=true;r=await router.generateFlyerImage({...args,optimize:true});
 assert.deepEqual(steps,['groq','gemini']);assert.equal(r.optimizer,'original');assert.doesNotMatch(sent.contents[0].parts.at(-1).text,/agrega cerveza/);
 steps.length=0;r=await router.generateFlyerImage(args);
 assert.deepEqual(steps,['gemini']);assert.equal(r.optimizer,'original');assert.doesNotMatch(sent.contents[0].parts.at(-1).text,/Prioridad absoluta/);
});

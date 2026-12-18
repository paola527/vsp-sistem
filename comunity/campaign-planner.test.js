'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {planCampaign,geminiPlan,availability}=require('./campaign-planner');
const {askKimi,checkBalance}=require('./kimi');
const full={title:'Café',flyer:'Café 4:5',visual:'Taza',dialogue:'¡Hola!',facebook:'FB',instagram:'IG',tiktok:'Guion',calendar:'Sábado',tracking:'Mide visitas'};
const env={MOONSHOT_API_KEY:'secret',VSP_KIMI_CREATIVE:'true',GEMINI_API_KEY:'other'};
test('Planning distinguishes quota, concurrency and overload without disclosing upstream messages',async()=>{
 for(const [type,code] of [['exceeded_current_quota_error','KIMI_QUOTA'],['engine_overloaded_error','KIMI_OVERLOAD'],['rate_limit_reached_error','KIMI_RATE']]){
  const request=async()=>Response.json({error:{type,message:'secret'}},{status:429});
  await assert.rejects(askKimi('a','b',{env,request}),e=>e.code===code&&!e.message.includes('secret'));
 }
 for(const [amount,expected] of [[0,'empty'],[2,'positive'],[null,'unknown']]){
  const request=async()=>Response.json({data:{available_balance:amount}});
  assert.equal(await checkBalance({env,request}),expected);
 }
});
test('A valid Kimi plan makes zero Gemini calls, an unavailable Kimi makes one planning call',async()=>{
 let calls=0;const backup=async()=>{calls++;return JSON.stringify(full)};
 const ask=async()=>JSON.stringify({...full,publish:true});
 assert.deepEqual((await planCampaign('idea',{env,ask,backup})).plan,full);
 assert.equal(calls,0);
 for(const opt of [{ask:async()=>{throw Error('timeout')}},{ask:async()=>'{bad'},{env:{GEMINI_API_KEY:'a'}},{balance:'empty'}]){
  const result=await planCampaign('idea',{env,ask,backup,...opt});
  assert.equal(result.planner,'gemini');assert.deepEqual(result.plan,full);
 }
 assert.equal(calls,4);
});
test('The fallback only fills gaps and does not replace the accepted campaign',async()=>{
 const partial=await planCampaign('idea',{env,ask:async()=>JSON.stringify({facebook:'Conservado',visual:'x'.repeat(71)}),backup:async()=>{throw Error('offline')}});
 assert.deepEqual(partial.plan,{facebook:'Conservado'});
 const complete=await planCampaign('idea',{env,ask:async()=>JSON.stringify({title:'Original'}),backup:async()=>JSON.stringify(full),previous:partial.plan});
 assert.deepEqual(complete.plan,{...full,title:'Original',facebook:'Conservado'});
 assert.equal(complete.planner,'mixed');
 await assert.rejects(planCampaign('idea',{env,ask:async()=>'',backup:async()=>'{}'}),/PLAN_UNAVAILABLE/);
});
test('Gemini only receives bounded text planning requests and rejects incomplete output',async()=>{
 const request=async(url,options)=>{
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/interactions');assert.equal(options.headers['x-goog-api-key'],'other');
  const body=JSON.parse(options.body);
  assert.equal(body.response_format.mime_type,'application/json');
  assert.equal(body.model,'gemini-3.5-flash-lite');assert.equal(body.store,false);
  assert.equal(body.system_instruction,'system');assert.equal(body.response_format.schema.required.length,9);
  assert.equal(body.input,'idea');
  assert.ok(!options.body.includes('secret'));assert.ok(!body.tools);
  return Response.json({status:'incomplete'});
 };
 await assert.rejects(geminiPlan('system','idea',{env,request}),/GEMINI_INCOMPLETE/);
 const status=availability({balance:'empty',gemini:'available'},env);
 assert.equal(status.kimi,'empty');assert.equal(status.image,'available');
 assert.equal(status.seedance,'disabled');assert.equal(status.omni,'disabled');
 assert.ok(!JSON.stringify(status).includes('secret'));
});
test('STAGE verification requires an exact revision, never regenerates video and cannot repeat on restart',async()=>{
 const {checkCampaign}=require('./campaign-check');
 const revision='a'.repeat(40);
 const settings={RENDER_GIT_COMMIT:revision,VSP_SV_VERIFY_REVISION:revision,RENDER_SERVICE_ID:'srv-dc9a6qk9v7es739nugag'};
 let claims=0,calls=0,reads=0;
 const pool={query:async sql=>sql.startsWith('INSERT')?{rowCount:++claims===1?1:0}:{}};
 const run=opts=>checkCampaign(pool,{...settings,...opts},async()=>{calls++;return {planner:'kimi',plan:full}},async()=>{reads++;return 'no_receipt'});
 await run({RENDER_SERVICE_ID:'other'});await run({VSP_SV_VERIFY_REVISION:'b'.repeat(40)});
 assert.equal(claims,0);
 await Promise.all([run({}),run({})]);assert.equal(calls,1);assert.equal(reads,2);
});
test('Gemini accepts only completed model text and ignores user and reasoning steps',async()=>{
 const step=(type,text)=>({type,content:[{type:'text',text}]});
 const request=async()=>Response.json({status:'completed',steps:[step('user_input','private'),step('thought','hidden'),step('model_output',JSON.stringify(full))]});
 assert.deepEqual(JSON.parse(await geminiPlan('system','idea',{env,request})),full);
});
test('Seedance availability checks access without creating or returning tasks',async()=>{
 const {checkAccess}=require('./byteplus');
 let calls=0;
 const request=async(url,init)=>{
  calls++;assert.equal(init.method,'GET');assert.equal(init.body,undefined);
  assert.equal(new URL(url).searchParams.get('page_size'),'1');
  return new Response(null,{status:200});
 };
 assert.equal(await checkAccess({request,env:{}}),'disabled');
 assert.equal(await checkAccess({request,env:{BYTEPLUS_API_KEY:'fixture'}}),'reachable');
 assert.equal(calls,1);
});

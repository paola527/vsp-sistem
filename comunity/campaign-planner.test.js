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
test('Gemini repairs just a rejected field once, preserving accepted content and bounds',async()=>{
 let calls=0;
 const backup=(system,input,options)=>geminiPlan(system,input,{...options,request:async(url,init)=>{
  const body=JSON.parse(init.body),schema=body.response_format.schema;
  calls++;
  assert.deepEqual(schema.required,Object.keys(schema.properties));
  if(calls===1)assert.ok(!schema.required.includes('title'));
  else assert.deepEqual(schema.required,['visual']);
  const text=JSON.stringify(calls===1?{...full,visual:'x'.repeat(71)}:{visual:'Taza de barro en barra',facebook:'Ignorar'});
  return Response.json({status:'completed',steps:[{type:'model_output',content:[{type:'text',text}]}]});
 }});
 const previous={title:'Original'};
 const result=await planCampaign('idea',{env,backup,previous,balance:'empty'});
 assert.deepEqual(result.plan,{...full,...previous,visual:'Taza de barro en barra'});
 assert.equal(calls,2);
 calls=0;
 await assert.rejects(planCampaign('idea',{env,balance:'empty',backup:async()=>{calls++;throw Error('GEMINI_HTTP_429')}}),/PLAN_UNAVAILABLE/);
 assert.equal(calls,1);
});
test('SC04 requires the authorized service, revision and tariff, and never submits twice after a lost response',async()=>{
 const {run}=require('./seedance-check');
 const hash='a'.repeat(40);
 const settings={RENDER_GIT_COMMIT:hash,VSP_SC04_VERIFY_REVISION:hash,RENDER_SERVICE_ID:'srv-dc9a6qk9v7es739nugag',
  VSP_VIDEO_CREDIT_COST:'2',BYTEPLUS_API_KEY:'local',VSP_VIDEO_ENABLED:'true',BYTEPLUS_GENERATION_ENABLED:'true',
  BYTEPLUS_VIDEO_ENABLED:'true',VSP_FRUTA_LIVE_CREDITS:'true'};
 let posts=0,claims=0;
 const db={query:async sql=>sql.startsWith('INSERT')?{rowCount:++claims===1?1:0}:{rows:[{}]}};
 const api={startVideo:async src=>{posts++;assert.match(src,/^data:image\/jpeg;base64,/);throw Error('timed out')}};
 for(const change of [{VSP_VIDEO_CREDIT_COST:'1'},{RENDER_SERVICE_ID:'other'},{VSP_SC04_VERIFY_REVISION:'x'}])await run(db,{...settings,...change},api);
 assert.equal(claims,0);
 await Promise.all([run(db,settings,api),run(db,settings,api)]);
 await run(db,settings,api);
 assert.equal(posts,1);
});
test('BytePlus catalog is read-only, distinguishes model visibility and filters out private endpoints',async()=>{
 const {catalog,videoModel}=require('./byteplus');
 const env={BYTEPLUS_API_KEY:'fixture'};
 const request=async(url,options)=>{
  assert.equal(options.method,'GET');assert.equal(options.body,undefined);
  assert.equal(new URL(url).pathname,'/api/v3/models');
  return Response.json({data:[{id:'ep-private'},{id:'not-video'},{id:'dreamina-seedance-2-0-mini-260615'}]});
 };
 assert.deepEqual(await catalog({env,request}),{state:'listed',models:[videoModel(env)]});
 assert.equal(videoModel(env),'dreamina-seedance-2-0-mini-260615');
 const different={...env,BYTEPLUS_VIDEO_MODEL:'seedance-1-0-pro-250528'};
 assert.equal((await catalog({env:different,request})).state,'unlisted');
 assert.equal(videoModel(different),'seedance-1-0-pro-250528');
});
test('A reachable BytePlus API must not hide a model activation refusal or run another generation',async()=>{
 const {generationStatus,videoModel}=require('./byteplus');
 const env={RENDER_SERVICE_ID:'srv-dc9a6qk9v7es739nugag'};
 let reads=0;
 const pool={query:async(sql,params)=>{
  reads++;assert.match(sql,/^SELECT/);assert.equal(params[1],videoModel(env));
  return {rows:[{provider:'ModelNotOpen'}]};
 }};
 assert.equal(await generationStatus(pool,'disabled',env),'disabled');
 assert.equal(await generationStatus(pool,'denied',env),'denied');
 assert.equal(reads,0);
 assert.equal(await generationStatus(pool,'reachable',env),'not_activated');
 assert.equal(reads,1);
});
test('Uncertain video delivery cannot be treated as a rejected job',()=>{
 const {uncertainDelivery}=require('./fruta/routes');
 for(const e of [new DOMException('deadline','TimeoutError'),Error('fetch failed'),Error('VIDEO_TIMEOUT'),Error('OMNI_HTTP_503'),Error('VIDEO_PROVIDER_HTTP_502')])assert.ok(uncertainDelivery(e));
 for(const e of [Error('VIDEO_PROVIDER_HTTP_404'),Error('OMNI_HTTP_429'),Error('VIDEO_PROVIDER_FAILED')])assert.equal(uncertainDelivery(e),false);
});

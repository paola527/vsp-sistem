'use strict';
const {Pool}=require('pg');
const {randomBytes,randomUUID}=require('node:crypto');
const {ensure,hashCode,issueV10,subscribe}=require('./render-subscriptions');
const {generateWithPlan}=require('./stage-flyers');
const {renderFlyer}=require('./render-flyers');
const {verifyImage}=require('./flyer-media');

function check(pass,code){
 if(!pass)throw Object.assign(Error(code),{code});
}

// Never mounted on HTTP. Uses the normal grant, reservation, provider, save, and read paths.
// A separate schema and a fresh test voucher keep the user's coupon and quota untouched.
async function exercise(pool,provider){
 const scope={tenantId:'1',brandId:'2',businessKey:'facebook:3'};
 const store=body=>renderFlyer(pool,{...scope,...body});
 const coupon=randomBytes(20).toString('hex');
 await issueV10(pool,hashCode(coupon),scope.tenantId);
 const input={...scope,idea:'Flyer de un café espresso en taza de cerámica verde sobre fondo claro. Texto exacto: Café de la mañana',aspectRatio:'1:1',requestId:randomUUID()};
 const before=await generateWithPlan(store,provider,input);
 check(before.data.code==='SUBSCRIPTION_UNCONFIRMED','PRECHECK_FAILED');
 await pool.query('INSERT INTO vsp_cp16_plan_requests(tenant_id,capacity) VALUES($1,10)',[scope.tenantId]);
 const grant=await subscribe(pool,scope.tenantId,{action:'redeem',capacity:10,coupon});
 check(grant.active&&grant.permanent&&grant.total===0&&grant.expires===null&&
  grant.charges===false&&grant.cardRequired===false&&!grant.checkoutEnabled,'GRANT_FAILED');
 const result=await generateWithPlan(store,provider,input);
 check(result.data.ok&&result.data.quota.remaining===20,'GENERATION_FAILED_'+result.status);
 const {id,imageUrl,optimizer}=result.data;
 const again=await generateWithPlan(store,provider,input);
 check(again.data.replayed&&again.data.id===id&&again.data.imageUrl===imageUrl,'REPLAY_FAILED');
 const [header,base64]=imageUrl.split(','),mimeType=header.slice(5,-7);
 const proof=await verifyImage({base64,mimeType});
 check(proof.width>=512&&proof.width===proof.height&&proof.bytes>10000,'IMAGE_SIZE_FAILED');
 const approval=await store({operation:'flyer_approve',creationId:id});
 check(approval.data.approved,'APPROVAL_FAILED');
 const saved=await store({operation:'flyer_save',creationId:id});
 check(saved.data.saved&&saved.data.quota.remaining===19,'SAVE_FAILED');
 const read=await store({operation:'cp16_source',mediaId:id});
 check(read.data.item?.url===imageUrl,'READBACK_FAILED');
 const other=await store({operation:'cp16_source',mediaId:id,tenantId:'5'});
 check(other.status===404,'ISOLATION_FAILED');
 return {...proof,mimeType,optimizer,quotaBefore:20,quotaAfter:19,readback:true,replay:true,isolated:true};
}

async function verifyOnce(pool,env){
 const revision=env.RENDER_GIT_COMMIT;
 if(env.RENDER_SERVICE_ID!=='srv-dc9a6qk9v7es739nugag'||!/^([a-f0-9]{40})$/.test(revision)||
    env.VSP_V10_VERIFY_REVISION!==revision||!env.DATABASE_URL)return;
 await pool.query(`CREATE TABLE IF NOT EXISTS vsp_cp16_checks(
  revision text PRIMARY KEY, started_at timestamptz NOT NULL DEFAULT now(), result jsonb)`);
 const job=await pool.query('INSERT INTO vsp_cp16_checks(revision) VALUES($1) ON CONFLICT DO NOTHING RETURNING revision',[revision]);
 if(!job.rowCount)return;
 const schema='v10_check_'+randomUUID().replaceAll('-','');
 await pool.query('CREATE SCHEMA '+schema);
 const isolated=new Pool({connectionString:env.DATABASE_URL,ssl:{rejectUnauthorized:false},
  options:'-c search_path='+schema,max:1,connectionTimeoutMillis:8000});
 let proof;
 try{
  check((await isolated.query('SELECT current_schema() AS name')).rows[0].name===schema,'SCHEMA_MISMATCH');
  const provider=require('../vsp-gemini-agent-stage').createGeminiAgentStageRouter({pool:isolated,geminiApiKey:env.GEMINI_API_KEY});
  proof=await exercise(isolated,provider);
 }finally{
  await isolated.end();
  await pool.query('DROP SCHEMA '+schema+' CASCADE');
 }
 proof={...proof,model:env.VSP_GEMINI_IMAGE_MODEL||'gemini-2.5-flash-image',schemaRemoved:true};
 const saved=await pool.query('UPDATE vsp_cp16_checks SET result=$2 WHERE revision=$1 RETURNING result',[revision,proof]);
 console.info('[V10-RENDER] verified',revision,JSON.stringify(saved.rows[0].result));
}

async function start(pool,env=process.env){
 await ensure(pool);
 const targets=require('./render-v10').accounts(env);
 for(const [index,target] of targets.entries()){
  const row=await require('./render-v10').provision(pool,target);
  console.info('[V10-RENDER] account-bound coupon',index+1,JSON.stringify(row));
 }
 await verifyOnce(pool,env);
 await Promise.all([
  require('./campaign-check').checkCampaign(pool,env).catch(()=>console.warn('[SV-PLAN] check unavailable')),
  require('./credit-check').check(pool,env).catch(()=>console.warn('[SC05] check unavailable')),
  require('./seedance-check').run(pool,env).catch(()=>console.warn('[SC04] check unavailable'))
 ]);
}
module.exports={start,exercise};

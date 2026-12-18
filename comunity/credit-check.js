'use strict';
// Exercise the real ledger functions against disposable tables only. No checkout or external API.
const {Pool}=require('pg');
const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const {ensure}=require('./render-subscriptions');
const credits=require('./fruta/credits');
async function exercise(db,schema){
 assert.ok(/^sc_ledger_[a-f0-9]{32}$/.test(schema)&&credits.live());
 assert.deepEqual((await db.query('SELECT current_schemas(false)::text[] AS names')).rows[0].names,[schema]);
 await ensure(db);
 const scope={tenantId:'9223372036854775701',brandId:'2',businessKey:'facebook:3'};
 await db.query(`INSERT INTO vsp_fruta_live_credits(tenant_id,brand_id,business_key,id,delta,state,cents,session_id,intent)
  VALUES($1,$2,$3,$4,5,'paid',1000,'fixture-session','fixture-intent')`,
  [scope.tenantId,scope.brandId,scope.businessKey,randomUUID()]);
 const settle=(id,success)=>credits.ledger(db,scope,tx=>credits.settle(tx,scope,id,success));
 const failed=randomUUID();
 assert.equal(await credits.reserve(db,scope,failed,9),true);
 assert.equal(await settle(failed,false),true);
 assert.equal(await settle(failed,true),false);
 assert.equal((await credits.videoState(db,scope,failed)).state,'failed');
 for(const other of [{brandId:'3'},{businessKey:'facebook:4'},{tenantId:'2'}]){
  assert.equal(await credits.reserve(db,{...scope,...other},randomUUID(),5),false);
 }
 const debits=[];
 for(const seconds of [5,9]){
  const id=randomUUID();
  const holds=await Promise.all(Array.from({length:8},()=>credits.reserve(db,scope,id,seconds)));
  assert.equal(holds.filter(Boolean).length,1);
  assert.equal(await settle(id,true),true);
  assert.equal(await settle(id,true),false);
  const row=await db.query("SELECT delta FROM vsp_fruta_live_credits WHERE id=$1 AND state='spent'",[id]);
  assert.equal(row.rowCount,1);
  debits.push(row.rows[0].delta);
 }
 assert.deepEqual(debits,[-2,-3]);
 const result=(await db.query("SELECT count(*) FILTER(WHERE state='spent')::int AS charges,sum(delta) FILTER(WHERE state IN ('paid','spent'))::int AS remaining FROM vsp_fruta_live_credits")).rows[0];
 assert.deepEqual(result,{charges:2,remaining:0});
 return {debits,...result,released:true,isolated:true,attemptsPerId:8};
}
async function check(pool,env=process.env){
 const ref=env.RENDER_GIT_COMMIT;
 if(!env.DATABASE_URL||!pool||env.RENDER_SERVICE_ID!=='srv-dc9a6qk9v7es739nugag'||
   !/^[0-9a-f]{40}$/.test(ref)||env.VSP_SC05_VERIFY_REVISION!==ref||!credits.live(env))return;
 const schema='sc_ledger_'+randomUUID().replaceAll('-','');
 const isolated=new Pool({connectionString:env.DATABASE_URL,options:'-c search_path='+schema,
  ssl:{rejectUnauthorized:false},max:2,connectionTimeoutMillis:8000});
 await pool.query('CREATE SCHEMA '+schema);
 let proof;
 try{proof=await exercise(isolated,schema)}
 finally{
  await isolated.end();
  await pool.query('DROP SCHEMA '+schema+' CASCADE');
 }
 console.info('[SC05]',ref,JSON.stringify({...proof,schemaRemoved:true}));
}
module.exports={check,exercise};

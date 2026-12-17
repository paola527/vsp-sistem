'use strict';
const checkout=require('./render-test-checkout');
const {createHash}=require('node:crypto');
const schema=require('node:fs').readFileSync(require('node:path').join(__dirname,'render-creative.sql'),'utf8');
const prepared=new WeakMap();
const validId=value=>typeof value==='string'&&/^[1-9]\d{0,18}$/.test(value);
const hashCode=code=>createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
const fail=(status,code)=>({ok:false,status,code});

async function transaction(pool,fn){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const data=await fn(client);
  await client.query(data?.ok===false?'ROLLBACK':'COMMIT');
  return data;
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}
 finally{client.release()}
}
async function ensure(pool){
 if(!pool)throw Error('STORAGE_UNAVAILABLE');
 if(!prepared.has(pool)){
  const init=transaction(pool,async db=>{
   await db.query("SELECT pg_advisory_xact_lock(hashtext('vsp_cp16_creative_schema'))");
   await db.query(schema);
  }).catch(e=>{prepared.delete(pool);throw e});
  prepared.set(pool,init);
 }
 await prepared.get(pool);
}
async function withTenant(pool,tenant,fn){
 if(!validId(tenant))return fail(403,'TENANT_FORBIDDEN');
 await ensure(pool);
 return transaction(pool,async db=>{
  await db.query("SELECT pg_advisory_xact_lock(hashtext('vsp_cp16_creative'),hashtext($1))",[tenant]);
  return fn(db);
 });
}
async function active(db,tenant){
 return (await db.query(`SELECT capacity,permanent,expires_at AS expires,total_mxn AS total,'coupon' AS source
   FROM vsp_cp16_subscriptions WHERE tenant_id=$1 AND (permanent OR expires_at>clock_timestamp())
   UNION ALL SELECT capacity,false,paid_until,paid_amount,'stripe' FROM vsp_cp16_test_checkouts
    WHERE tenant_id=$1 AND paid_until>clock_timestamp() ORDER BY permanent DESC,source LIMIT 1`,[tenant])).rows[0];
}
// No raw code, password or billing credential is stored. A restart never reissues a redeemed coupon.
async function issueV10(pool,digest,reservedFor=null){
 if(!/^[a-f0-9]{64}$/.test(digest)||reservedFor!==null&&!validId(reservedFor))throw Error('INVALID_V10_CONFIG');
 await ensure(pool);
 await pool.query(`INSERT INTO vsp_cp16_coupons(code_hash,capacity,permanent,reserved_for)
   VALUES($1,10,true,$2) ON CONFLICT DO NOTHING`,[digest,reservedFor]);
 const row=(await pool.query(`SELECT capacity,permanent,redeemed_at IS NOT NULL AS redeemed
   FROM vsp_cp16_coupons WHERE code_hash=$1 AND capacity=10 AND permanent AND disabled_at IS NULL
   AND reserved_for IS NOT DISTINCT FROM $2::text`,[digest,reservedFor])).rows[0];
 if(!row)throw Error('V10_ISSUE_CONFLICT');
 return row;
}
async function subscribe(pool,tenantId,{action,capacity,coupon},stripe=checkout.configured()){
 const {plans}=await import('./cp16/prices.mjs');
 const plan=plans.find(p=>p.capacity===capacity);
 if(!plan||!['status','redeem','cancel','checkout'].includes(action))return fail(400,'INVALID_PLAN');
 const state=(name,extra={})=>({ok:true,tenantId,capacity,amount:plan.mxn*100,mode:'test',currency:'mxn',
  checkoutEnabled:!!stripe&&name!=='active',charges:false,renewal:false,cardRequired:false,state:name,active:name==='active',...extra});
 const describe=row=>row.capacity===capacity?state('active',{source:row.source,total:row.total,
  permanent:row.permanent,expires:row.expires}):state('different',{boundCapacity:row.capacity});
 const locked=fn=>withTenant(pool,tenantId,fn);
 const first=await locked(async db=>{
  const current=await active(db,tenantId);
  if(current)return describe(current);
  if(action==='checkout'||action==='redeem'){
   const request=await db.query('SELECT capacity FROM vsp_cp16_plan_requests WHERE tenant_id=$1 FOR UPDATE',[tenantId]);
   if(request.rows[0]?.capacity!==capacity)return fail(409,'PLAN_CHANGED');
  }
  const binding=(await db.query(`SELECT *,created_at>now()-interval '20 hours' AS fresh
   FROM vsp_cp16_test_checkouts WHERE tenant_id=$1 FOR UPDATE`,[tenantId])).rows[0];
  if(binding&&binding.capacity!==capacity)return state('different',{boundCapacity:binding.capacity});
  if(binding&&action==='redeem')return fail(409,'CHECKOUT_ALREADY_RESERVED');
  if(binding)return {binding};
  if(action==='checkout')return stripe?{binding:await checkout.reserve(db,tenantId,plan)}:fail(503,'TEST_NOT_READY');
  if(action!=='redeem')return state('ready');
  if(typeof coupon!=='string'||coupon.length>64||!/^[A-Z0-9-]{8,64}$/i.test(coupon.trim()))
   return fail(400,'COUPON_UNAVAILABLE');
  const result=await db.query(`UPDATE vsp_cp16_coupons SET redeemed_at=clock_timestamp(),redeemed_by=$1
    WHERE code_hash=$2 AND capacity=$3 AND disabled_at IS NULL AND redeemed_by IS NULL
    AND (reserved_for IS NULL OR reserved_for=$1)
    AND (permanent OR NOT EXISTS (SELECT 1 FROM vsp_cp16_coupons WHERE redeemed_by=$1))
    RETURNING code_hash`,[tenantId,hashCode(coupon),capacity]);
  if(!result.rowCount)return fail(409,'COUPON_UNAVAILABLE');
  await db.query(`INSERT INTO vsp_cp16_subscriptions(tenant_id,capacity,permanent,coupon_hash,activated_at,expires_at)
   SELECT redeemed_by,capacity,permanent,code_hash,redeemed_at,
    CASE WHEN permanent THEN NULL ELSE redeemed_at+interval '360 hours' END
    FROM vsp_cp16_coupons WHERE code_hash=$1
   ON CONFLICT(tenant_id) DO UPDATE SET capacity=excluded.capacity,permanent=excluded.permanent,
    coupon_hash=excluded.coupon_hash,activated_at=excluded.activated_at,expires_at=excluded.expires_at
    WHERE NOT vsp_cp16_subscriptions.permanent AND vsp_cp16_subscriptions.expires_at<=clock_timestamp()`,[result.rows[0].code_hash]);
  const verified=await active(db,tenantId);
  if(!verified||verified.capacity!==capacity)return fail(409,'SUBSCRIPTION_UNCONFIRMED');
  return describe(verified);
 });
 if(!first.binding)return first;
 return checkout.reconcile({binding:first.binding,plan,action,stripe,state,fail,locked});
}

module.exports={ensure,withTenant,active,issueV10,subscribe,hashCode,validId,fail};

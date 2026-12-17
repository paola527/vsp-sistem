'use strict';
const {createHash,randomBytes}=require('node:crypto');
const {ensure,withTenant,validId}=require('./render-subscriptions');
const hash=value=>createHash('sha256').update(value).digest('hex');
function accounts(env=process.env){
 const values=[env.VSP_V10_ACCOUNT_SHA256,...(env.VSP_V10_ADDITIONAL_SHA256||'').split(',')];
 return [...new Set(values.filter(value=>/^[a-f0-9]{64}$/.test(value)))];
}
async function activateSelected(pool,session,tenant,env=process.env){
 for(const target of accounts(env)){
  const result=await activate(pool,target,session,tenant);
  if(result)return result;
 }
}
async function provision(pool,target){
 if(!/^[a-f0-9]{64}$/.test(target))throw Error('INVALID_ACCOUNT');
 await ensure(pool);
 await pool.query('INSERT INTO vsp_cp16_v10_grants(account_hash) VALUES($1) ON CONFLICT DO NOTHING',[target]);
 return (await pool.query('SELECT capacity,permanent,total_mxn,tenant_id IS NOT NULL AS assigned FROM vsp_cp16_v10_grants WHERE account_hash=$1',[target])).rows[0];
}
async function activate(pool,target,session,tenant){
 if(!target||!session||!validId(tenant))return;
 return withTenant(pool,tenant,async db=>{
  const g=await db.query('SELECT 1 FROM vsp_cp16_v10_grants WHERE account_hash=$1 AND session_hash=$2 AND tenant_id IS NULL FOR UPDATE',[target,hash(session)]);
  if(!g.rowCount)return;
  if((await db.query('SELECT 1 FROM vsp_cp16_test_checkouts WHERE tenant_id=$1',[tenant])).rowCount)return;
  const digest=randomBytes(32).toString('hex');
  await db.query(`INSERT INTO vsp_cp16_coupons(code_hash,capacity,permanent,reserved_for,redeemed_by,redeemed_at)
    VALUES($1,10,true,$2,$2,now())`,[digest,tenant]);
  const plan=await db.query(`INSERT INTO vsp_cp16_subscriptions(tenant_id,capacity,permanent,coupon_hash,activated_at)
   VALUES($1,10,true,$2,now()) ON CONFLICT(tenant_id) DO UPDATE SET capacity=10,permanent=true,
   coupon_hash=excluded.coupon_hash,activated_at=now(),expires_at=NULL WHERE NOT vsp_cp16_subscriptions.permanent RETURNING tenant_id`,[tenant,digest]);
  if(!plan.rowCount)return {ok:false};
  await db.query('UPDATE vsp_cp16_v10_grants SET tenant_id=$2,session_hash=NULL WHERE account_hash=$1',[target,tenant]);
  return {ok:true};
 });
}
// Called only after password authentication AND verified membership lookup.
async function signedIn(pool,target,email,session,tenants){
 if(!target||!session||hash(email.trim().toLowerCase())!==target)return;
 const owners=tenants.filter(t=>t.role==='owner'&&validId(String(t.id)));
 if(!owners.length)return;
 const grant=await provision(pool,target);
 if(grant.assigned)return;
 await pool.query('UPDATE vsp_cp16_v10_grants SET session_hash=$2 WHERE account_hash=$1 AND tenant_id IS NULL',[target,hash(session)]);
 if(owners.length===1)return activate(pool,target,session,String(owners[0].id));
}
async function onLogin(pool,email,session,tenants,env=process.env){
 const target=hash(email.trim().toLowerCase());
 if(accounts(env).includes(target))return signedIn(pool,target,email,session,tenants);
}
module.exports={provision,signedIn,activate,accounts,activateSelected,onLogin};

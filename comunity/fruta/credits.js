'use strict';
// Only test Checkout. No plan, user input, redirect or public webhook grants units.
const {withTenant}=require('../render-subscriptions');
const {configured}=require('../render-test-checkout');
const {safeStripeUrl}=require('../stripe-test');
const {randomUUID}=require('node:crypto');
const back='https://vsp-sistem-bridge-stage.onrender.com/cp-ui-16';
const units=10;
const fields=s=>[s.tenantId,s.brandId,s.businessKey];
const where='tenant_id=$1 AND brand_id=$2 AND business_key=$3';
function pricing(env=process.env){
 const cost=Number(env.VSP_FRUTA_TEST_COST_CENTS),markup=Number(env.VSP_FRUTA_TEST_MARKUP_PERCENT);
 if(!Number.isSafeInteger(cost)||cost<1||cost>500000||!Number.isInteger(markup)||markup<0||markup>100)return null;
 return {units,cents:Math.ceil(cost*units*(100+markup)/100),seconds:5};
}
const charge=seconds=>Math.ceil(seconds/5);
const enabled=()=>process.env.VSP_FRUTA_TEST_CREDITS==='true';
function ledger(pool,scope,fn){
 return withTenant(pool,scope.tenantId,db=>fn(db,fields(scope)));
}
async function balance(db,args){
 const r=await db.query(`SELECT COALESCE(sum(delta),0)::int AS available FROM vsp_fruta_test_credits
 WHERE ${where} AND (state IN ('paid','spent') OR (state='held' AND expires>now()))`,args);
 return r.rows[0].available;
}
async function reserve(pool,scope,id,seconds){
 return ledger(pool,scope,async(db,args)=>{
  const debit=charge(seconds);
  if(await balance(db,args)<debit)return false;
  const r=await db.query(`INSERT INTO vsp_fruta_test_credits
   (tenant_id,brand_id,business_key,id,delta,state,expires) VALUES($1,$2,$3,$4,$5,'held',now()+interval '10 minutes')
   ON CONFLICT DO NOTHING`,[...args,id,-debit]);
  return r.rowCount===1;
 });
}
async function settle(db,scope,id,success){
 const result=await db.query(`UPDATE vsp_fruta_test_credits SET state=$5 WHERE ${where}
  AND id=$4 AND state='held' AND expires>now()`,[...fields(scope),id,success?'spent':'released']);
 return result.rowCount===1;
}
async function purchase({pool,scope,action,price,stripe}){
 const read=()=>ledger(pool,scope,async(db,args)=>({
  available:await balance(db,args),
  pending:(await db.query(`SELECT * FROM vsp_fruta_test_credits WHERE ${where} AND state='pending'`,args)).rows[0]
 }));
 let {pending,available}=await read();
 if(!pending&&action==='buy'){
  const id=randomUUID();
  await ledger(pool,scope,(db,args)=>db.query(`INSERT INTO vsp_fruta_test_credits
   (tenant_id,brand_id,business_key,id,delta,cents,state) VALUES($1,$2,$3,$4,$5,$6,'pending')
   ON CONFLICT DO NOTHING`,[...args,id,price.units,price.cents]));
  ({pending,available}=await read());
 }
 if(!pending)return {available,price};
 const {id,delta,cents}=pending;
 if(!pending.session_id){
  if(action!=='buy')return {available,price:{...price,cents,units:delta},pending:true};
  if(Date.now()-new Date(pending.created_at).getTime()>23*3600000)throw Error('RECONCILE_ORDER');
  const body=new URLSearchParams({mode:'payment',client_reference_id:id,'metadata[fruta_order]':id,
   'line_items[0][quantity]':'1','line_items[0][price_data][currency]':'mxn',
   'line_items[0][price_data][unit_amount]':String(cents),
   'line_items[0][price_data][product_data][name]':'Prueba Frutanovelas · '+delta+' créditos',
   success_url:back,cancel_url:back});
  const created=await stripe('checkout/sessions',body,'fruta-test-'+id);
  if(created.livemode!==false||!/^cs_test_[A-Za-z0-9]+$/.test(created.id))throw Error('INVALID_SESSION');
  pending.session_id=created.id;
  await ledger(pool,scope,(db,args)=>db.query(`UPDATE vsp_fruta_test_credits SET session_id=$5
   WHERE ${where} AND id=$4 AND state='pending' AND session_id IS NULL`,[...args,id,created.id]));
 }
 const s=await stripe('checkout/sessions/'+pending.session_id);
 if(s.id!==pending.session_id||s.livemode!==false||s.client_reference_id!==id||s.metadata?.fruta_order!==id||
    s.mode!=='payment'||s.currency!=='mxn'||s.amount_total!==cents)throw Error('PAYMENT_MISMATCH');
 const paid=s.status==='complete'&&s.payment_status==='paid'&&/^pi_[a-zA-Z0-9]+$/.test(s.payment_intent);
 if(paid||s.status==='expired'){
  await ledger(pool,scope,(db,args)=>db.query(`UPDATE vsp_fruta_test_credits SET state=$6,intent=$7
   WHERE ${where} AND id=$4 AND session_id=$5 AND state='pending'`,
    [...args,id,s.id,paid?'paid':'expired',paid?s.payment_intent:null]));
  return {available:(await read()).available,price};
 }
 return {available,price:{...price,cents,units:delta},pending:true,url:s.status==='open'?safeStripeUrl(s.url):null};
}
function mount({app,cp16,guard,base,reply,fail}){
 app.post(base+'/credits',...cp16.guard,guard,async(req,res)=>{
  if(!enabled())return reply(res,{enabled:false});
  const price=pricing(),stripe=configured();
  if(!price||!stripe)return fail(res,503,'FRUIT_STORE_OFFLINE');
  const action=req.body?.action;
  if(!['balance','buy'].includes(action))return fail(res,400,'INVALID_ACTION');
  if(action==='buy'&&req.body.cents!==price.cents)return fail(res,409,'PRICE_CHANGED');
  try{return reply(res,{enabled:true,...await purchase({pool:app.locals.vspQaPool,scope:req.flyer,action,price,stripe})})}
  catch{return fail(res,503,'PAYMENT_UNCONFIRMED')}
 });
}
module.exports={pricing,charge,reserve,settle,enabled,purchase,mount,ledger};

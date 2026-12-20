'use strict';
// Independent real and test ledgers. No plan, user input, redirect or public webhook grants units.
const {withTenant}=require('../render-subscriptions');
const {configured}=require('../render-test-checkout');
const {stripeRequest,safeStripeUrl}=require('../stripe-test');
const {randomUUID}=require('node:crypto');
const back='https://vsp-sistem-bridge-stage.onrender.com/cp-ui-16';
const units=10;
const fields=s=>[s.tenantId,s.brandId,s.businessKey];
const where='tenant_id=$1 AND brand_id=$2 AND business_key=$3';
const live=(env=process.env)=>env.VSP_FRUTA_LIVE_CREDITS==='true'&&env.VSP_FRUTA_TEST_CREDITS!=='true';
const table=()=>live()?'vsp_fruta_live_credits':'vsp_fruta_test_credits';
function checkout(env=process.env){
 if(!live(env))return configured();
 const secret=env.VSP_FRUTA_STRIPE_SECRET_KEY;
 if(!/^sk_live_[a-zA-Z0-9]{20,}$/.test(secret||''))return null;
 return (endpoint,body,key)=>stripeRequest(secret,endpoint,{method:body?'POST':'GET',body,key});
}
function quote(values,units=10){
  if(values.length!==4||!values.every(v=>/^[0-9]{1,7}$/.test(v)))return null;
  const [cost,margin,fee,fixed]=values.map(Number);
  if(!cost||!margin||margin+fee>=10000)return null;
  const cents=Math.ceil((cost*units+fixed)*10000/(10000-margin-fee));
  return cents>=1000&&cents<=99999999?{units,cents,seconds:3}:null;
}
function pricing(env=process.env){
 if(live(env)){
  // Cost per generated scene plus fees per package. Margin is a share of sale price.
  const names=['COST_CENTS','MARGIN_BPS','FEE_BPS','FIXED_FEE_CENTS'];
  const values=names.map(n=>env['VSP_FRUTA_LIVE_'+n]);
  return quote(values,units);
 }
 const cost=Number(env.VSP_FRUTA_TEST_COST_CENTS),markup=Number(env.VSP_FRUTA_TEST_MARKUP_PERCENT);
 if(!Number.isSafeInteger(cost)||cost<1||cost>500000||!Number.isInteger(markup)||markup<0||markup>100)return null;
 return {units,cents:Math.ceil(cost*units*(100+markup)/100),seconds:5};
}
const charge=(seconds,real=live())=>Math.ceil(seconds/(real?3:5));
const enabled=()=>live()||process.env.VSP_FRUTA_TEST_CREDITS==='true';
const omniReady=(env=process.env)=>live(env)&&env.VSP_FRUTA_OMNI_ENABLED==='true'&&!!env.GEMINI_API_KEY?.trim();
function ledger(pool,scope,fn){
 return withTenant(pool,scope.tenantId,db=>fn(db,fields(scope)));
}
async function balance(db,args){
 const r=await db.query(`SELECT COALESCE(sum(${live()?'delta+general_units':'delta'}),0)::int AS available FROM ${table()}
 WHERE ${where} AND (state IN ('paid','spent') OR (state='held' AND expires>now()))`,args);
 return r.rows[0].available;
}
// Only a committed MP4 can prove success after a process restart.
async function videoState(pool,scope,id){
 return ledger(pool,scope,async(db,args)=>{
  const params=[...args,id];
  const media=await db.query(`SELECT id::text FROM vsp_cp16_media WHERE ${where}
   AND request_id=$4 AND saved_at IS NOT NULL AND media_url LIKE 'data:video/mp4;%'`,params);
  if(media.rows[0])return {state:'saved',mediaId:media.rows[0].id};
  if(!enabled())return null;
  const row=(await db.query(`SELECT state,expires>now() AS active FROM ${table()}
   WHERE ${where} AND id=$4 AND delta<0`,params)).rows[0];
  if(!row)return null;
  if(row.state==='released')return {state:'failed'};
  return {state:row.state==='held'&&row.active?'processing':'uncertain'};
 });
}
// Called under the existing tenant lock. A unique reference distinguishes each
// attempt, including an interrupted cross-store reservation before local commit.
async function reconcile(db,args,bridge){
 const {pending,available}=await bridge({action:'read'});
 if(!Array.isArray(pending)||!Number.isSafeInteger(available))throw Error('INVALID_BALANCE');
 if(!pending.length)return available;
 const {rows}=await db.query(`SELECT general_ref AS ref,state,expires>now() AS active
  FROM vsp_fruta_live_credits WHERE ${where} AND general_ref=ANY($4::uuid[])`,[...args,pending]);
 const results=[];
 for(const ref of pending){
  const row=rows.find(x=>x.ref===ref);
  if(row?.state==='held'&&row.active)continue;
  results.push({ref,outcome:row?.state==='spent'?'spent':'released'});
 }
 return results.length?(await bridge({action:'resolve',results})).available:available;
}
async function combined(pool,scope,bridge){
 return ledger(pool,scope,async(db,args)=>{
  const video=await balance(db,args);
  const general=live()&&bridge?await reconcile(db,args,bridge):0;
  if(!Number.isSafeInteger(general)||general<0)throw Error('INVALID_BALANCE');
  return {video,general,available:video+general};
 });
}
async function reserve(pool,scope,id,seconds,bridge){
 return ledger(pool,scope,async(db,args)=>{
  const debit=charge(seconds);
  const video=await balance(db,args);
  if(video<debit){
   if(!live()||!bridge||![5,9].includes(seconds)||video<0)return false;
   const units=debit-video;
   if(await reconcile(db,args,bridge)<units)return false;
   const token=randomUUID();
   const inserted=await db.query(`INSERT INTO vsp_fruta_live_credits
     (tenant_id,brand_id,business_key,id,delta,state,expires,general_units,general_ref)
     VALUES($1,$2,$3,$4,$5,'held',now()+interval '10 minutes',$6,$7) ON CONFLICT DO NOTHING`,
     [...args,id,-debit,units,token]);
   if(!inserted.rowCount)throw Error('HOLD_CONFLICT');
   const held=await bridge({action:'hold',requestId:id,units,token});
   if(held.token!==token)throw Error('HOLD_UNCONFIRMED');
   return true;
  }
  const r=await db.query(`INSERT INTO ${table()}
   (tenant_id,brand_id,business_key,id,delta,state,expires) VALUES($1,$2,$3,$4,$5,'held',now()+interval '10 minutes')
   ON CONFLICT DO NOTHING`,[...args,id,-debit]);
  return r.rowCount===1;
 });
}
async function settle(db,scope,id,success){
 const result=await db.query(`UPDATE ${table()} SET state=$5 WHERE ${where}
  AND id=$4 AND state='held' AND expires>now()`,[...fields(scope),id,success?'spent':'released']);
 return result.rowCount===1;
}
// Only notify the account after the scoped Render transaction has committed.
// A lost response is safe to retry because Floot only resolves a held token once.
async function finalize(pool,scope,id,bridge){
 if(!live()||!bridge)return;
 const row=await ledger(pool,scope,async(db,args)=>(await db.query(
  `SELECT general_ref AS ref,state AS outcome FROM vsp_fruta_live_credits
   WHERE ${where} AND id=$4 AND general_ref IS NOT NULL AND state IN ('spent','released')`,
   [...args,id])).rows[0]);
 if(!row?.ref)return;
 const resolve=()=>bridge({action:'resolve',results:[row]});
 try{await resolve()}catch{await resolve()}
}
async function purchase({pool,scope,action,price,stripe,quoted=price.cents}){
 const read=()=>ledger(pool,scope,async(db,args)=>({
  available:await balance(db,args),
  pending:(await db.query(`SELECT * FROM ${table()} WHERE ${where} AND state='pending'`,args)).rows[0]
 }));
 let {pending,available}=await read();
 if(action==='buy'&&quoted!==(pending?.cents??price.cents))throw Error('PRICE_CHANGED');
 if(!pending&&action==='buy'){
  const id=randomUUID();
  await ledger(pool,scope,(db,args)=>db.query(`INSERT INTO ${table()}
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
   'line_items[0][price_data][product_data][name]':(live()?'Frutanovelas IA · ':'Prueba Frutanovelas · ')+delta+' créditos',
   success_url:back,cancel_url:back});
  const created=await stripe('checkout/sessions',body,(live()?'fruta-live-':'fruta-test-')+id);
  if(created.livemode!==live()||!(live()?/^cs_live_[A-Za-z0-9]+$/:/^cs_test_[A-Za-z0-9]+$/).test(created.id))throw Error('INVALID_SESSION');
  pending.session_id=created.id;
  await ledger(pool,scope,(db,args)=>db.query(`UPDATE ${table()} SET session_id=$5
   WHERE ${where} AND id=$4 AND state='pending' AND session_id IS NULL`,[...args,id,created.id]));
 }
 const s=await stripe('checkout/sessions/'+pending.session_id);
 if(s.id!==pending.session_id||s.livemode!==live()||s.client_reference_id!==id||s.metadata?.fruta_order!==id||
    s.mode!=='payment'||s.currency!=='mxn'||s.amount_total!==cents)throw Error('PAYMENT_MISMATCH');
 const paid=s.status==='complete'&&s.payment_status==='paid'&&/^pi_[a-zA-Z0-9]+$/.test(s.payment_intent);
 if(paid||s.status==='expired'){
  await ledger(pool,scope,(db,args)=>db.query(`UPDATE ${table()} SET state=$6,intent=$7
   WHERE ${where} AND id=$4 AND session_id=$5 AND state='pending'`,
    [...args,id,s.id,paid?'paid':'expired',paid?s.payment_intent:null]));
  return {available:(await read()).available,price};
 }
 return {available,price:{...price,cents,units:delta},pending:true,url:s.status==='open'?safeStripeUrl(s.url):null};
}
function mount({app,cp16,guard,base,reply,fail,wallet}){
 app.post(base+'/credits',...cp16.guard,guard,async(req,res)=>{
  if(!enabled())return reply(res,{enabled:false});
  const action=req.body?.action;
  const price=pricing(),stripe=checkout();
  if(action==='balance'&&live()&&wallet){
   try{
    const pool=app.locals.vspQaPool,scope=req.flyer;
    const shop=price&&stripe?await purchase({pool,scope,action,price,stripe}):{price:null};
    const totals=await combined(pool,scope,wallet(req));
    if(!Number.isSafeInteger(totals.available))throw Error();
    return reply(res,{enabled:true,live:true,omni:omniReady(),...shop,...totals});
   }catch{return fail(res,503,'FRUIT_STORE_OFFLINE')}
  }
  if(action==='balance'&&live()&&(!price||!stripe)){
   try{
    const available=await ledger(app.locals.vspQaPool,req.flyer,balance);
    if(!Number.isSafeInteger(available))throw Error();
    return reply(res,{enabled:true,live:true,omni:omniReady(),available,price:null});
   }catch{return fail(res,503,'FRUIT_STORE_OFFLINE')}
  }
  if(!price||!stripe)return fail(res,503,'FRUIT_STORE_OFFLINE');
  if(!['balance','buy'].includes(action))return fail(res,400,'INVALID_ACTION');
  if(action==='buy'&&req.body.live!==live())return fail(res,409,'PRICE_CHANGED');
  try{return reply(res,{enabled:true,live:live(),omni:omniReady(),...await purchase({pool:app.locals.vspQaPool,scope:req.flyer,action,price,stripe,quoted:req.body.cents??null})})}
  catch(e){return e.message==='PRICE_CHANGED'?fail(res,409,'PRICE_CHANGED'):fail(res,503,'PAYMENT_UNCONFIRMED')}
 });
}
const shopReady=()=>Boolean(live()&&pricing()&&checkout());
module.exports={finalize,combined,shopReady,quote,live,omniReady,pricing,charge,reserve,settle,enabled,purchase,mount,ledger,videoState};

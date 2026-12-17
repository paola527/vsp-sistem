'use strict';
// Preserve CP16 test-only price, invoice and subscription verification on Render.
const {randomUUID}=require('node:crypto');
const {stripeRequest,safeStripeUrl}=require('./stripe-test');
const origin="https://vsp-sistem-bridge-stage.onrender.com";
const checkout=/^cs_test_[a-zA-Z0-9_]{1,220}$/;


const tag=(p)=>"cp16-v"+p.capacity;

// Only this server catalog determines the amount. The return URL contains no credential.
function checkoutFields(plan,id){
 const url=origin+"/landing?cuenta="+id+"&capacity="+plan.capacity;
 return new URLSearchParams({
  mode:"subscription",locale:"es","payment_method_types[0]":"card",
  "line_items[0][price_data][currency]":"mxn",
  "line_items[0][price_data][unit_amount]":String(plan.mxn*100),
  "line_items[0][price_data][recurring][interval]":"month",
  "line_items[0][price_data][product_data][name]":"COMUNITY V"+plan.capacity+" · Prueba",
  "line_items[0][quantity]":"1",client_reference_id:id,
  "metadata[vsp_tenant_id]":id,"metadata[vsp_plan_id]":tag(plan),
  "subscription_data[metadata][vsp_tenant_id]":id,"subscription_data[metadata][vsp_plan_id]":tag(plan),
  success_url:url+"&pago=regreso#registro",cancel_url:url+"&pago=cancelado#registro"
 });
}
function matches(s,id,p){
 return s?.livemode===false&&s.mode==="subscription"&&checkout.test(s.id)&&
  s.client_reference_id===id&&s.metadata?.vsp_tenant_id===id&&s.metadata?.vsp_plan_id===tag(p)&&
  s.currency==="mxn"&&s.amount_total===p.mxn*100;
}
function verifiedPeriod(s,id,p,now=Date.now()){
 if(!matches(s,id,p)||s.status!=="complete"||s.payment_status!=="paid")return null;
 const sub=s.subscription,item=sub?.items?.data?.[0],price=item?.price,invoice=sub?.latest_invoice;
 const until=item?.current_period_end??sub?.current_period_end;
 const paid=invoice?.parent?.subscription_details?.subscription??invoice?.subscription;
 if(!/^cus_[A-Za-z0-9]+$/.test(s.customer)||!/^sub_[A-Za-z0-9]+$/.test(sub?.id)||
    sub.livemode!==false||sub.status!=="active"||sub.customer!==s.customer||
    sub.metadata?.vsp_tenant_id!==id||sub.metadata?.vsp_plan_id!==tag(p)||
    sub.items?.has_more!==false||sub.items.data.length!==1||item?.quantity!==1||
    price?.livemode!==false||price.currency!=="mxn"||price.unit_amount!==p.mxn*100||
    price.recurring?.interval!=="month"||price.recurring.interval_count!==1||
    invoice?.livemode!==false||invoice.status!=="paid"||invoice.customer!==s.customer||paid!==sub.id||
    invoice.amount_paid!==p.mxn*100||invoice.currency!=="mxn"||
    !Number.isSafeInteger(until)||until*1000<=now)return null;
 return until;
}

function configured(env=process.env){
 const key=env.STRIPE_TEST_SECRET_KEY;
 if(env.VSP_STRIPE_TEST_CHECKOUT_ENABLED!=='true'||!/^sk_test_[A-Za-z0-9]+$/.test(key))return null;
 return (path,body,idempotency)=>stripeRequest(key,path,body?{method:'POST',body,key:idempotency}:{});
}
async function reserve(db,id,plan){
 const request=randomUUID();
 return (await db.query(`INSERT INTO vsp_cp16_test_checkouts(tenant_id,capacity,request_id)
    VALUES($1,$2,$3) RETURNING *,true AS fresh`,[id,plan.capacity,request])).rows[0];
}
async function reconcile({binding:b,plan,action,stripe,state,fail,locked}){
 const id=b.tenant_id,pending=!b.checkout_id;
 if(!stripe)return fail(503,'TEST_NOT_READY');
 if(pending&&!b.fresh)return fail(409,'CHECKOUT_REVIEW_REQUIRED');
 if(pending&&action!=='checkout')return state('pending');
 if(!pending&&!checkout.test(b.checkout_id))return fail(409,'CHECKOUT_CONFLICT');
 const path='checkout/sessions/'+encodeURIComponent(b.checkout_id);
 const session=pending?await stripe('checkout/sessions',checkoutFields(plan,id),'cp16-'+b.request_id):
  await stripe(path+'?expand%5B%5D=subscription.latest_invoice');
 if(!matches(session,id,plan)||(!pending&&session.id!==b.checkout_id))return fail(502,'INVALID_CHECKOUT');
 if(action==='cancel'&&session.status==='open'){
  const expired=await stripe(path+'/expire',new URLSearchParams(),'cancel-'+b.request_id);
  if(expired.id!==session.id||expired.livemode!==false||expired.status!=='expired')return fail(409,'CHECKOUT_CONFLICT');
  session.status='expired';
 }
 return locked(async db=>{
  const linked=await db.query(`UPDATE vsp_cp16_test_checkouts SET checkout_id=$3
    WHERE tenant_id=$1 AND request_id=$2 AND (checkout_id IS NULL OR checkout_id=$3)
    RETURNING subscription_id`,[id,b.request_id,session.id]);
  if(!linked.rowCount)return fail(409,'CHECKOUT_CONFLICT');
  if(session.status==='expired'&&!linked.rows[0].subscription_id){
   await db.query('DELETE FROM vsp_cp16_test_checkouts WHERE tenant_id=$1 AND request_id=$2',[id,b.request_id]);
   return state('ready');
  }
  if(session.status==='open'){
   if(action!=='checkout')return state('open');
   const checkoutUrl=safeStripeUrl(session.url);
   return checkoutUrl?state('open',{checkoutUrl}):fail(502,'INVALID_CHECKOUT');
  }
  const end=verifiedPeriod(session,id,plan);
  if(end===null)return fail(409,'PAYMENT_UNCONFIRMED');
  const paid=await db.query(`UPDATE vsp_cp16_test_checkouts SET customer_id=$3,subscription_id=$4,
    paid_until=to_timestamp($5),paid_amount=$6
    WHERE tenant_id=$1 AND request_id=$2 AND (subscription_id IS NULL OR (subscription_id=$4 AND customer_id=$3))
    RETURNING paid_until`,[id,b.request_id,session.customer,session.subscription.id,end,plan.mxn*100]);
  return paid.rowCount?state('active',{source:'stripe',total:plan.mxn*100,expires:paid.rows[0].paid_until}):fail(409,'CHECKOUT_CONFLICT');
 });
}
module.exports={configured,reserve,reconcile};

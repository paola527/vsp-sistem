import {sql, type Kysely} from "kysely";
import {createHash,randomUUID} from "node:crypto";
import {plans} from "./comunityCp16Prices";

type Input={tenantId:string;capacity:number;action:string;coupon?:string};
type Stripe=(path:string,body?:URLSearchParams,idempotency?:string)=>Promise<any>;
type Binding={checkout_id:string;plan_id:string;request_id:string;fresh:boolean};
type Plan=typeof plans[number];
const origin="https://vsp-sistem-bridge-stage.onrender.com";
const checkout=/^cs_test_[a-zA-Z0-9_]{1,220}$/;
const tenant=/^[1-9]\d{0,18}$/;
const fail=(status:number,code:string)=>({ok:false,status,code});
const tag=(p:Plan)=>"cp16-v"+p.capacity;

// Only this server catalog determines the amount. The return URL contains no credential.
function checkoutFields(plan:Plan,id:string){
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
function matches(s:any,id:string,p:Plan){
 return s?.livemode===false&&s.mode==="subscription"&&checkout.test(s.id)&&
  s.client_reference_id===id&&s.metadata?.vsp_tenant_id===id&&s.metadata?.vsp_plan_id===tag(p)&&
  s.currency==="mxn"&&s.amount_total===p.mxn*100;
}
function verifiedPeriod(s:any,id:string,p:Plan,now=Date.now()){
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

async function applyQuota(tx:Kysely<any>,id:string,n:number,until:number|null){
 if(until===null?n!==10:(!Number.isFinite(until)||until<=Date.now()/1000))throw Error("INVALID_PERIOD");
 const result=await sql`INSERT INTO comunity_tenant_page_limits(tenant_id,unlimited_pages,cp16_capacity,cp16_until)
   VALUES(${id},false,${n},CASE WHEN ${until===null} THEN 'infinity'::timestamptz ELSE to_timestamp(${until}::double precision) END)
   ON CONFLICT(tenant_id) DO UPDATE SET cp16_capacity=excluded.cp16_capacity,
     cp16_until=excluded.cp16_until,updated_at=now()
   RETURNING tenant_id`.execute(tx);
 if(!result.rows.length)throw Error("QUOTA_UNCONFIRMED");
}

export async function subscribe(db:Kysely<any>,userId:string,input:Input,stripe:Stripe|null){
 const {tenantId:id,capacity,action}=input;
 const plan=plans.find(p=>p.capacity===capacity);
 if(!tenant.test(id)||!tenant.test(userId)||!plan||!["status","redeem","checkout","cancel"].includes(action))
  return fail(400,"INVALID_PLAN");
 const ok=(state:string,extra:Record<string,unknown>={})=>({ok:true,status:200,mode:"test",tenantId:id,capacity,
  amount:plan.mxn*100,currency:"mxn",state,active:state==="active",checkoutEnabled:!!stripe,...extra});
 const lock=async(tx:Kysely<any>)=>(await sql`SELECT t.id FROM comunity_tenants t
   JOIN comunity_tenant_users m ON m.tenant_id=t.id
   WHERE t.id=${id} AND m.user_id=${userId} AND m.role='owner' FOR UPDATE OF t,m`.execute(tx)).rows.length>0;
 const first=await db.transaction().execute(async tx=>{
  if(!await lock(tx))return fail(403,"OWNER_CONFIRMATION_REQUIRED");
  const current=(await sql<{cp16_capacity:number;expires:string|null;coupon:boolean;permanent:boolean}>`
   SELECT l.cp16_capacity,
   CASE WHEN isfinite(l.cp16_until) THEN to_char(l.cp16_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS expires,
   l.cp16_until='infinity'::timestamptz AS permanent,
   EXISTS(SELECT 1 FROM comunity_cp16_coupons c WHERE c.tenant_id=l.tenant_id AND c.capacity=l.cp16_capacity
    AND c.redeemed_at IS NOT NULL AND (
      (c.permanent_for_tenant=l.tenant_id AND l.cp16_capacity=10 AND l.cp16_until='infinity'::timestamptz)
      OR (c.permanent_for_tenant IS NULL AND isfinite(l.cp16_until) AND c.redeemed_at+interval '360 hours'>now())
    )) AS coupon
   FROM comunity_tenant_page_limits l WHERE l.tenant_id=${id} AND l.cp16_until>now() FOR UPDATE`.execute(tx)).rows[0];
  if(current){
   if(current.permanent&&(!current.coupon||current.cp16_capacity!==10))return fail(409,"PAYMENT_UNCONFIRMED");
   if(current.cp16_capacity!==capacity)return ok("different",{boundCapacity:current.cp16_capacity});
   return ok("active",{source:current.coupon?"coupon":"stripe",total:current.coupon?0:plan.mxn*100,
    expires:current.expires,...(current.permanent?{permanent:true}:{})});
  }
  const binding=(await sql<Binding>`SELECT checkout_id,plan_id,request_id::text,created_at>now()-interval '20 hours' AS fresh
    FROM comunity_stripe_test_checkout_bindings WHERE tenant_id=${id} AND plan_id LIKE 'cp16-v%' FOR UPDATE`.execute(tx)).rows[0];
  if(binding&&binding.plan_id!==tag(plan)){
   const bound=plans.find(p=>tag(p)===binding.plan_id);
   return bound?ok("different",{boundCapacity:bound.capacity}):fail(409,"CHECKOUT_CONFLICT");
  }
  if(action==="redeem"){
   if(binding)return fail(409,"CHECKOUT_ALREADY_RESERVED");
   const code=typeof input.coupon==="string"?input.coupon.trim().toUpperCase():"";
   if(!/^[A-Z0-9-]{8,64}$/.test(code))return fail(400,"COUPON_UNAVAILABLE");
   const hash=createHash("sha256").update(code).digest("hex");
   const row=(await sql<{until:string|null;permanent:boolean}>`UPDATE comunity_cp16_coupons SET tenant_id=${id},capacity=${capacity},redeemed_at=now()
    WHERE code_hash=${hash} AND tenant_id IS NULL AND NOT EXISTS(SELECT 1 FROM comunity_cp16_coupons WHERE tenant_id=${id})
    AND (permanent_for_tenant IS NULL OR (permanent_for_tenant=${id} AND ${capacity}=10))
    RETURNING permanent_for_tenant IS NOT NULL AS permanent,
      CASE WHEN permanent_for_tenant IS NULL THEN extract(epoch FROM redeemed_at+interval '360 hours')::text END AS until`.execute(tx)).rows[0];
   if(!row)return fail(409,"COUPON_UNAVAILABLE");
   const until=row.permanent?null:Number(row.until);
   await applyQuota(tx,id,capacity,until);
   return ok("active",{source:"coupon",total:0,expires:until===null?null:new Date(until*1000).toISOString(),...(row.permanent?{permanent:true}:{})});
  }
  if(!binding&&action!=="checkout"){
   const previous=(await sql<{cp16_capacity:number}>`SELECT cp16_capacity FROM comunity_tenant_page_limits
    WHERE tenant_id=${id} AND cp16_until<=now()`.execute(tx)).rows[0];
   return ok("ready",{renewal:!!previous,previousCapacity:previous?.cp16_capacity});
  }
  if(!stripe)return fail(503,"TEST_NOT_READY");
  if(binding)return {binding};
  const requestId=randomUUID(),pending="pending:"+requestId;
  await sql`INSERT INTO comunity_stripe_test_checkout_bindings(checkout_id,tenant_id,plan_id,request_id)
   VALUES(${pending},${id},${tag(plan)},${requestId}::uuid)`.execute(tx);
  return {binding:{checkout_id:pending,request_id:requestId,plan_id:tag(plan),fresh:true}};
 });
 if(!("binding" in first))return first;
 if(!stripe)return fail(503,"TEST_NOT_READY");
 const b=first.binding,pending=b.checkout_id==="pending:"+b.request_id;
 if(pending&&!b.fresh)return fail(409,"CHECKOUT_REVIEW_REQUIRED");
 if(pending&&action!=="checkout")return ok("pending");
 if(!pending&&!checkout.test(b.checkout_id))return fail(409,"CHECKOUT_CONFLICT");
 const path="checkout/sessions/"+encodeURIComponent(b.checkout_id);
 const session=pending?await stripe("checkout/sessions",checkoutFields(plan,id),"cp16-"+b.request_id):
  await stripe(path+"?expand%5B%5D=subscription.latest_invoice");
 if(!matches(session,id,plan)||(!pending&&session.id!==b.checkout_id))return fail(502,"INVALID_CHECKOUT");
 if(action==="cancel"&&session.status==="open"){
  const expired=await stripe(path+"/expire",new URLSearchParams(),"cancel-"+b.request_id);
  if(expired.id!==session.id||expired.livemode!==false||expired.status!=="expired")return fail(409,"CHECKOUT_CONFLICT");
  session.status="expired";
 }
 return db.transaction().execute(async tx=>{
  if(!await lock(tx))return fail(403,"OWNER_CONFIRMATION_REQUIRED");
  const saved=await sql`UPDATE comunity_stripe_test_checkout_bindings SET checkout_id=${session.id}
   WHERE tenant_id=${id} AND request_id=${b.request_id}::uuid AND plan_id=${tag(plan)}
   AND checkout_id IN (${session.id},${b.checkout_id}) RETURNING tenant_id`.execute(tx);
  if(!saved.rows.length)return fail(409,"CHECKOUT_CONFLICT");
  if(session.status==="expired"){
   await sql`DELETE FROM comunity_stripe_test_checkout_bindings WHERE tenant_id=${id} AND checkout_id=${session.id}
    AND subscription_id IS NULL`.execute(tx);
   return ok("ready");
  }
  if(session.status==="open"){
   if(action!=="checkout")return ok("open");
   const url=new URL(session.url);
   if(url.origin!=="https://checkout.stripe.com"||url.username||url.password)return fail(502,"INVALID_CHECKOUT");
   return ok("open",{checkoutUrl:url.href});
  }
  const end=verifiedPeriod(session,id,plan);
  if(end===null)return fail(409,"PAYMENT_UNCONFIRMED");
  const sub=session.subscription.id;
  const linked=await sql`UPDATE comunity_stripe_test_checkout_bindings SET subscription_id=${sub},customer_id=${session.customer}
   WHERE tenant_id=${id} AND checkout_id=${session.id} AND (subscription_id IS NULL OR subscription_id=${sub})
   AND (customer_id IS NULL OR customer_id=${session.customer}) RETURNING tenant_id`.execute(tx);
  if(!linked.rows.length)return fail(409,"CHECKOUT_CONFLICT");
  await applyQuota(tx,id,capacity,end);
  return ok("active",{source:"stripe",total:plan.mxn*100,expires:new Date(end*1000).toISOString()});
 });
}

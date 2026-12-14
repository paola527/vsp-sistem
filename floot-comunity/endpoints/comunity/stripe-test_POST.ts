import { z } from "zod";
import { createHash } from "node:crypto";
import { db } from "../../helpers/db";
import { sql } from "kysely";
import { getServerUserSession } from "../../helpers/getServerUserSession";

const tenant = z.string().regex(/^[1-9]\d{0,18}$/);
const schema = z.discriminatedUnion("action", [
  z.object({action:z.literal("start"),tenantId:tenant,plan:z.enum(["199","399"]),requestId:z.string().uuid()}),
  z.object({action:z.literal("check"),tenantId:tenant,sessionId:z.string().regex(/^cs_test_[a-zA-Z0-9_]{1,220}$/)}),
]);
const reply = (body:unknown,status=200) => Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
const origin = "https://vsp-sistem-bridge-stage.onrender.com";
const settings = () => {
 const environment:Record<string,string|undefined>=process.env;
 const key=environment.STRIPE_SECRET_KEY?.trim()||"";
 const prices={"199":environment.STRIPE_TEST_PRICE_VSP_199||"","399":environment.STRIPE_TEST_PRICE_VSP_399||""};
 const configured=/^sk_test_[A-Za-z0-9]+$/.test(key)&&Object.values(prices).every(p=>/^price_[A-Za-z0-9]+$/.test(p))&&prices["199"]!==prices["399"];
 // Settlement is not implemented yet. Keep all checkout entrypoints closed.
 return {key,prices,configured,enabled:false};
};
export async function stripe(key:string,path:string,body?:URLSearchParams,idempotency?:string){
 const r=await fetch("https://api.stripe.com/v1/"+path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+key,...(body?{"Content-Type":"application/x-www-form-urlencoded"}:{}),...(idempotency?{"Idempotency-Key":idempotency}:{})},body,redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("STRIPE_HTTP_"+r.status);
 return await r.json();
}
type Binding={checkout_id:string;plan_id:string;request_id:string;fresh:boolean};
export async function handle(request:Request){
 let userId:string;
 try {userId=String((await getServerUserSession(request)).user.id);}catch{return reply({ok:false,error:"Inicia sesión"},401);}
 const parsed=schema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return reply({ok:false,error:"Solicitud de prueba inválida"},400);
 const input=parsed.data;
 const member=await db.selectFrom("comunityTenantUsers").select("role").where("tenantId","=",input.tenantId).where("userId","=",userId).executeTakeFirst();
 if(member?.role!=="owner"&&member?.role!=="admin")return reply({ok:false,error:"Se requiere administrar el negocio"},403);
 const cfg=settings();
 if(!cfg.enabled)return reply({ok:false,error:"Stripe TEST pendiente de activación",code:"TEST_NOT_READY"},503);
 try{
  if(input.action==="check"){
   const binding=(await sql<Binding>`SELECT checkout_id,plan_id,request_id::text,false AS fresh FROM comunity_stripe_test_checkout_bindings WHERE tenant_id=${input.tenantId}::bigint AND checkout_id=${input.sessionId}`.execute(db)).rows[0];
   if(!binding)return reply({ok:false,error:"Sesión no disponible"},404);
   const session=await stripe(cfg.key,"checkout/sessions/"+encodeURIComponent(binding.checkout_id));
   if(session.livemode!==false||session.mode!=="subscription"||session.id!==binding.checkout_id||session.client_reference_id!==input.tenantId||session.metadata?.vsp_plan_id!==binding.plan_id)return reply({ok:false,error:"Sesión no disponible"},404);
   return reply({ok:true,status:session.status,paymentStatus:session.payment_status});
  }
  const planId="vsp-"+input.plan,requestId=input.requestId.toLowerCase();
  const priceId=cfg.prices[input.plan],amount=Number(input.plan)*100;
  // Validate configured TEST price before any checkout creation.
  const price=await stripe(cfg.key,"prices/"+encodeURIComponent(priceId));
  if(price.id!==priceId||price.livemode!==false||price.active!==true||price.currency!=="mxn"||price.unit_amount!==amount||price.recurring?.interval!=="month"||price.recurring?.interval_count!==1)return reply({ok:false,code:"TEST_PRICE_MISMATCH"},409);
  // A durable reservation precedes the external side effect. A different request cannot
  // create a second subscription for this tenant until explicit reconciliation.
  const reservation=await db.transaction().execute(async trx=>{
   await trx.selectFrom("comunityTenants").select("id").where("id","=",input.tenantId).forUpdate().executeTakeFirstOrThrow();
   const rows=(await sql<Binding>`SELECT checkout_id,plan_id,request_id::text,created_at>NOW()-INTERVAL '20 hours' AS fresh FROM comunity_stripe_test_checkout_bindings WHERE tenant_id=${input.tenantId}::bigint FOR UPDATE`.execute(trx)).rows;
   if(rows.length){
    const row=rows.find(x=>x.request_id===requestId);
    return row&&row.plan_id===planId?row:null;
   }
   const pending="pending:"+requestId;
   await sql`INSERT INTO comunity_stripe_test_checkout_bindings(checkout_id,tenant_id,plan_id,request_id) VALUES(${pending},${input.tenantId}::bigint,${planId},${requestId}::uuid)`.execute(trx);
   return {checkout_id:pending,plan_id:planId,request_id:requestId,fresh:true};
  });
  if(!reservation)return reply({ok:false,code:"CHECKOUT_ALREADY_RESERVED",error:"Existe una contratación pendiente o activa."},409);
  const pending=reservation.checkout_id.startsWith("pending:");
  if(pending&&!reservation.fresh)return reply({ok:false,code:"CHECKOUT_RECONCILIATION_REQUIRED"},409);
  const fields=new URLSearchParams({mode:"subscription","line_items[0][price]":priceId,"line_items[0][quantity]":"1",client_reference_id:input.tenantId,"metadata[vsp_tenant_id]":input.tenantId,"metadata[vsp_plan_id]":planId,"subscription_data[metadata][vsp_tenant_id]":input.tenantId,"subscription_data[metadata][vsp_plan_id]":planId,success_url:origin+"/?stripe_test=return#tienda",cancel_url:origin+"/?stripe_test=cancel#tienda"});
  const idem=createHash("sha256").update("vsp-c03:"+input.tenantId+":"+planId+":"+requestId).digest("hex");
  const session=pending?await stripe(cfg.key,"checkout/sessions",fields,idem):await stripe(cfg.key,"checkout/sessions/"+encodeURIComponent(reservation.checkout_id));
  if(session.livemode!==false||session.mode!=="subscription"||!/^cs_test_[A-Za-z0-9_]+$/.test(session.id||"")||session.client_reference_id!==input.tenantId||session.metadata?.vsp_tenant_id!==input.tenantId||session.metadata?.vsp_plan_id!==planId)return reply({ok:false,code:"INVALID_CHECKOUT"},502);
  const saved=await db.transaction().execute(async trx=>{
   const row=(await sql<Binding>`SELECT checkout_id,plan_id,request_id::text,false AS fresh FROM comunity_stripe_test_checkout_bindings WHERE tenant_id=${input.tenantId}::bigint AND request_id=${requestId}::uuid FOR UPDATE`.execute(trx)).rows[0];
   if(!row||row.plan_id!==planId||![session.id,"pending:"+requestId].includes(row.checkout_id))return false;
   await sql`UPDATE comunity_stripe_test_checkout_bindings SET checkout_id=${session.id} WHERE tenant_id=${input.tenantId}::bigint AND request_id=${requestId}::uuid`.execute(trx);
   return true;
  });
  if(!saved)return reply({ok:false,code:"CHECKOUT_BINDING_CONFLICT"},409);
  if(session.status!=="open"||!session.url||new URL(session.url).origin!=="https://checkout.stripe.com")return reply({ok:false,code:"CHECKOUT_NOT_OPEN"},409);
  return reply({ok:true,mode:"test",id:session.id,url:session.url,checkoutUrl:session.url,grantsCredits:false});
 }catch{return reply({ok:false,code:"STRIPE_TEST_UPSTREAM_UNAVAILABLE",error:"No se pudo completar la solicitud de prueba"},502);}
}

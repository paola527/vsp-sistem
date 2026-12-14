// floot:external
export const flootPreviewPublic = true;
import { timingSafeEqual, randomBytes, createHash } from "node:crypto";
import superjson from "superjson";
import { handle as login } from "../auth/login_with_password_POST";
import { handle as register } from "../auth/register_with_password_POST";
import { handle as requestPasswordReset } from "../auth/request_password_reset_POST";
import { handle as resetPassword } from "../auth/reset_password_POST";
import { handle as logout } from "../auth/logout_POST";
import { handle as overview } from "./overview_GET";
import { handle as action } from "./action_POST";
import { handle as agentConfig } from "./agent-config_GET";
import { handle as admin } from "./admin_GET";
import { getServerUserSession } from "../../helpers/getServerUserSession";
import { db } from "../../helpers/db";
import { sql } from "kysely";
import { setServerSession, SessionExpirationSeconds } from "../../helpers/getSetServerSession";
import { resolveMetaIdentity } from "../../helpers/comunityMetaIdentity";
import { managePages } from "../../helpers/comunityManagePages";
import { isPagePlan } from "../../helpers/comunityPageCapacity";
import { syncManagedInstagram, publicationSource } from "../../helpers/comunityPagePublishing";
import {cp16} from "../../helpers/comunityCp16";

const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function decoded(r:Response, plain=false){
  if(!r.ok)return reply({ok:false},r.status);
  const body=await r.text();
  return reply(plain?JSON.parse(body):superjson.parse(body));
}
export async function handle(request:Request):Promise<Response>{
 const secret=process.env.VSP_SOCIAL_BRIDGE_SECRET||"";
 const supplied=request.headers.get("x-vsp-stage-secret")||"";
 const a=Buffer.from(secret),b=Buffer.from(supplied);
 if(a.length<32)return reply({ok:false},503);
 if(a.length!==b.length||!timingSafeEqual(a,b))return reply({ok:false},401);
 try{
  const body=await request.json();
  if(body.operation==="health")return reply({ok:true,service:"vsp-system-auth"});
  // Worker actor is captured from a signed membership at scheduling, never a browser credential.
  if(body.operation==="cp16_worker_source"){
   const result=await cp16(db.withoutPlugins(),String(body.actorId),{...body,operation:"cp16_source"});
   return reply(result,result.status);
  }
  // Facebook-first: only the authenticated Render bridge supplies a Graph-verified identity.
  // Existing accounts require an explicit binding; email alone never grants access.
  if(body.operation==="meta_login"){
   const appId=String(body.appId||""),subject=String(body.subject||"");
   const name=typeof body.name==="string"?body.name.trim():"";
   const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
   if(!/^\d{1,32}$/.test(appId)||!/^\d{1,32}$/.test(subject)||!name||name.length>150||email.length>254)
    return reply({ok:false,code:"INVALID_META_IDENTITY"},400);
   const result=await db.transaction().execute(async trx=>{
    await sql`CREATE TABLE IF NOT EXISTS comunity_meta_login_bindings (app_id TEXT NOT NULL, subject TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(app_id,subject), UNIQUE(app_id,user_id))`.execute(trx);
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${appId+":"+subject},0))`.execute(trx);
    const rows=await sql<{user_id:number;role:"user"|"admin"}>`SELECT b.user_id,u.role FROM comunity_meta_login_bindings b JOIN users u ON u.id=b.user_id WHERE b.app_id=${appId} AND b.subject=${subject}`.execute(trx);
    const bindings=rows.rows.map(b=>({appId,subject,userId:b.user_id,role:b.role}));
    const collision=email?await trx.selectFrom("users").select("id").where(sql`lower(email)`,"=",email).executeTakeFirst():null;
    const decision=resolveMetaIdentity({appId,subject},bindings,!!collision);
    if(decision.kind==="denied")return {status:403,code:"META_IDENTITY_DENIED"};
    let userId:number;
    if(decision.kind==="link_required")return {status:409,code:"META_ACCOUNT_LINK_REQUIRED"};
    if(decision.kind==="new"){
     if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||/@example\.test$/i.test(email))return {status:409,code:"META_EMAIL_REQUIRED"};
     await sql`SELECT pg_advisory_xact_lock(hashtextextended(${email},0))`.execute(trx);
     if(await trx.selectFrom("users").select("id").where(sql`lower(email)`,"=",email).executeTakeFirst())return {status:409,code:"META_ACCOUNT_LINK_REQUIRED"};
     const u=await trx.insertInto("users").values({email,displayName:name,avatarUrl:null,role:"user"}).returning("id").executeTakeFirstOrThrow();
     userId=u.id;
     await sql`INSERT INTO comunity_meta_login_bindings(app_id,subject,user_id) VALUES(${appId},${subject},${userId})`.execute(trx);
     const tenant=await trx.insertInto("comunityTenants").values({name,maxBrands:1,credits:0}).returning("id").executeTakeFirstOrThrow();
     await trx.insertInto("comunityTenantUsers").values({tenantId:tenant.id,userId:String(userId),role:"owner"}).execute();
     await trx.insertInto("comunityBrands").values({tenantId:tenant.id,name}).execute();
    }else userId=decision.userId;
    const sessionId=randomBytes(32).toString("hex"),now=new Date();
    await trx.insertInto("sessions").values({id:sessionId,userId,createdAt:now,lastAccessed:now,expiresAt:new Date(now.getTime()+SessionExpirationSeconds*1000)}).execute();
    return {status:200,sessionId,now};
   });
   if(result.status!==200||!result.sessionId||!result.now)return reply({ok:false,code:result.code},result.status);
   const response=reply({ok:true});
   await setServerSession(response,{id:result.sessionId,createdAt:result.now.getTime(),lastAccessed:result.now.getTime()});
   return reply({ok:true,session:response.headers.get("set-cookie")?.split(";")[0]});
  }
  // Machine-to-machine lookup; only the authenticated bridge can resolve selected pages.
  if(body.operation==="webhook_agent_resolve"){
   const pageId=String(body.pageId||"");
   const channel=body.channel;
   const platform=body.platform==="instagram"?"instagram":"facebook";
   if(!/^\d{1,32}$/.test(pageId)||!["comment","messenger"].includes(channel))return reply({ok:false},400);
   if(platform==="instagram"){
    const result=await sql<Record<string,unknown>>`SELECT p.tenant_id::text,p.fb_page_id,a.profile
      FROM comunity_channel_agents a JOIN comunity_instagram_accounts i ON i.tenant_id=a.tenant_id AND i.brand_id=a.brand_id AND i.ig_user_id=a.account_id
      JOIN comunity_pages p ON p.tenant_id=i.tenant_id AND p.brand_id=i.brand_id AND p.fb_page_id=i.fb_page_id
      WHERE a.business_key='facebook:'||p.fb_page_id AND a.platform='instagram' AND a.account_id=${pageId} AND a.enabled=true LIMIT 2`.execute(db.withoutPlugins());
    if(result.rows.length!==1)return reply({ok:false,code:"AGENT_INACTIVE_OR_AMBIGUOUS"},404);
    const a=result.rows[0];
    return reply({ok:true,agent:{...(a.profile as Record<string,unknown>),tenant_id:a.tenant_id,fb_page_id:a.fb_page_id}});
   }
   const result=await sql<{tenant_id:string;fb_page_id:string;business_profile:string;catalog_and_prices:string;faq_and_rules:string;whatsapp_handoff:string;tone:string;daily_reply_limit:number}>`
    SELECT p.tenant_id::text,p.fb_page_id,a.business_profile,a.catalog_and_prices,a.faq_and_rules,a.whatsapp_handoff,a.tone,a.daily_reply_limit
    FROM comunity_pages p JOIN comunity_page_agents a ON a.tenant_id=p.tenant_id AND a.fb_page_id=p.fb_page_id
    WHERE ((${platform}='facebook' AND p.fb_page_id=${pageId}) OR
      (${platform}='instagram' AND EXISTS (SELECT 1 FROM comunity_instagram_accounts i WHERE i.tenant_id=p.tenant_id AND i.fb_page_id=p.fb_page_id AND i.ig_user_id=${pageId})))
    AND a.is_active=TRUE AND a.daily_reply_limit>0
    AND ((${channel}='comment' AND a.reply_comments=TRUE) OR (${channel}='messenger' AND a.reply_messenger=TRUE))
    LIMIT 2`.execute(db);
   if(result.rows.length!==1)return reply({ok:false,code:"AGENT_INACTIVE_OR_AMBIGUOUS"},404);
   return reply({ok:true,agent:result.rows[0]});
  }
  if(body.operation==="password_reset_request"){
   if(typeof body.email!=="string"||body.email.length>254||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()))
      return reply({ok:false,code:"INVALID_EMAIL"},400);
   const r=await requestPasswordReset(new Request(request.url,{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:superjson.stringify({email:body.email.trim().toLowerCase()})}));
   if(!r.ok)return reply({ok:false,code:"RESET_REQUEST_FAILED"},r.status===400?400:502);
   // Do not disclose whether an account exists or email delivery occurred.
   return reply({ok:true,message:"Si la cuenta existe y el correo está habilitado, recibirás un código."});
  }
  if(body.operation==="password_reset_confirm"){
   if(typeof body.email!=="string"||body.email.length>254||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())||
      typeof body.code!=="string"||!/^[0-9]{8}$/.test(body.code.trim())||
      typeof body.newPassword!=="string"||body.newPassword.length<12||body.newPassword.length>256)
      return reply({ok:false,code:"INVALID_RESET_INPUT"},400);
   const r=await resetPassword(new Request(request.url,{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:superjson.stringify({email:body.email.trim().toLowerCase(),code:body.code.trim(),newPassword:body.newPassword})}));
   if(!r.ok)return reply({ok:false,code:"CODE_INVALID_OR_EXPIRED"},400);
   return reply({ok:true,passwordReset:true});
  }
  if(body.operation==="onboard"){
   if(typeof body.session!=="string"||!/^floot_built_app_session=[A-Za-z0-9_.-]+$/.test(body.session)||
      typeof body.name!=="string"||body.name.trim().length<2||body.name.length>140)
     return reply({ok:false,code:"INVALID_ONBOARDING"},400);
   const req=new Request(request.url,{headers:{cookie:body.session}});
   const session=await getServerUserSession(req);
   const existing=await db.selectFrom("comunityTenantUsers").select("tenantId")
     .where("userId","=",String(session.user.id)).executeTakeFirst();
   if(existing)return reply({ok:true,tenantId:String(existing.tenantId),existing:true});
   const r=await action(new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json",cookie:body.session},
     body:superjson.stringify({action:"create_tenant",name:body.name.trim()})}));
   if(!r.ok)return reply({ok:false,code:"TENANT_ONBOARDING_FAILED"},r.status===409?409:503);
   const data=superjson.parse<{id:string}>(await r.text());
   return reply({ok:true,tenantId:data.id,existing:false});
  }
  if(body.operation==="register"){
   if(typeof body.email!=="string"||typeof body.password!=="string"||typeof body.name!=="string"||
     body.email.length>254||body.password.length<12||body.password.length>256||body.name.trim().length<2||body.name.length>140||
     /@example\.test$/i.test(body.email))return reply({ok:false,code:"INVALID_REGISTRATION"},400);
   const r=await register(new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json"},
      body:superjson.stringify({email:body.email,password:body.password,displayName:body.name.trim()})}));
   if(!r.ok)return reply({ok:false,code:r.status===409?"EMAIL_ALREADY_REGISTERED":"REGISTRATION_FAILED"},r.status===409?409:400);
   const cookie=r.headers.get("set-cookie")?.split(";")[0];
   if(!cookie||!/^floot_built_app_session=[A-Za-z0-9_.-]+$/.test(cookie))return reply({ok:false,code:"REGISTRATION_SESSION_UNAVAILABLE"},502);
   const t=await action(new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json",cookie},
      body:superjson.stringify({action:"create_tenant",name:body.name.trim()})}));
   if(!t.ok)return reply({ok:false,code:"TENANT_ONBOARDING_INCOMPLETE"},503);
   const created=superjson.parse<{id:string}>(await t.text());
   return reply({ok:true,session:cookie,tenantId:created.id});
  }
  if(body.operation==="login"){
   const r=await login(new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json"},body:superjson.stringify({email:body.email,password:body.password})}));
   if(!r.ok)return reply({ok:false},r.status);
   const cookie=r.headers.get("set-cookie")?.split(";")[0];
   if(!cookie)return reply({ok:false},502);
   return reply({ok:true,session:cookie});
  }
if(body.operation==="register_identity"){
if(typeof body.email!=="string"||typeof body.password!=="string"||
typeof body.displayName!=="string"||body.email.length>254||
body.password.length<12||body.password.length>256||body.displayName.trim().length<2||
body.displayName.trim().length>140||/@example\.test$/i.test(body.email))
return reply({ok:false,code:"INVALID_ACTIVATION"},400);
// This flow creates a normal Floot identity ONLY; no new business/brand.
const r=await register(new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json"},
body:superjson.stringify({email:body.email.trim().toLowerCase(),password:body.password,displayName:body.displayName.trim()})}));
if(!r.ok)return reply({ok:false,code:r.status===409?"EMAIL_ALREADY_REGISTERED":"ACTIVATION_FAILED"},r.status===409?409:400);
const cookie=r.headers.get("set-cookie")?.split(";")[0];
if(!cookie||!/^floot_built_app_session=[A-Za-z0-9_.-]+$/.test(cookie))
return reply({ok:false,code:"ACTIVATION_SESSION_UNAVAILABLE"},502);
return reply({ok:true,session:cookie,hasBusiness:false});
}
  if(typeof body.session!=="string"||!/^floot_built_app_session=[A-Za-z0-9_.-]+$/.test(body.session))return reply({ok:false},401);
  const req=new Request(request.url,{headers:{cookie:body.session}});
  if(body.operation==="cp16_subscription"){
   const {user}=await getServerUserSession(req);
   const {subscribe}=await import("../../helpers/comunitySubscription");
   const {stripe}=await import("./stripe-test_POST");
   const key=process.env.STRIPE_SECRET_KEY?.trim()||"";
   try{
    const result=await subscribe(db.withoutPlugins(),String(user.id),body,
     /^sk_test_[A-Za-z0-9]+$/.test(key)?(path,fields,token)=>stripe(key,path,fields,token):null);
    return reply(result,result.status);
   }catch{return reply({ok:false,code:"SUBSCRIPTION_UNAVAILABLE"},503);}
  }
  if(["cp16_agent","cp16_gallery","cp16_source","cp16_save"].includes(body.operation)){
   const {user}=await getServerUserSession(req);
   const result=await cp16(db.withoutPlugins(),String(user.id),body);
   return reply(result,result.status);
  }
  if(body.operation==="logout"){
   const r=await logout(req);
   return reply({ok:r.ok},r.status);
  }
  if(body.operation==="overview"){
   const r=await overview(req);
   if(!r.ok)return reply({ok:false},r.status);
   const {user}=await getServerUserSession(req);
   return reply({...(superjson.parse<Record<string,unknown>>(await r.text())),viewer:user.displayName,viewerId:String(user.id),roleAuthority:"floot",role:user.role==="admin"?"super_admin":"tenant"});
  }
  if(body.operation==="action"){
   const allowed=["create_brand","create_draft","clone_creation","create_paused_campaign","save_agent","simulate_agent"];
   if(!body.payload||!allowed.includes(body.payload.action))return reply({ok:false},403);
   const r=await action(new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json",cookie:body.session},body:superjson.stringify(body.payload)}));
   return decoded(r);
  }
  // C03: reuse the authenticated checkout endpoint; no alternate payment authority.
  if(body.operation==="stripe_test_checkout"){
   const {handle}=await import("./stripe-test_POST");
   const plan=body.planId==="vsp-199"?"199":body.planId==="vsp-399"?"399":null;
   if(!plan)return reply({ok:false,code:"INVALID_PLAN"},400);
   return await handle(new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json",cookie:body.session},body:JSON.stringify({action:"start",tenantId:body.tenantId,plan,requestId:body.requestId})}));
  }
  // C03: validate the existing Stripe TEST key against Stripe, without exposing it.
  if(body.operation==="stripe_test_readiness"){
   const {user}=await getServerUserSession(req);
   const tenantId=String(body.tenantId||"");
   if(!/^[1-9]\d{0,18}$/.test(tenantId))return reply({ok:false,code:"INVALID_TENANT"},400);
   const member=await db.selectFrom("comunityTenantUsers").select("role").where("tenantId","=",tenantId).where("userId","=",String(user.id)).executeTakeFirst();
   if(!member||!["owner","admin"].includes(member.role))return reply({ok:false,code:"TENANT_FORBIDDEN"},403);
   const key=process.env.STRIPE_SECRET_KEY?.trim()||"";
   if(!/^sk_test_[A-Za-z0-9]+$/.test(key))return reply({ok:true,mode:"test",keyVerified:false,enabled:false,code:"TEST_KEY_MISSING"});
   try{
    const response=await fetch("https://api.stripe.com/v1/balance",{headers:{Authorization:"Bearer "+key},redirect:"error",signal:AbortSignal.timeout(15000)});
    const data=await response.json();
    return reply({ok:true,mode:"test",keyVerified:response.ok&&data.livemode===false,enabled:false,code:"CATALOG_AND_SETTLEMENT_PENDING"});
   }catch{return reply({ok:false,code:"STRIPE_TEST_UPSTREAM_UNAVAILABLE"},502);}
  }
  // Authoritative settlement: one successful image, one debit, one gallery draft.
  // C02: one tenant-owned durable job; no debit until validated provider result.
  if(["video_prepare","video_bind","video_state","video_settle"].includes(body.operation)){
   const {user}=await getServerUserSession(req);
   const tenantId=String(body.tenantId||""),requestId=String(body.requestId||"");
   if(!/^[1-9]\d{0,18}$/.test(tenantId)||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)))return reply({ok:false,code:"INVALID_VIDEO_JOB"},400);
   const result=await db.transaction().execute(async trx=>{
    const member=await trx.selectFrom("comunityTenantUsers").select("role").where("tenantId","=",tenantId).where("userId","=",String(user.id)).executeTakeFirst();
    if(!member||!["owner","admin"].includes(member.role))return {status:403,code:"TENANT_FORBIDDEN"};
    const tenant=await trx.selectFrom("comunityTenants").select("credits").where("id","=",tenantId).forUpdate().executeTakeFirst();
    if(!tenant)return {status:404,code:"TENANT_NOT_FOUND"};
    const prior=await sql<{source_creation_id:string;prompt:string;aspect_ratio:string;cost:number;state:string;provider_id:string|null;creation_id:string|null}>`SELECT source_creation_id,prompt,aspect_ratio,cost,state,provider_id,creation_id FROM comunity_video_jobs WHERE tenant_id=${tenantId} AND request_id=${requestId}::uuid FOR UPDATE`.execute(trx);
    const j=prior.rows[0];
    if(body.operation==="video_prepare"){
     const source=String(body.creationId||""),prompt=body.prompt,ratio=body.aspectRatio,cost=body.cost;
     if(!/^[1-9]\d{0,18}$/.test(source)||typeof prompt!=="string"||!prompt.trim()||prompt.length>300||!["9:16","16:9"].includes(ratio)||!Number.isSafeInteger(cost)||cost<1)return {status:400,code:"INVALID_VIDEO_INPUT"};
     if(j)return j.source_creation_id===source&&j.prompt===prompt&&j.aspect_ratio===ratio&&j.cost===cost?{status:200,state:j.state,providerId:j.provider_id,id:j.creation_id,start:false}:{status:409,code:"REQUEST_CONFLICT"};
     if(tenant.credits<cost)return {status:409,code:"INSUFFICIENT_CREDITS"};
     const image=await sql<{image_url:string}>`SELECT c.image_url FROM comunity_creations c JOIN comunity_flyer_receipts r ON r.tenant_id=c.tenant_id::text AND r.creation_id=c.id::text WHERE c.tenant_id=${tenantId}::bigint AND c.id=${source}::bigint AND r.approved_at IS NOT NULL AND c.image_url IS NOT NULL AND c.video_url IS NULL`.execute(trx);
     if(!image.rows[0])return {status:404,code:"APPROVED_IMAGE_REQUIRED"};
     await sql`INSERT INTO comunity_video_jobs(tenant_id,request_id,source_creation_id,prompt,aspect_ratio,cost,state) VALUES(${tenantId},${requestId}::uuid,${source},${prompt},${ratio},${cost},'starting')`.execute(trx);
     return {status:200,state:"starting",start:true,imageUrl:image.rows[0].image_url};
    }
    if(!j)return {status:404,code:"VIDEO_JOB_NOT_FOUND"};
    if(body.operation==="video_bind"){
     const providerId=body.providerId,state=body.state;
     if(j.state!=="starting")return {status:409,code:"VIDEO_JOB_ALREADY_BOUND"};
     if(state==="processing"&&(typeof providerId!=="string"||!(/^[A-Za-z0-9_-]{1,200}$/.test(providerId))))return {status:400,code:"INVALID_PROVIDER_ID"};
     if(!["processing","uncertain","failed"].includes(state))return {status:400,code:"INVALID_STATE"};
     await sql`UPDATE comunity_video_jobs SET state=${state},provider_id=${state==="processing"?providerId:null} WHERE tenant_id=${tenantId} AND request_id=${requestId}::uuid`.execute(trx);
     return {status:200,state};
    }
    if(j.state==="ready"&&j.creation_id){
     const item=await trx.selectFrom("comunityCreations").select("videoUrl").where("tenantId","=",tenantId).where("id","=",j.creation_id).executeTakeFirst();
     return {status:200,state:"ready",id:j.creation_id,videoUrl:item?.videoUrl,credits:tenant.credits};
    }
    if(body.operation==="video_state")return {status:200,state:j.state,providerId:j.provider_id,aspectRatio:j.aspect_ratio};
    if(j.state!=="processing"||j.provider_id!==body.providerId)return {status:409,code:"VIDEO_JOB_NOT_PROCESSING"};
    if(body.failed===true){
     await sql`UPDATE comunity_video_jobs SET state='failed' WHERE tenant_id=${tenantId} AND request_id=${requestId}::uuid`.execute(trx);
     return {status:200,state:"failed"};
    }
    const video=body.videoUrl;
    if(typeof video!=="string"||video.length>8000100||!/^data:video\/mp4;base64,[A-Za-z0-9+/]+={0,2}$/.test(video))return {status:400,code:"INVALID_VIDEO"};
    if(tenant.credits<j.cost)return {status:409,code:"INSUFFICIENT_CREDITS"};
    const source=await trx.selectFrom("comunityCreations").select(["brandId","imageUrl"]).where("tenantId","=",tenantId).where("id","=",j.source_creation_id).executeTakeFirst();
    if(!source||!source.brandId)return {status:404,code:"SOURCE_NOT_FOUND"};
    const item=await trx.insertInto("comunityCreations").values({tenantId,brandId:source.brandId,idea:j.prompt,fbCaption:j.prompt,fbStatus:"draft",aiGenerated:true,aspectRatio:j.aspect_ratio,imageUrl:source.imageUrl,videoUrl:video,fbPageId:null,clonedFrom:null}).returning("id").executeTakeFirstOrThrow();
    await sql`UPDATE comunity_creations dst SET cp16_business=src.cp16_business,fb_page_id=src.fb_page_id FROM comunity_creations src
      WHERE dst.tenant_id=${tenantId} AND dst.id=${item.id} AND src.tenant_id=dst.tenant_id AND src.id=${j.source_creation_id} AND src.cp16_business IS NOT NULL`.execute(trx);
    await trx.updateTable("comunityTenants").set({credits:tenant.credits-j.cost}).where("id","=",tenantId).execute();
    await sql`INSERT INTO comunity_flyer_receipts(tenant_id,request_id,payload_hash,creation_id) VALUES(${tenantId},${requestId},${createHash("sha256").update(video).digest("hex")},${String(item.id)})`.execute(trx);
    await sql`UPDATE comunity_video_jobs SET state='ready',creation_id=${String(item.id)} WHERE tenant_id=${tenantId} AND request_id=${requestId}::uuid`.execute(trx);
    return {status:200,state:"ready",id:String(item.id),videoUrl:video,credits:tenant.credits-j.cost};
   });
   return reply({ok:result.status===200,...result},result.status);
  }
  if(["flyer_lookup","flyer_approve","flyer_save","flyer_gallery"].includes(body.operation)){
   const {user}=await getServerUserSession(req);
   const tenantId=String(body.tenantId||"");
   if(!/^[1-9]\d{0,18}$/.test(tenantId))return reply({ok:false,code:"INVALID_TENANT"},400);
   const result=await db.transaction().execute(async trx=>{
    const member=await trx.selectFrom("comunityTenantUsers").select("role").where("tenantId","=",tenantId).where("userId","=",String(user.id)).executeTakeFirst();
    if(!member)return {status:403,code:"TENANT_FORBIDDEN"};
    if(body.operation==="flyer_gallery"){
     const rows=await sql`SELECT c.id::text,c.brand_id::text,c.idea,c.fb_caption,c.fb_status,c.fb_page_id,c.image_url,c.video_url,c.cloned_from::text,(r.approved_at IS NOT NULL) AS approved FROM comunity_creations c LEFT JOIN comunity_flyer_receipts r ON r.tenant_id=c.tenant_id::text AND r.creation_id=c.id::text WHERE c.tenant_id=${tenantId}::bigint AND (r.creation_id IS NULL OR r.saved_at IS NOT NULL) ORDER BY c.created_at DESC LIMIT 100`.execute(trx);
     return {status:200,creations:rows.rows};
    }
    if(!["owner","admin"].includes(member.role))return {status:403,code:"TENANT_FORBIDDEN"};
    const tenant=await trx.selectFrom("comunityTenants").select("credits").where("id","=",tenantId).forUpdate().executeTakeFirst();
    if(!tenant)return {status:404,code:"TENANT_NOT_FOUND"};
    if(body.operation==="flyer_lookup"){
     const requestId=String(body.requestId||"");
     const row=await sql<{id:string;brand_id:string;idea:string;aspect_ratio:string;image_url:string;approved:boolean;saved:boolean}>`SELECT c.id::text,c.brand_id::text,c.idea,c.aspect_ratio,c.image_url,(r.approved_at IS NOT NULL) AS approved,(r.saved_at IS NOT NULL) AS saved FROM comunity_flyer_receipts r JOIN comunity_creations c ON c.id::text=r.creation_id AND c.tenant_id::text=r.tenant_id WHERE r.tenant_id=${tenantId} AND r.request_id=${requestId}`.execute(trx);
     if(!row.rows.length)return {status:200,found:false,credits:tenant.credits};
     const x=row.rows[0];
     if(x.brand_id!==String(body.brandId)||x.idea!==body.idea||x.aspect_ratio!==body.aspectRatio)return {status:409,code:"REQUEST_CONFLICT"};
     return {status:200,found:true,id:x.id,imageUrl:x.image_url,credits:tenant.credits,approved:x.approved,saved:x.saved};
    }
    const id=String(body.creationId||"");
    if(!/^[1-9]\d{0,18}$/.test(id))return {status:400,code:"INVALID_CREATION"};
    const row=body.operation==="flyer_approve"?
     await sql`UPDATE comunity_flyer_receipts SET approved_at=COALESCE(approved_at,NOW()) WHERE tenant_id=${tenantId} AND creation_id=${id} RETURNING creation_id`.execute(trx):
     await sql`UPDATE comunity_flyer_receipts SET saved_at=COALESCE(saved_at,NOW()) WHERE tenant_id=${tenantId} AND creation_id=${id} AND approved_at IS NOT NULL RETURNING creation_id`.execute(trx);
    if(!row.rows.length)return {status:409,code:"CREATION_NOT_FOUND_OR_NOT_APPROVED"};
    return {status:200,id,credits:tenant.credits,approved:true,saved:body.operation==="flyer_save"};
   });
   return reply({ok:result.status===200,...result},result.status);
  }
  if(body.operation==="flyer_commit"){
   const {user}=await getServerUserSession(req);
   const tenantId=String(body.tenantId||""),brandId=String(body.brandId||"");
   const requestId=String(body.requestId||""),idea=body.idea,ratio=body.aspectRatio;
   const image=body.imageUrl;
   if(!/^[1-9]\d{0,18}$/.test(tenantId)||!/^[1-9]\d{0,18}$/.test(brandId)||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)||
      typeof idea!=="string"||!idea.trim()||idea.length>2000||!["1:1","4:5","9:16","16:9"].includes(ratio)||
      typeof image!=="string"||image.length>12000100||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image))
     return reply({ok:false,code:"INVALID_FLYER"},400);
   const digest=createHash("sha256").update(JSON.stringify([brandId,idea,ratio,image])).digest("hex");
   const result=await db.transaction().execute(async trx=>{
    const member=await trx.selectFrom("comunityTenantUsers").select("role").where("tenantId","=",tenantId).where("userId","=",String(user.id)).executeTakeFirst();
    if(!member||!["owner","admin"].includes(member.role))return {status:403,code:"TENANT_FORBIDDEN"};
    const tenant=await trx.selectFrom("comunityTenants").select("credits").where("id","=",tenantId).forUpdate().executeTakeFirst();
    if(!tenant)return {status:404,code:"TENANT_NOT_FOUND"};
    await sql`CREATE TABLE IF NOT EXISTS comunity_flyer_receipts (tenant_id TEXT NOT NULL, request_id TEXT NOT NULL, payload_hash TEXT NOT NULL, creation_id TEXT NOT NULL, PRIMARY KEY(tenant_id,request_id))`.execute(trx);
    const prior=await sql<{payload_hash:string;creation_id:string}>`SELECT payload_hash,creation_id FROM comunity_flyer_receipts WHERE tenant_id=${tenantId} AND request_id=${requestId}`.execute(trx);
    if(prior.rows.length)return prior.rows[0].payload_hash===digest?{status:200,id:prior.rows[0].creation_id,credits:tenant.credits,replayed:true}:{status:409,code:"REQUEST_CONFLICT"};
    const brand=await trx.selectFrom("comunityBrands").select("id").where("tenantId","=",tenantId).where("id","=",brandId).executeTakeFirst();
    if(!brand)return {status:403,code:"BRAND_FORBIDDEN"};
    if(tenant.credits<1)return {status:409,code:"INSUFFICIENT_CREDITS"};
    const draft=await trx.insertInto("comunityCreations").values({tenantId,brandId,idea,fbCaption:idea,fbStatus:"draft",aiGenerated:true,aspectRatio:ratio,imageUrl:image,videoUrl:null,fbPageId:null,clonedFrom:null}).returning("id").executeTakeFirstOrThrow();
    if(typeof body.businessKey==="string")await sql`UPDATE comunity_creations SET cp16_business=${body.businessKey},
      fb_page_id=${body.businessKey.startsWith("facebook:")?body.businessKey.slice(9):null} WHERE tenant_id=${tenantId} AND id=${draft.id}`.execute(trx);
    await trx.updateTable("comunityTenants").set({credits:tenant.credits-1}).where("id","=",tenantId).execute();
    await sql`INSERT INTO comunity_flyer_receipts(tenant_id,request_id,payload_hash,creation_id) VALUES(${tenantId},${requestId},${digest},${String(draft.id)})`.execute(trx);
    return {status:200,id:String(draft.id),credits:tenant.credits-1,replayed:false};
   });
   return reply({ok:result.status===200,...result},result.status);
  }
  if(body.operation==="agent_config"){
   const target=new URL(request.url);
   target.searchParams.set("tenantId",String(body.tenantId||""));
   target.searchParams.set("pageId",String(body.pageId||""));
   return decoded(await agentConfig(new Request(target,{headers:{cookie:body.session}})),true);
  }
  if(["transfer_prepare","transfer_accept","transfer_verify","transfer_finalize"].includes(body.operation)){
   if(typeof body.session!=="string"||!/^floot_built_app_session=[A-Za-z0-9_.-]+$/.test(body.session))
     return reply({ok:false,code:"SESSION_REQUIRED"},401);
   const original=new Request(request.url,{headers:{cookie:body.session}});
   const {user}=await getServerUserSession(original);
   // Restrict all transfers to the single explicitly authorized Ommi mx tenant.
   const tenantId=String(body.tenantId||"");
   if(tenantId!=="3")return reply({ok:false,code:"TENANT_NOT_AUTHORIZED"},403);
   if(body.operation==="transfer_prepare"){
    if(user.role!=="admin")return reply({ok:false,code:"SUPER_ADMIN_REQUIRED"},403);
    const email=String(body.targetEmail||"").trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)
     return reply({ok:false,code:"TARGET_EMAIL_INVALID"},400);
    const dest=await db.selectFrom("users").select(["id","email","role"])
     .where(sql`lower(email)`,"=",email).executeTakeFirst();
    if(!dest)return reply({ok:false,code:"TARGET_ACCOUNT_NOT_REGISTERED"},409);
    if(dest.role!=="user"||dest.id===user.id)return reply({ok:false,code:"TARGET_ROLE_INVALID"},403);
    const current=await db.selectFrom("comunityTenantUsers").select("role")
     .where("tenantId","=",tenantId).where("userId","=",String(user.id)).executeTakeFirst();
    if(!current||current.role!=="owner")return reply({ok:false,code:"OWNER_AUTHORITY_REQUIRED"},403);
    const token=randomBytes(32).toString("hex");
    const hash=createHash("sha256").update(token).digest("hex");
    await sql`INSERT INTO comunity_tenant_transfer_invites
     (tenant_id,target_user_id,initiated_by_user_id,invite_token_hash,expires_at,accepted_at,access_verified_at,finalized_at)
     VALUES(3,${dest.id},${user.id},${hash},NOW()+INTERVAL '24 hours',NULL,NULL,NULL)
     ON CONFLICT(tenant_id) DO UPDATE SET target_user_id=EXCLUDED.target_user_id,
     initiated_by_user_id=EXCLUDED.initiated_by_user_id,
     invite_token_hash=EXCLUDED.invite_token_hash,expires_at=EXCLUDED.expires_at,
     accepted_at=NULL,access_verified_at=NULL,finalized_at=NULL`.execute(db);
    return reply({ok:true,tenantId,inviteCode:token,expiresInHours:24});
   }
   if(body.operation==="transfer_accept"){
    const code=String(body.inviteCode||"");
    if(!/^[a-f0-9]{64}$/.test(code))return reply({ok:false,code:"INVITE_INVALID"},400);
    const hash=createHash("sha256").update(code).digest("hex");
    const result=await db.transaction().execute(async trx=>{
     const q=await sql<{target_user_id:number;accepted_at:Date|null}>`SELECT target_user_id,accepted_at
      FROM comunity_tenant_transfer_invites WHERE tenant_id=3 AND invite_token_hash=${hash}
      AND expires_at>NOW() AND finalized_at IS NULL FOR UPDATE`.execute(trx);
     if(!q.rows.length||q.rows[0].target_user_id!==user.id)return false;
     await sql`INSERT INTO comunity_tenant_users(tenant_id,user_id,role) VALUES(3,${user.id},'owner')
       ON CONFLICT(tenant_id,user_id) DO NOTHING`.execute(trx);
     await sql`UPDATE comunity_tenant_transfer_invites SET accepted_at=COALESCE(accepted_at,NOW())
       WHERE tenant_id=3 AND invite_token_hash=${hash}`.execute(trx);
     return true;
    });
    return result?reply({ok:true,tenantId,accepted:true}):reply({ok:false,code:"INVITE_EXPIRED_OR_WRONG_USER"},403);
   }
   if(body.operation==="transfer_verify"){
    const own=await db.selectFrom("comunityTenantUsers").select("role").where("tenantId","=","3")
      .where("userId","=",String(user.id)).executeTakeFirst();
    if(!own||own.role!=="owner")return reply({ok:false,code:"TENANT_NOT_ACCESSIBLE"},403);
    const verified=await sql<{target_user_id:number}>`UPDATE comunity_tenant_transfer_invites
     SET access_verified_at=NOW() WHERE tenant_id=3 AND target_user_id=${user.id}
     AND accepted_at IS NOT NULL AND expires_at>NOW() AND finalized_at IS NULL
     RETURNING target_user_id`.execute(db);
    return verified.rows.length?reply({ok:true,tenantId,accessVerified:true}):
      reply({ok:false,code:"TRANSFER_NOT_ACCEPTED"},409);
   }
   if(body.operation==="transfer_finalize"){
    if(user.role!=="admin")return reply({ok:false,code:"SUPER_ADMIN_REQUIRED"},403);
    const done=await db.transaction().execute(async trx=>{
     const q=await sql<{target_user_id:number;initiated_by_user_id:number}>`
      SELECT target_user_id,initiated_by_user_id FROM comunity_tenant_transfer_invites
      WHERE tenant_id=3 AND accepted_at IS NOT NULL AND access_verified_at IS NOT NULL
      AND expires_at>NOW() AND finalized_at IS NULL FOR UPDATE`.execute(trx);
     if(!q.rows.length||q.rows[0].initiated_by_user_id!==user.id)return false;
     const t=q.rows[0];
     const own=await sql<{role:string}>`SELECT role FROM comunity_tenant_users
      WHERE tenant_id=3 AND user_id=${t.target_user_id} FOR UPDATE`.execute(trx);
     if(!own.rows.length||own.rows[0].role!=="owner")return false;
     await sql`DELETE FROM comunity_tenant_users
      WHERE tenant_id=3 AND user_id=${user.id} AND role='owner'`.execute(trx);
     await sql`UPDATE comunity_tenant_transfer_invites SET finalized_at=NOW() WHERE tenant_id=3`.execute(trx);
     return true;
    });
    return done?reply({ok:true,tenantId,finalized:true}):reply({ok:false,code:"ACCESS_NOT_VERIFIED"},409);
   }
  }
  if(body.operation==="publication_source"){
   const {user}=await getServerUserSession(req);
   const {tenantId,creationId,pageId}=body;
   if(![tenantId,creationId].every(x=>typeof x==="string"&&/^[1-9]\d{0,17}$/.test(x))||
      typeof pageId!=="string"||!/^\d{1,32}$/.test(pageId))return reply({ok:false},400);
   const source=await publicationSource(db.withoutPlugins(),String(user.id),tenantId,creationId,pageId);
   return source?reply({ok:true,source}):reply({ok:false,code:"PUBLICATION_NOT_AUTHORIZED"},403);
  }
  if(body.operation==="instagram_list"){
   const {user}=await getServerUserSession(req);
   const tenantId=String(body.tenantId||"");
   if(!/^[1-9]\d{0,18}$/.test(tenantId))return reply({ok:false,code:"INVALID_TENANT"},400);
   const member=await db.selectFrom("comunityTenantUsers").select("role")
     .where("userId","=",String(user.id)).where("tenantId","=",tenantId).executeTakeFirst();
   if(!member)return reply({ok:false},403);
   const result=await sql<{ig_user_id:string;ig_username:string;fb_page_id:string;brand_id:string}>`
     SELECT ig_user_id,ig_username,fb_page_id,brand_id::text
     FROM comunity_instagram_accounts WHERE tenant_id=${tenantId} ORDER BY ig_username`.execute(db.withoutPlugins());
   return reply({ok:true,instagram:result.rows});
  }
  if(body.operation==="meta_owner_store"){
   const {user}=await getServerUserSession(req);
   const tenantId=String(body.tenantId||""),brandId=String(body.brandId||"");
   const metaUserId=String(body.metaUserId||""),metaUserName=String(body.metaUserName||"").trim();
   if(!/^[1-9]\d{0,18}$/.test(tenantId)||!/^[1-9]\d{0,18}$/.test(brandId)||
     !/^\d{1,32}$/.test(metaUserId)||!metaUserName||metaUserName.length>150)
     return reply({ok:false,code:"INVALID_META_OWNER"},400);
   const membership=await db.selectFrom("comunityTenantUsers").select("role")
     .where("tenantId","=",tenantId).where("userId","=",String(user.id)).executeTakeFirst();
   if(!membership||!["owner","admin"].includes(membership.role))return reply({ok:false},403);
   const brand=await db.selectFrom("comunityBrands").select("id")
     .where("tenantId","=",tenantId).where("id","=",brandId).executeTakeFirst();
   if(!brand)return reply({ok:false,code:"BRAND_NOT_AUTHORIZED"},403);
   await sql`INSERT INTO comunity_meta_owner_profiles
    (tenant_id,brand_id,meta_user_id,meta_user_name)
    VALUES(${tenantId},${brandId},${metaUserId},${metaUserName})
    ON CONFLICT(tenant_id,brand_id) DO UPDATE SET
      meta_user_id=EXCLUDED.meta_user_id,meta_user_name=EXCLUDED.meta_user_name,
      verified_at=NOW()`.execute(db);
   return reply({ok:true});
  }
  if(body.operation==="meta_page_limit_set"){
   const {user}=await getServerUserSession(req);
   if(user.role!=="admin")return reply({ok:false,code:"SUPER_ADMIN_REQUIRED"},403);
   const tenantId=String(body.tenantId||"");
   const unlimited=body.maxPages==="unlimited";
   const maxPages=unlimited?null:body.maxPages;
   if(!/^[1-9]\d{0,18}$/.test(tenantId)||!isPagePlan(body.maxPages))return reply({ok:false,code:"INVALID_PAGE_LIMIT"},400);
   const target=await db.selectFrom("comunityTenants").select("id").where("id","=",tenantId).executeTakeFirst();
   if(!target)return reply({ok:false,code:"UNKNOWN_TENANT"},404);
   // Explicit super-admin authorization, independent from maxBrands/credits.
   await sql`INSERT INTO comunity_tenant_page_limits(tenant_id,max_pages,unlimited_pages)
      VALUES(${tenantId},${maxPages},${unlimited})
      ON CONFLICT(tenant_id) DO UPDATE SET max_pages=EXCLUDED.max_pages,unlimited_pages=EXCLUDED.unlimited_pages,updated_at=NOW()`.execute(db);
   return reply({ok:true,tenantId,maxPages,unlimited});
  }
  if(["meta_inventory","meta_select","meta_reserve","meta_release"].includes(body.operation)){
   const {user}=await getServerUserSession(req);
   const tenantId=String(body.tenantId||"");
   if(!/^[1-9]\d{0,18}$/.test(tenantId))return reply({ok:false,code:"INVALID_TENANT"},400);
   const member=await db.selectFrom("comunityTenantUsers").select("role")
     .where("tenantId","=",tenantId).where("userId","=",String(user.id)).executeTakeFirst();
   if(!member)return reply({ok:false,code:"TENANT_FORBIDDEN"},403);
   // Raw Meta queries return snake_case keys required by the registry and UI.
   const inventory=async()=>{
    const [available,managed,folders,limit,metaOwner]=await Promise.all([
      sql<{fb_page_id:string;page_name:string;brand_id:string;ig_user_id:string|null;ig_username:string|null}>`
       SELECT fb_page_id,page_name,brand_id::text,ig_user_id,ig_username FROM comunity_discovered_pages
       WHERE tenant_id=${tenantId} ORDER BY page_name`.execute(db.withoutPlugins()),
      sql<{fb_page_id:string;page_name:string;brand_id:string}>`
       SELECT fb_page_id,page_name,brand_id::text FROM comunity_pages
       WHERE tenant_id=${tenantId} ORDER BY page_name`.execute(db.withoutPlugins()),
      sql<{fb_page_id:string;folder_name:string}>`
       SELECT fb_page_id,folder_name FROM comunity_page_folders WHERE tenant_id=${tenantId}`.execute(db.withoutPlugins()),
      sql<{max_pages:number|null;unlimited_pages:boolean}>`SELECT max_pages,unlimited_pages FROM comunity_cp16_page_limits WHERE tenant_id=${tenantId}`.execute(db.withoutPlugins()),
      sql<{meta_user_name:string;verified_at:Date}>`SELECT meta_user_name,verified_at FROM comunity_meta_owner_profiles WHERE tenant_id=${tenantId} ORDER BY verified_at DESC LIMIT 1`.execute(db.withoutPlugins())
    ]);
    const chosen=new Set(managed.rows.map(x=>x.fb_page_id));
    const dirs=new Map(folders.rows.map(x=>[x.fb_page_id,x.folder_name]));
    const all=new Map(available.rows.map(x=>[x.fb_page_id,{...x,selected:chosen.has(x.fb_page_id),folderName:dirs.get(x.fb_page_id)||null}]));
    for(const page of managed.rows)if(!all.has(page.fb_page_id))
     all.set(page.fb_page_id,{...page,ig_user_id:null,ig_username:null,selected:true,folderName:dirs.get(page.fb_page_id)||null});
    const channels=await sql<{platform:string;account_id:string;brand_id:string}>`SELECT platform,account_id,brand_id::text FROM comunity_channel_businesses WHERE tenant_id=${tenantId}`.execute(db.withoutPlugins());
    return {ok:true,pages:[...all.values()],channels:channels.rows,selectedCount:managed.rows.length,
      canManagePages:["owner","admin"].includes(member.role),
      unlimitedPages:limit.rows[0]?.unlimited_pages===true,planPageLimit:limit.rows[0]?.max_pages??null,planLimitBasis:"configured_pages",metaAccount:metaOwner.rows[0]?.meta_user_name??null};
   };
   if(body.operation==="meta_inventory")return reply(await inventory());
   if(!["owner","admin"].includes(member.role))return reply({ok:false,code:"MANAGE_ROLE_REQUIRED"},403);
   try{
    const result=await managePages({tenantId,userId:String(user.id),ids:body.operation==="meta_select"?body.selectedPageIds:[],
      mode:body.operation,channels:body.channels,reservation:body.reservation,brandId:body.brandId,ownerId:body.ownerId});
    if("error" in result)return reply({ok:false,code:result.error},result.status);
    if(body.operation!=="meta_select")return reply({ok:true,reserved:body.operation==="meta_reserve"});
    return reply({...await inventory(),added:result.added});
   }catch{return reply({ok:false,code:"PAGE_SELECTION_FAILED"},503)}
  }
  if(body.operation==="meta_import"){
   // Only the authenticated account owner/admin can attach Meta-verified pages.
   // The bridge authenticates with its server secret; IDs are never accepted from a browser.
   const {user}=await getServerUserSession(req);
   const tenantId=String(body.tenantId||"");
   const brandId=String(body.brandId||"");
   const pages=body.pages;
   const instagram=body.instagram||[];
   const metaOwner=body.metaOwner;
   if(!metaOwner||typeof metaOwner!=="object"||
     !/^\d{1,32}$/.test(String(metaOwner.id||""))||
     typeof metaOwner.name!=="string"||!metaOwner.name.trim()||metaOwner.name.trim().length>150)
     return reply({ok:false,code:"META_OWNER_NOT_VERIFIED"},400);
   if(!Array.isArray(instagram)||instagram.length>1000||instagram.some((v:unknown)=>
     !v||typeof v!=="object"||
     !/^\d{1,32}$/.test(String((v as {id?:unknown}).id||""))||
     typeof (v as {username?:unknown}).username!=="string"||
     !(v as {username:string}).username.trim()||(v as {username:string}).username.length>100||
     !/^\d{1,32}$/.test(String((v as {fbPageId?:unknown}).fbPageId||""))))
     return reply({ok:false,code:"INVALID_INSTAGRAM_INVENTORY"},400);
   if(!/^[1-9]\d{0,18}$/.test(tenantId)||!/^[1-9]\d{0,18}$/.test(brandId)||
     !Array.isArray(pages)||pages.length>1000||pages.some((p:unknown)=>!p||typeof p!=="object"||
       !/^\d{1,32}$/.test(String((p as {id?:unknown}).id||""))||
       typeof (p as {name?:unknown}).name!=="string"||
       !(p as {name:string}).name.trim()||(p as {name:string}).name.length>160))
     return reply({ok:false,code:"INVALID_META_INVENTORY"},400);
   const membership=await db.selectFrom("comunityTenantUsers").select("role")
     .where("tenantId","=",tenantId).where("userId","=",String(user.id)).executeTakeFirst();
   if(!membership||!["owner","admin"].includes(membership.role))return reply({ok:false},403);
   const ownedBrand=await db.selectFrom("comunityBrands").select("id")
     .where("id","=",brandId).where("tenantId","=",tenantId).executeTakeFirst();
   if(!ownedBrand)return reply({ok:false,code:"BRAND_NOT_AUTHORIZED"},403);
   const ids=new Set<string>();for(const p of pages){if(ids.has(p.id))return reply({ok:false,code:"DUPLICATE_META_PAGE"},400);ids.add(p.id);}
   try{
    const result=await db.transaction().execute(async trx=>{
      await sql`SELECT id FROM comunity_tenants WHERE id=${tenantId} FOR UPDATE`.execute(trx);
      const sorted=[...pages].sort((x,y)=>x.id.localeCompare(y.id));
      for(const p of sorted)await sql`SELECT pg_advisory_xact_lock(hashtext(${p.id}))`.execute(trx);
      for(const p of sorted){
       const existing=await trx.selectFrom("comunityPages").select(["tenantId","brandId"])
          .where("fbPageId","=",p.id).execute();
       if(existing.some(x=>String(x.tenantId)!==tenantId||String(x.brandId)!==brandId))
        return {conflict:true,count:0};
      }
      const pageIds=new Set(sorted.map(p=>p.id));
      const seenInstagram=new Set<string>();
      for(const account of instagram){
       if(!pageIds.has(account.fbPageId)||seenInstagram.has(account.id))
        return {conflict:true,count:0,igCount:0};
       seenInstagram.add(account.id);
       const current=await sql<{tenant_id:string;brand_id:string;fb_page_id:string}>`
         SELECT tenant_id::text,brand_id::text,fb_page_id FROM comunity_instagram_accounts
         WHERE ig_user_id=${account.id}`.execute(trx.withoutPlugins());
       if(current.rows.some(a=>a.tenant_id!==tenantId||a.brand_id!==brandId||a.fb_page_id!==account.fbPageId))
        return {conflict:true,count:0,igCount:0};
      }
      // Meta discovery only: previously selected/managed pages are never removed.
      for(const p of sorted){
       const ig=instagram.find((x:{fbPageId:string})=>x.fbPageId===p.id);
       await sql`INSERT INTO comunity_discovered_pages
         (tenant_id,brand_id,fb_page_id,page_name,ig_user_id,ig_username)
         VALUES(${tenantId},${brandId},${p.id},${p.name.trim()},
           ${ig?ig.id:null},${ig?ig.username.trim():null})
         ON CONFLICT(tenant_id,fb_page_id) DO UPDATE SET
           brand_id=EXCLUDED.brand_id,page_name=EXCLUDED.page_name,
           ig_user_id=CASE WHEN ${body.facebookOnly===true} THEN comunity_discovered_pages.ig_user_id ELSE EXCLUDED.ig_user_id END,
           ig_username=CASE WHEN ${body.facebookOnly===true} THEN comunity_discovered_pages.ig_username ELSE EXCLUDED.ig_username END,
           discovered_at=NOW()`.execute(trx);
       if(ig&&body.facebookOnly!==true){
         await syncManagedInstagram(trx.withoutPlugins(),tenantId,brandId,p.id,ig);
       }
      }
      await sql`INSERT INTO comunity_meta_owner_profiles (tenant_id,brand_id,meta_user_id,meta_user_name)
       VALUES(${tenantId},${brandId},${metaOwner.id},${metaOwner.name.trim()})
       ON CONFLICT(tenant_id,brand_id) DO UPDATE SET meta_user_id=EXCLUDED.meta_user_id,
        meta_user_name=EXCLUDED.meta_user_name,verified_at=NOW()`.execute(trx);
      return {conflict:false,count:sorted.length,igCount:instagram.length};
    });
    if(result.conflict)return reply({ok:false,code:"META_PAGE_LINKED_ELSEWHERE"},409);
    return reply({ok:true,imported:result.count,instagramImported:result.igCount,metaPublished:false});
   }catch{return reply({ok:false,code:"META_IMPORT_FAILED"},503)}
  }
  if(body.operation==="super_admin_tenants"||body.operation==="super_admin_adjust"){
   const {user}=await getServerUserSession(req);
   if(user.role!=="admin")return reply({ok:false},403);
   if(body.operation==="super_admin_tenants")return decoded(await admin(req));
   if(!body.payload||body.payload.action!=="adjust_plan")return reply({ok:false},400);
   const r=await action(new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json",cookie:body.session},body:superjson.stringify(body.payload)}));
   return decoded(r);
  }
  return reply({ok:false},400);
 }catch(e){
  console.error("VSP STAGE bridge:",e instanceof Error?e.name:"error");
  return reply({ok:false},500);
 }
}

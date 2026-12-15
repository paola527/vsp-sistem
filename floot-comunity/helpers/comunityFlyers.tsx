import {sql, type Kysely} from "kysely";
import {createHash} from "node:crypto";
import {plans} from "./comunityCp16Prices";

const id=/^[1-9]\d{0,18}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const image=/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fail=(status:number,code:string)=>({ok:false,status,code});
const pass=(data:Record<string,unknown>)=>({ok:true,status:200,...data});
export function flyerQuota(capacity:number|undefined,used:number){
 const plan=plans.find(p=>p.capacity===capacity);
 const limit=plan?plan.capacity*2:null;
 return {plan:plan?"V"+plan.capacity:null,limit,remaining:limit===null?null:Math.max(0,limit-used)};
}
type Piece={
 id:string; brand_id:string; idea:string; aspect_ratio:string; image_url:string; video:boolean;
 approved:boolean; saved:boolean; revision_no:number; replaced_by:string|null; motion:string|null;
 input_hash:string|null; payload_hash:string;
};
// Server bridge only. The transaction serializes saves and plan changes on the existing tenant row.
export async function flyers(db:Kysely<any>,userId:string,b:Record<string,any>){
 const {operation:op,tenantId,requestId,idea,aspectRatio,creationId}=b;
 const business=b.businessKey??null,brandId=b.brandId??null,parent=b.parentId??null;
 if(![userId,tenantId].every(v=>typeof v==="string"&&id.test(v))||
    (brandId!==null&&!id.test(brandId))||(business!==null&&(typeof business!=="string"||!business||business.length>280||!brandId)))
  return fail(400,"INVALID_SCOPE");
 return db.transaction().execute(async tx=>{
  const member=(await sql<{credits:number}>`SELECT t.credits FROM comunity_tenants t
    JOIN comunity_tenant_users u ON u.tenant_id=t.id WHERE t.id=${tenantId} AND u.user_id=${userId}
    AND u.role IN ('owner','admin') FOR UPDATE OF t FOR SHARE OF u`.execute(tx)).rows[0];
  if(!member)return fail(403,"TENANT_FORBIDDEN");
  let brandName="";
  if(brandId){
   const brand=(await sql<{name:string}>`SELECT name FROM comunity_brands WHERE tenant_id=${tenantId} AND id=${brandId} FOR SHARE`.execute(tx)).rows[0];
   if(brand)brandName=brand.name;
   if(!brand)
    return fail(403,"BRAND_FORBIDDEN");
   if(business){
    const bound=business.startsWith("facebook:")
     ?sql`SELECT 1 FROM comunity_pages WHERE tenant_id=${tenantId} AND brand_id=${brandId} AND fb_page_id=${business.slice(9)} FOR SHARE`
     :sql`SELECT 1 FROM comunity_channel_businesses WHERE tenant_id=${tenantId} AND brand_id=${brandId} AND platform||':'||account_id=${business} FOR SHARE`;
    if(!(await bound.execute(tx)).rows.length)return fail(403,"BUSINESS_REQUIRED");
   }
  }
  // Public landing: only the authenticated server bridge may import an already generated visitor piece.
  // The existing receipt and gallery remain authoritative; no plan or paid credit is assigned.
  if(op==="flyer_guest_claim"){
   const url=b.imageUrl,motion=b.motion==="reveal"?"reveal":null;
   if(!brandId||business!==null||!uuid.test(requestId)||typeof idea!=="string"||!idea.trim()||idea.length>2000||
     !["1:1","4:5","9:16","16:9"].includes(aspectRatio)||typeof url!=="string"||url.length>12000100||!image.test(url))
    return fail(400,"INVALID_GUEST_FLYER");
   const payload=digest(["landing",brandId,idea,aspectRatio,url,motion]);
   const prior=(await sql<{creation_id:string;payload_hash:string}>`SELECT creation_id,payload_hash FROM comunity_flyer_receipts
    WHERE tenant_id=${tenantId} AND request_id=${requestId}`.execute(tx)).rows[0];
   if(prior)return prior.payload_hash===payload?pass({id:prior.creation_id,saved:true,replayed:true}):fail(409,"REQUEST_CONFLICT");
   const draft=(await sql<{id:string}>`INSERT INTO comunity_creations
    (tenant_id,brand_id,idea,fb_caption,fb_status,ai_generated,aspect_ratio,image_url,cp16_business,fb_page_id)
    VALUES(${tenantId},${brandId},${idea},${idea},'draft',true,${aspectRatio},${url},NULL,NULL) RETURNING id::text`.execute(tx)).rows[0];
   await sql`INSERT INTO comunity_flyer_receipts(tenant_id,request_id,payload_hash,creation_id,approved_at,saved_at,motion)
    VALUES(${tenantId},${requestId},${payload},${draft.id},now(),now(),${motion})`.execute(tx);
   return pass({id:draft.id,saved:true,replayed:false});
  }
  const readStyle=async()=>(await sql<{logo:string;color:string;style:string}>`SELECT logo,color,style
   FROM comunity_flyer_styles WHERE tenant_id=${tenantId} AND brand_id=${brandId} AND business_key=${business??""}`.execute(tx)).rows[0];
  if(op==="flyer_drafts"&&b.saveIdentity===true){
   const {logo,color,style}=b;
   if(!brandId||typeof logo!=="string"||logo.length>700000||(logo&&!image.test(logo))||
      typeof color!=="string"||(color&&!/^#[0-9a-f]{6}$/i.test(color))||typeof style!=="string"||style.length>160)
    return fail(400,"INVALID_BRAND_STYLE");
   await sql`INSERT INTO comunity_flyer_styles(tenant_id,brand_id,business_key,logo,color,style)
    VALUES(${tenantId},${brandId},${business??""},${logo},${color},${style.trim()})
    ON CONFLICT(tenant_id,brand_id,business_key) DO UPDATE SET logo=excluded.logo,color=excluded.color,style=excluded.style`.execute(tx);
   return pass({kit:await readStyle()});
  }
  const plan=(await sql<{cp16_capacity:number}>`SELECT cp16_capacity FROM comunity_tenant_page_limits
    WHERE tenant_id=${tenantId} AND cp16_until>clock_timestamp() FOR SHARE`.execute(tx)).rows[0];
  // No reset inferred from a day, month, payment, or extension of cp16_until.
  const usage=(await sql<{used:number}>`SELECT count(*)::int AS used FROM comunity_flyer_receipts
    WHERE tenant_id=${tenantId} AND charged_at IS NOT NULL`.execute(tx)).rows[0].used;
  const quota=flyerQuota(plan?.cp16_capacity,usage);
  const denied=()=>fail(409,quota.plan?"FLYER_QUOTA_EXHAUSTED":"SUBSCRIPTION_UNCONFIRMED");
  const scope=sql`FROM comunity_flyer_receipts r JOIN comunity_creations c
   ON r.tenant_id=c.tenant_id::text AND r.creation_id=c.id::text WHERE r.tenant_id=${tenantId}
   AND c.cp16_business IS NOT DISTINCT FROM ${business}::text
   ${brandId?sql`AND c.brand_id=${brandId}`:sql``}`;
  const read=async(where:ReturnType<typeof sql>)=>(await sql<Piece>`SELECT c.id::text,c.brand_id::text,c.idea,c.aspect_ratio,c.image_url,
    c.video_url IS NOT NULL AS video,r.approved_at IS NOT NULL AS approved,r.saved_at IS NOT NULL AS saved,
    r.revision_no,r.replaced_by,r.input_hash,r.payload_hash,r.motion ${scope} AND ${where}`.execute(tx)).rows[0];
  const present=(x:Piece)=>({id:x.id,brandId:x.brand_id,idea:x.idea,aspectRatio:x.aspect_ratio,
   imageUrl:x.image_url,approved:x.approved,saved:x.saved,revisions:x.revision_no,motion:x.motion,quota});
  if(op==="flyer_drafts"){
   if(!brandId)return fail(400,"INVALID_SCOPE");
   const list=await sql`SELECT c.id::text,left(c.idea,90) AS name,r.revision_no AS revisions ${scope}
    AND r.saved_at IS NULL AND r.replaced_by IS NULL AND c.video_url IS NULL AND c.image_url IS NOT NULL
    ORDER BY c.created_at DESC,c.id DESC`.execute(tx);
   return pass({drafts:list.rows,quota,kit:await readStyle()});
  }
  if(["flyer_recover","flyer_approve","flyer_save"].includes(op)){
   if(!id.test(creationId))return fail(400,"INVALID_CREATION");
   const x=await read(sql`c.id=${creationId}`);
   if(!x||x.replaced_by)return fail(409,"CREATION_NOT_FOUND_OR_REPLACED");
   if(op==="flyer_recover")return !x.saved&&!x.video&&brandId?pass(present(x)):fail(404,"DRAFT_NOT_FOUND");
   const save=op==="flyer_save";
   const result={id:x.id,credits:member.credits,approved:true,saved:x.saved||save,quota,revisions:x.revision_no};
   if(x.saved)return pass({...result,replayed:true});
   if(!save){
    await sql`UPDATE comunity_flyer_receipts SET approved_at=coalesce(approved_at,now())
      WHERE tenant_id=${tenantId} AND creation_id=${creationId}`.execute(tx);
    return pass(result);
   }
   if(!x.approved)return fail(409,"APPROVAL_REQUIRED");
   if(!x.video&&!quota.remaining)return denied();
   const motion=b.motion==="reveal"?b.motion:null;
   const changed=await sql`UPDATE comunity_flyer_receipts SET saved_at=now(),
     charged_at=${x.video?sql`NULL`:sql`now()`},motion=${motion}
     WHERE tenant_id=${tenantId} AND creation_id=${creationId} AND saved_at IS NULL
     AND approved_at IS NOT NULL AND replaced_by IS NULL RETURNING creation_id`.execute(tx);
   if(!changed.rows.length)return fail(409,"SAVE_CONFLICT");
   if(!x.video&&typeof b.name==="string"&&b.name.trim())
    await sql`UPDATE comunity_creations SET cp16_title=${b.name.trim().slice(0,140)} WHERE tenant_id=${tenantId} AND id=${creationId}`.execute(tx);
   return pass({...result,quota:flyerQuota(plan?.cp16_capacity,usage+(x.video?0:1)),replayed:false});
  }
  if(!["flyer_lookup","flyer_commit","flyer_release"].includes(op)||!brandId||!uuid.test(requestId)||
    typeof idea!=="string"||!idea.trim()||idea.length>2000||!["1:1","4:5","9:16","16:9"].includes(aspectRatio)||
    (parent!==null&&!id.test(parent)))return fail(400,"INVALID_FLYER");
  if(b.photoHash!==undefined&&(typeof b.photoHash!=="string"||!/^[a-f0-9]{64}$/.test(b.photoHash)))return fail(400,"INVALID_PHOTO");
  const hash=digest([brandId,business,idea,aspectRatio,parent,...(b.photoHash?[b.photoHash]:[])]);
  const job=sql`tenant_id=${tenantId} AND request_id=${requestId} AND input_hash=${hash}`;
  if(op==="flyer_release"){
   await sql`DELETE FROM comunity_flyer_jobs WHERE ${job}`.execute(tx);
   return pass({released:true});
  }
  const prior=await read(sql`r.request_id=${requestId}`);
  if(prior){
   if(prior.replaced_by||prior.video||prior.input_hash!==hash||
     (op==="flyer_commit"&&prior.payload_hash!==digest([hash,b.imageUrl])))return fail(409,"REQUEST_CONFLICT");
   return pass({...present(prior),found:true,replayed:true,credits:member.credits});
  }
  if((await sql`SELECT 1 FROM comunity_flyer_receipts WHERE tenant_id=${tenantId} AND request_id=${requestId}`.execute(tx)).rows.length)
   return fail(409,"REQUEST_CONFLICT");
  if(!quota.remaining)return denied();
  const source=parent?await read(sql`c.id=${parent}`):undefined;
  if(parent&&(!source||source.video||source.replaced_by||source.saved))return fail(409,"DRAFT_NOT_CURRENT");
  if(source&&source.revision_no>=5)return fail(409,"REVISION_LIMIT");
  if(op==="flyer_lookup"){
   await sql`DELETE FROM comunity_flyer_jobs WHERE tenant_id=${tenantId} AND expires_at<=clock_timestamp()`.execute(tx);
   const lease=await sql`INSERT INTO comunity_flyer_jobs(tenant_id,request_id,input_hash,parent_creation,expires_at)
    VALUES(${tenantId},${requestId},${hash},${parent},clock_timestamp()+interval '150 seconds')
    ON CONFLICT DO NOTHING RETURNING request_id`.execute(tx);
   if(!lease.rows.length)return fail(409,"GENERATION_IN_PROGRESS");
   return pass({found:false,quota,sourceImage:source?.image_url,brandName,kit:await readStyle()});
  }
  const url=b.imageUrl;
  if(typeof url!=="string"||url.length>12000100||!image.test(url))return fail(400,"INVALID_FLYER");
  const lease=await sql`DELETE FROM comunity_flyer_jobs WHERE ${job} AND expires_at>clock_timestamp() RETURNING request_id`.execute(tx);
  if(!lease.rows.length)return fail(409,"GENERATION_RESERVATION_EXPIRED");
  const revisions=source?source.revision_no+1:0;
  const draft=(await sql<{id:string}>`INSERT INTO comunity_creations
    (tenant_id,brand_id,idea,fb_caption,fb_status,ai_generated,aspect_ratio,image_url,cp16_business,fb_page_id)
    VALUES(${tenantId},${brandId},${idea},${idea},'draft',true,${aspectRatio},${url},${business},${business?.startsWith("facebook:")?business.slice(9):null}) RETURNING id::text`.execute(tx)).rows[0];
  await sql`INSERT INTO comunity_flyer_receipts (tenant_id,request_id,payload_hash,creation_id,input_hash,parent_creation,revision_no)
    VALUES(${tenantId},${requestId},${digest([hash,url])},${draft.id},${hash},${parent},${revisions})`.execute(tx);
  if(parent)await sql`UPDATE comunity_flyer_receipts SET replaced_by=${draft.id} WHERE tenant_id=${tenantId} AND creation_id=${parent}`.execute(tx);
  return pass({id:draft.id,credits:member.credits,quota,revisions,replayed:false});
 });
}

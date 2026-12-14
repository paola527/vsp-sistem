import {db} from "./db";
import {sql} from "kysely";
import {pageCapacity} from "./comunityPageCapacity";

type Channel={platform:string;accountId:string;brandId:string};
type Command={tenantId:string;userId:string;ids:string[];mode:"meta_select"|"meta_reserve"|"meta_release";
  channels?:Channel[];
  reservation?:string;brandId?:string;ownerId?:string;legacy?:{id:string;name:string}};
type Result={added:number}|{error:string;status:number};
const channelKey=(platform:string,id:string)=>platform+":"+id;
export async function managePages(input:Command):Promise<Result>{
  const {tenantId,userId,ids,mode,reservation,brandId,ownerId,legacy,channels=[]}=input;
  if(!Array.isArray(ids)||ids.length>100||new Set(ids).size!==ids.length||
    ids.some(x=>typeof x!=="string"||!/^\d{1,32}$/.test(x)))return {error:"INVALID_PAGE_SELECTION",status:400};
  // Only the trusted bridge supplies channels after verifying the tenant's provider grants.
  if(!Array.isArray(channels)||channels.length+ids.length>100||
    (input.channels!==undefined&&(mode!=="meta_select"||reservation!==undefined))||
    channels.some(c=>!c||!["tiktok","youtube","telegram"].includes(c.platform)||
      typeof c.accountId!=="string"||!c.accountId||c.accountId.length>256||c.accountId.trim()!==c.accountId||c.accountId.includes("\0")||
      typeof c.brandId!=="string"||!/^[1-9]\d{0,18}$/.test(c.brandId))||
    new Set(channels.map(c=>channelKey(c.platform,c.accountId))).size!==channels.length)
    return {error:"INVALID_CHANNEL_SELECTION",status:400};
  if((mode!=="meta_select"||reservation!==undefined)&&
     (typeof reservation!=="string"||!/^[a-f0-9]{64}$/.test(reservation)||!/^\d{1,19}$/.test(brandId||"")||
       (mode==="meta_select"&&ids.length!==1)))return {error:"INVALID_RESERVATION",status:400};
  return db.transaction().execute(async trx=>{
    const raw=trx.withoutPlugins();
    const member=await sql`SELECT t.id FROM comunity_tenants t JOIN comunity_tenant_users m ON m.tenant_id=t.id
      WHERE t.id=${tenantId} AND m.user_id=${userId} AND m.role IN ('owner','admin') FOR UPDATE OF t,m`.execute(raw);
    if(!member.rows.length)return {error:"MANAGE_ROLE_REQUIRED",status:403};
    await sql`DELETE FROM comunity_page_reservations WHERE tenant_id=${tenantId} AND expires_at<=NOW()`.execute(raw);
    const release=()=>sql`DELETE FROM comunity_page_reservations WHERE tenant_id=${tenantId} AND request_hash=${reservation}
        AND user_id=${userId} AND brand_id=${brandId}`.execute(raw);
    if(mode==="meta_release"){await release();return {added:0};}
    const config=await sql<{max_pages:number|null;unlimited_pages:boolean}>`SELECT max_pages,unlimited_pages
      FROM comunity_tenant_page_limits WHERE tenant_id=${tenantId} FOR UPDATE`.execute(raw);
    const holds=await sql<{request_hash:string;brand_id:string;user_id:string}>`SELECT request_hash,brand_id::text,user_id::text
      FROM comunity_page_reservations WHERE tenant_id=${tenantId}`.execute(raw);
    const own=holds.rows.find(x=>x.request_hash===reservation&&x.user_id===userId&&x.brand_id===brandId);
    if(reservation){
      const owner=await sql`SELECT p.tenant_id FROM comunity_meta_owner_profiles p JOIN comunity_brands b
        ON b.tenant_id=p.tenant_id AND b.id=p.brand_id WHERE p.tenant_id=${tenantId} AND p.brand_id=${brandId}
        AND p.meta_user_id=${ownerId||""} FOR SHARE`.execute(raw);
      if(!owner.rows.length)return {error:"META_OWNER_NOT_VERIFIED",status:403};
      if(mode==="meta_select"&&!own)return {error:"RESERVATION_EXPIRED",status:409};
    }
    const existing=await sql<{fb_page_id:string;brand_id:string}>`SELECT fb_page_id,brand_id::text FROM comunity_pages
        WHERE tenant_id=${tenantId}`.execute(raw);
    const managed=new Map(existing.rows.map(p=>[p.fb_page_id,p.brand_id]));
    if(brandId&&ids.some(id=>managed.has(id)&&managed.get(id)!==brandId))return {error:"BRAND_CONFLICT",status:409};
    const assignments=await sql<{platform:string;account_id:string;brand_id:string}>`SELECT platform,account_id,brand_id::text
      FROM comunity_channel_businesses WHERE tenant_id=${tenantId}`.execute(raw);
    const linked=new Map(assignments.rows.map(c=>[channelKey(c.platform,c.account_id),c.brand_id]));
    if(channels.length){
      const brands=await sql<{id:string}>`SELECT id::text FROM comunity_brands WHERE tenant_id=${tenantId} FOR SHARE`.execute(raw);
      const allowed=new Set(brands.rows.map(b=>b.id));
      for(const c of channels){
        if(!allowed.has(c.brandId))return {error:"BRAND_NOT_AUTHORIZED",status:403};
        const bound=linked.get(channelKey(c.platform,c.accountId));
        if((bound&&bound!==c.brandId)||(brandId&&brandId!==c.brandId))return {error:"BRAND_CONFLICT",status:409};
      }
    }
    const newChannels=channels.filter(c=>!linked.has(channelKey(c.platform,c.accountId)));
    const additions=ids.filter(id=>!managed.has(id)).sort();
    const limit=config.rows[0];
    const added=additions.length+newChannels.length;
    const error=pageCapacity(limit?.max_pages,limit?.unlimited_pages===true,managed.size+linked.size,
      holds.rows.length-(own?1:0),mode==="meta_reserve"?1:added);
    if(error)return {error,status:409};
    if(mode==="meta_reserve"){
      if(!own)await sql`INSERT INTO comunity_page_reservations(tenant_id,request_hash,user_id,brand_id,expires_at)
        VALUES(${tenantId},${reservation},${userId},${brandId},NOW()+interval '10 minutes')`.execute(raw);
      return {added:0};
    }
    for(const id of additions)await sql`SELECT pg_advisory_xact_lock(hashtext(${id}))`.execute(raw);
    const available=await sql<{fb_page_id:string;page_name:string;brand_id:string;ig_user_id:string|null;ig_username:string|null}>`
      SELECT d.fb_page_id,d.page_name,d.brand_id::text,d.ig_user_id,d.ig_username FROM comunity_discovered_pages d
      JOIN comunity_brands b ON d.brand_id=b.id AND d.tenant_id=b.tenant_id WHERE d.tenant_id=${tenantId}`.execute(raw);
    const known=new Map(available.rows.map(x=>[x.fb_page_id,x]));
    // A legacy assignment has already been checked against the server-side bridge, never a browser-supplied name.
    if(legacy&&brandId&&!known.has(legacy.id)){
      const brand=await sql`SELECT id FROM comunity_brands WHERE id=${brandId} AND tenant_id=${tenantId} FOR SHARE`.execute(raw);
      if(!brand.rows.length)return {error:"BRAND_NOT_AUTHORIZED",status:403};
      known.set(legacy.id,{fb_page_id:legacy.id,page_name:legacy.name,brand_id:brandId,ig_user_id:null,ig_username:null});
    }
    const igIds=additions.map(id=>known.get(id)?.ig_user_id).filter((x):x is string=>!!x);
    if(new Set(igIds).size!==igIds.length)return {error:"INSTAGRAM_LINKED_ELSEWHERE",status:409};
    for(const ig of igIds.sort())await sql`SELECT pg_advisory_xact_lock(27,hashtext(${ig}))`.execute(raw);
    for(const id of additions){
      const p=known.get(id);
      if(!p||(brandId&&p.brand_id!==brandId))return {error:"PAGE_NOT_IN_META_INVENTORY",status:403};
      if((await sql`SELECT 1 FROM comunity_pages WHERE fb_page_id=${id} AND tenant_id<>${tenantId}`.execute(raw)).rows.length)
        return {error:"PAGE_LINKED_TO_OTHER_TENANT",status:409};
      if(p.ig_user_id&&(await sql`SELECT 1 FROM comunity_instagram_accounts WHERE ig_user_id=${p.ig_user_id}
        AND (tenant_id<>${tenantId} OR brand_id<>${p.brand_id} OR fb_page_id<>${id})`.execute(raw)).rows.length)
        return {error:"INSTAGRAM_LINKED_ELSEWHERE",status:409};
    }
    // Check every conflict before writing. All folders and associations commit together.
    for(const id of additions){
      const p=known.get(id)!;
      await sql`INSERT INTO comunity_pages(tenant_id,brand_id,fb_page_id,page_name)
          VALUES(${tenantId},${p.brand_id},${id},${p.page_name}) ON CONFLICT(tenant_id,fb_page_id) DO NOTHING`.execute(raw);
      await sql`INSERT INTO comunity_page_folders(tenant_id,brand_id,fb_page_id,folder_name)
          VALUES(${tenantId},${p.brand_id},${id},${p.page_name}) ON CONFLICT(tenant_id,fb_page_id) DO NOTHING`.execute(raw);
      if(p.ig_user_id&&p.ig_username)await sql`INSERT INTO comunity_instagram_accounts(tenant_id,brand_id,fb_page_id,ig_user_id,ig_username)
          VALUES(${tenantId},${p.brand_id},${id},${p.ig_user_id},${p.ig_username}) ON CONFLICT(ig_user_id) DO NOTHING`.execute(raw);
    }
    for(const c of newChannels){
      await sql`INSERT INTO comunity_channel_businesses(tenant_id,platform,account_id,brand_id)
        VALUES(${tenantId},${c.platform},${c.accountId},${c.brandId})`.execute(raw);
    }
    if(own)await release();
    return {added};
  });
}

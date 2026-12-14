import {sql, type Kysely} from "kysely";
 import {createHash} from "node:crypto";
 import {simulateAgentReply} from "./comunitySimulation";
 const id=/^[1-9][0-9]{0,18}$/;
 const fail=(status:number,code:string)=>({ok:false,status,code});
 const pass=(data:Record<string,unknown>)=>({ok:true,status:200,...data});
 // The bridge supplies the authenticated identity and a freshly verified account.
 export async function cp16(raw:Kysely<any>,userId:string,b:Record<string,any>){
  const {tenantId,brandId,businessKey:key,operation}=b;
  if(![tenantId,brandId,userId].every(x=>typeof x==='string'&&id.test(x))||typeof key!=='string'||key.length>280)return fail(400,'INVALID_SCOPE');
  return raw.transaction().execute(async tx=>{
   const member=await sql`SELECT t.id FROM comunity_tenants t JOIN comunity_tenant_users u ON t.id=u.tenant_id
    JOIN comunity_brands br ON br.tenant_id=t.id AND br.id=${brandId}
    JOIN comunity_cp16_page_limits l ON l.tenant_id=t.id
    WHERE t.id=${tenantId} AND u.user_id=${userId} AND u.role IN ('owner','admin')
    AND (l.unlimited_pages OR (SELECT count(*) FROM comunity_pages WHERE tenant_id=t.id)
      +(SELECT count(*) FROM comunity_channel_businesses WHERE tenant_id=t.id)<=l.max_pages)
    FOR SHARE OF u,l,br`.execute(tx);
   if(!member.rows.length)return fail(403,'MEMBERSHIP_REQUIRED');
   const pageId=key.startsWith('facebook:')?key.slice(9):null;
   const assigned=pageId?await sql`SELECT 1 FROM comunity_pages WHERE tenant_id=${tenantId} AND brand_id=${brandId} AND fb_page_id=${pageId} FOR SHARE`.execute(tx):
    await sql`SELECT 1 FROM comunity_channel_businesses WHERE tenant_id=${tenantId} AND brand_id=${brandId} AND platform||':'||account_id=${key} FOR SHARE`.execute(tx);
   if(!assigned.rows.length)return fail(403,'BUSINESS_REQUIRED');
   if(operation==='cp16_agent'){
    const {platform,accountId,action,config}=b;
    if(!['facebook','instagram','youtube','telegram','tiktok'].includes(platform))return fail(400,'CHANNEL_REQUIRED');
    if(platform==='instagram'){
     const ig=await sql`SELECT 1 FROM comunity_instagram_accounts WHERE tenant_id=${tenantId} AND brand_id=${brandId}
       AND fb_page_id=${pageId} AND ig_user_id=${accountId} FOR SHARE`.execute(tx);
     if(!ig.rows.length)return fail(403,'CHANNEL_REQUIRED');
    }else if(platform+':'+accountId!==key)return fail(403,'CHANNEL_REQUIRED');
    if(action==='save'){
     if(!config||typeof config.enabled!=='boolean'||(config.enabled&&(!b.confirm||!['facebook','instagram'].includes(platform))))return fail(403,'CONSENT_REQUIRED');
     if(platform==='facebook'){
      await sql`INSERT INTO comunity_page_agents (tenant_id,fb_page_id,business_profile,catalog_and_prices,faq_and_rules,whatsapp_handoff,tone,daily_reply_limit,is_active,reply_comments,reply_messenger)
       VALUES(${tenantId},${pageId},${config.business_profile},${config.catalog_and_prices},${config.faq_and_rules},${config.whatsapp_handoff},${config.tone},${config.daily_reply_limit},${config.enabled},${config.enabled},${config.enabled})
       ON CONFLICT (tenant_id,fb_page_id) DO UPDATE SET business_profile=excluded.business_profile,catalog_and_prices=excluded.catalog_and_prices,
       faq_and_rules=excluded.faq_and_rules,whatsapp_handoff=excluded.whatsapp_handoff,tone=excluded.tone,daily_reply_limit=excluded.daily_reply_limit,
       is_active=excluded.is_active,reply_comments=excluded.reply_comments,reply_messenger=excluded.reply_messenger,updated_at=now()`.execute(tx);
     }else{
      await sql`INSERT INTO comunity_channel_agents(tenant_id,brand_id,business_key,platform,account_id,profile,enabled)
       VALUES(${tenantId},${brandId},${key},${platform},${accountId},${JSON.stringify(config)}::jsonb,${config.enabled})
       ON CONFLICT (tenant_id,business_key,platform,account_id) DO UPDATE SET profile=excluded.profile,enabled=excluded.enabled,updated_at=now()
       WHERE comunity_channel_agents.brand_id=excluded.brand_id`.execute(tx);
     }
    }
    const result=platform==='facebook'?await sql`SELECT business_profile,catalog_and_prices,faq_and_rules,whatsapp_handoff,tone,daily_reply_limit,is_active AS enabled
      FROM comunity_page_agents WHERE tenant_id=${tenantId} AND fb_page_id=${pageId}`.execute(tx):
      await sql`SELECT profile FROM comunity_channel_agents WHERE tenant_id=${tenantId} AND business_key=${key} AND brand_id=${brandId}
       AND platform=${platform} AND account_id=${accountId}`.execute(tx);
    const row:any=result.rows[0],a=platform==='facebook'?row:row?.profile;
    if(action!=='simulate')return pass({agent:a||null});
    if(!a)return fail(409,'SAVE_AGENT_FIRST');
    const response=simulateAgentReply({businessProfile:a.business_profile,catalogAndPrices:a.catalog_and_prices,faqAndRules:a.faq_and_rules,whatsappHandoff:a.whatsapp_handoff,tone:a.tone},b.message);
    return pass({simulation:true,metaPublished:false,response});
   }
   const filter=sql`c.tenant_id=${tenantId} AND c.brand_id=${brandId} AND
    (c.cp16_business=${key} OR (c.cp16_business IS NULL AND c.fb_page_id=${pageId}::text))
    AND (r.creation_id IS NULL OR (r.saved_at IS NOT NULL AND r.approved_at IS NOT NULL))
    AND (c.image_url IS NOT NULL OR c.video_url IS NOT NULL)`;
   const media=sql`SELECT c.id::text,coalesce(c.cp16_title,c.idea) AS name,
     CASE WHEN c.video_url IS NOT NULL THEN 'video' ELSE 'image' END AS type,
     CASE WHEN c.video_url IS NULL AND r.approved_at IS NOT NULL THEN c.id::text END AS "creationId",
     c.cloned_from::text AS "parentId",c.fb_status AS status,r.motion`;
   const from=sql`FROM comunity_creations c LEFT JOIN comunity_flyer_receipts r ON r.tenant_id=c.tenant_id::text AND r.creation_id=c.id::text WHERE ${filter}`;
   if(operation==='cp16_gallery'){
    const result=await sql`${media} ${from} ORDER BY c.created_at DESC,c.id DESC`.execute(tx);
    return pass({items:result.rows});
   }
   const read: (itemId:string)=>Promise<any> =async (itemId:string)=>(await sql`${media},coalesce(c.video_url,c.image_url) AS url ${from} AND c.id=${itemId}`.execute(tx)).rows[0];
   if(operation==='cp16_source'){
    if(!id.test(b.mediaId))return fail(400,'INVALID_MEDIA');
    const item=await read(b.mediaId);
    return item?pass({item}):fail(404,'MEDIA_NOT_FOUND');
   }
   if(operation!=='cp16_save')return fail(400,'UNKNOWN_OPERATION');
   const {mode,name,url,requestId,parentId,creationId}=b;
   const digest=createHash('sha256').update(JSON.stringify([brandId,key,mode,name,url,parentId,creationId])).digest('hex');
   await sql`SELECT pg_advisory_xact_lock(hashtext(${tenantId}),hashtext(${requestId}))`.execute(tx);
   const prior=await sql`SELECT id::text,cp16_digest FROM comunity_creations WHERE tenant_id=${tenantId} AND cp16_request=${requestId}::uuid`.execute(tx);
   if(prior.rows.length){
    const x:any=prior.rows[0];
    return x.cp16_digest===digest?pass({item:await read(x.id)}):fail(409,'REQUEST_CONFLICT');
   }
   if(mode==='generated'){
    const item=await read(creationId);
    if(!item)return fail(403,'SAVED_CREATION_REQUIRED');
    await sql`UPDATE comunity_creations SET cp16_title=${name},cp16_request=${requestId}::uuid,cp16_digest=${digest}
     WHERE tenant_id=${tenantId} AND id=${creationId} AND cp16_request IS NULL`.execute(tx);
    return pass({item:await read(creationId)});
   }
   const parent=mode==='version'?await read(parentId):null;
   if(mode==='version'&&!parent)return fail(404,'INVALID_PARENT');
   const file=url||parent?.url;
   if(!file)return fail(400,'INVALID_MEDIA');
   const video=file.startsWith('data:video/');
   const result=await sql`INSERT INTO comunity_creations(tenant_id,brand_id,fb_page_id,idea,image_url,video_url,fb_caption,fb_status,cloned_from,ai_generated,cp16_business,cp16_request,cp16_digest,cp16_title)
    VALUES(${tenantId},${brandId},${pageId},${name},${video?null:file},${video?file:null},'','draft',${parent?.id||null},FALSE,${key},${requestId}::uuid,${digest},${name})
    RETURNING id::text`.execute(tx);
   return pass({item:await read((result.rows[0] as {id:string}).id)});
  });
 }
'use strict';
const {createHash,randomUUID}=require('node:crypto');
const {withTenant,active,validId,fail}=require('./render-subscriptions');
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const image=/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const pass=data=>({ok:true,...data});
const isLocal=id=>validId(id)&&BigInt(id)>=8000000000000000n;
const mediaColumns=`id::text,coalesce(title,idea) AS name,
 CASE WHEN media_url LIKE 'data:video/%' THEN 'video' ELSE 'image' END AS type,
 CASE WHEN kind='flyer' THEN id::text END AS "creationId",parent_id::text AS "parentId",'draft' AS status,motion`;

// Only server middleware constructs this scope from the approved membership and business.
async function execute(pool,b){
 const {operation:op,tenantId,brandId,requestId,idea,aspectRatio,creationId}=b;
 const key=b.businessKey??'',parent=b.parentId??null;
 if(op!=='flyer_gallery'&&(!validId(brandId)||typeof key!=='string'||key.length>280))return fail(400,'INVALID_SCOPE');
 const scope=[tenantId,brandId,key],where='tenant_id=$1 AND brand_id=$2 AND business_key=$3';
 return withTenant(pool,tenantId,async db=>{
  const one=async(sql,args)=>(await db.query(sql,args)).rows[0];
  const read=async id=>one(`SELECT id::text,idea,aspect_ratio,media_url,revision,approved_at,saved_at,motion
    FROM vsp_cp16_media WHERE ${where} AND id=$4::text::bigint AND NOT replaced AND kind='flyer'`,[...scope,id]);
  const source=id=>one(`SELECT ${mediaColumns},media_url AS url FROM vsp_cp16_media
    WHERE ${where} AND id=$4::text::bigint AND saved_at IS NOT NULL`,[...scope,id]);
  if(op==='cp16_gallery'){
   const list=await db.query(`SELECT ${mediaColumns} FROM vsp_cp16_media WHERE ${where}
     AND saved_at IS NOT NULL ORDER BY created_at DESC,id DESC`,scope);
   return pass({items:list.rows});
  }
  if(op==='cp16_source'){
   const item=isLocal(b.mediaId)&&await source(b.mediaId);
   return item?pass({item}):fail(404,'MEDIA_NOT_FOUND');
  }
  if(op==='flyer_gallery'){
   const list=await db.query(`SELECT id::text,brand_id,idea,idea AS fb_caption,'draft' AS fb_status,
     media_url AS image_url,motion,true AS approved FROM vsp_cp16_media
     WHERE tenant_id=$1 AND business_key='' AND saved_at IS NOT NULL ORDER BY created_at DESC LIMIT 100`,[tenantId]);
   return pass({creations:list.rows});
  }
  const prior=()=>one('SELECT id::text,input_hash FROM vsp_cp16_media WHERE tenant_id=$1 AND request_id=$2',[tenantId,requestId]);
  if(op==='flyer_guest_claim'||op==='cp16_save'){
   const guest=op==='flyer_guest_claim',url=guest?b.imageUrl:b.url,title=guest?idea:b.name;
   if((guest&&(key||!image.test(url)))||(!guest&&!key)||!title||!url)return fail(400,'INVALID_MEDIA');
   const hash=digest([op,brandId,key,title,url,b.motion,aspectRatio]);
   const saved=await prior();
   if(saved&&saved.input_hash!==hash)return fail(409,'REQUEST_CONFLICT');
   if(b.fruitDebit===true&&(saved||!await require('./fruta/credits').settle(db,b,requestId,true)))return fail(409,'HOLD_NOT_VALID');
   const record=saved||await one(`INSERT INTO vsp_cp16_media
    (tenant_id,brand_id,business_key,request_id,input_hash,kind,idea,media_url,aspect_ratio,motion,approved_at,saved_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now(),now()) RETURNING id::text`,
    [...scope,requestId,hash,guest?'guest':'import',title,url,aspectRatio,b.motion==='reveal'?'reveal':null]);
   return guest?pass({id:record.id,saved:true,replayed:!!saved}):pass({item:await source(record.id)});
  }
  const kit=()=>one(`SELECT logo,color,style FROM vsp_cp16_flyer_styles WHERE ${where}`,scope);
  if(op==='flyer_drafts'&&b.saveIdentity){
   await db.query(`INSERT INTO vsp_cp16_flyer_styles(tenant_id,brand_id,business_key,logo,color,style)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(tenant_id,brand_id,business_key) DO UPDATE
    SET logo=excluded.logo,color=excluded.color,style=excluded.style`,[...scope,b.logo,b.color,b.style.trim()]);
   return pass({kit:await kit()});
  }
  const plan=await active(db,tenantId);
  const limit=plan?plan.capacity*2:null;
  const usage=await one("SELECT count(*)::int AS used FROM vsp_cp16_media WHERE tenant_id=$1 AND kind='flyer' AND saved_at IS NOT NULL",[tenantId]);
  const quota={plan:plan?'V'+plan.capacity:null,limit,remaining:plan?Math.max(0,limit-usage.used):null};
  const denied=()=>fail(409,plan?'FLYER_QUOTA_EXHAUSTED':'SUBSCRIPTION_UNCONFIRMED');
  const present=row=>({id:row.id,brandId,idea:row.idea,aspectRatio:row.aspect_ratio,imageUrl:row.media_url,
    approved:!!row.approved_at,saved:!!row.saved_at,revisions:row.revision,motion:row.motion,quota});
  if(op==='flyer_drafts'){
   const list=await db.query(`SELECT id::text,left(idea,90) AS name,revision AS revisions FROM vsp_cp16_media
     WHERE ${where} AND kind='flyer' AND saved_at IS NULL AND NOT replaced ORDER BY created_at DESC`,scope);
   return pass({drafts:list.rows,quota,kit:await kit()});
  }
  if(['flyer_approve','flyer_save','flyer_recover'].includes(op)){
   const row=isLocal(creationId)&&await read(creationId);
   if(!row)return fail(409,'CREATION_NOT_FOUND_OR_REPLACED');
   if(op==='flyer_recover')return row.saved_at?fail(404,'DRAFT_NOT_FOUND'):pass(present(row));
   const result={id:row.id,approved:true,quota,revisions:row.revision};
   if(row.saved_at)return pass({...result,saved:true,replayed:true});
   if(op==='flyer_approve'){
    await db.query(`UPDATE vsp_cp16_media SET approved_at=coalesce(approved_at,now()) WHERE ${where} AND id=$4`,[...scope,row.id]);
    return pass({...result,saved:false});
   }
   if(!row.approved_at)return fail(409,'APPROVAL_REQUIRED');
   if(!quota.remaining)return denied();
   const title=typeof b.name==='string'?b.name.trim().slice(0,140)||null:null;
   const saved=await db.query(`UPDATE vsp_cp16_media SET saved_at=now(),motion=$5,title=$6
    WHERE ${where} AND id=$4 AND NOT replaced AND approved_at IS NOT NULL AND saved_at IS NULL`,
    [...scope,row.id,b.motion==='reveal'?'reveal':null,title]);
   if(saved.rowCount!==1)return fail(409,'SAVE_CONFLICT');
   quota.remaining--;
   return pass({...result,saved:true,replayed:false});
  }
  if(!['flyer_lookup','flyer_commit','flyer_release'].includes(op))return fail(400,'INVALID_FLYER');
  const input=digest([brandId,key,idea,aspectRatio,parent,b.photoHash,b.regenerate,b.mode]);
  const lease=[tenantId,requestId,input,b.leaseId];
  const remove='DELETE FROM vsp_cp16_flyer_jobs WHERE tenant_id=$1 AND request_id=$2 AND input_hash=$3 AND lease_id=$4';
  if(op==='flyer_release'){
   await db.query(remove,lease);
   return pass({released:true});
  }
  const previous=await prior();
  if(previous){
   const row=previous.input_hash===input&&await read(previous.id);
   if(!row||op==='flyer_commit'&&row.media_url!==b.imageUrl)return fail(409,'REQUEST_CONFLICT');
   return pass({...present(row),found:true,replayed:true});
  }
  if(!quota.remaining)return denied();
  const origin=parent&&isLocal(parent)&&await read(parent);
  if(parent&&(!origin||origin.saved_at))return fail(409,'DRAFT_NOT_CURRENT');
  if(origin&&origin.revision>=5)return fail(409,'REVISION_LIMIT');
  if(op==='flyer_lookup'){
   await db.query('DELETE FROM vsp_cp16_flyer_jobs WHERE tenant_id=$1 AND expires_at<=clock_timestamp()',[tenantId]);
   const leaseId=randomUUID();
   const job=await db.query(`INSERT INTO vsp_cp16_flyer_jobs(tenant_id,request_id,input_hash,lease_id,parent_id,expires_at)
    VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '150 seconds') ON CONFLICT DO NOTHING`,
    [tenantId,requestId,input,leaseId,parent]);
   if(!job.rowCount)return fail(409,'GENERATION_IN_PROGRESS');
   return pass({found:false,leaseId,quota,sourceImage:origin?.media_url,kit:await kit()});
  }
  if(!b.leaseId||typeof b.imageUrl!=='string'||b.imageUrl.length>12000100||!image.test(b.imageUrl))return fail(400,'INVALID_FLYER');
  if(!(await db.query(remove+' AND expires_at>clock_timestamp()',lease)).rowCount)
   return fail(409,'GENERATION_RESERVATION_EXPIRED');
  const revisions=origin?origin.revision+1:0;
  const row=await one(`INSERT INTO vsp_cp16_media
    (tenant_id,brand_id,business_key,request_id,input_hash,kind,idea,aspect_ratio,media_url,parent_id,revision)
    VALUES($1,$2,$3,$4,$5,'flyer',$6,$7,$8,$9,$10) RETURNING id::text`,
    [...scope,requestId,input,idea,aspectRatio,b.imageUrl,parent,revisions]);
  if(parent){
   await db.query(`UPDATE vsp_cp16_media SET replaced=true WHERE ${where} AND id=$4`,[...scope,parent]);
   // A revised sample replaces its unsaved parent in this campaign only.
   await db.query(`UPDATE vsp_cp16_campaigns SET flyer_request=$5
     WHERE ${where} AND flyer_request=(SELECT request_id FROM vsp_cp16_media WHERE ${where} AND id=$4 AND saved_at IS NULL)`,
    [...scope,parent,requestId]);
  }
  return pass({id:row.id,quota,revisions,replayed:false});
 });
}

async function renderFlyer(pool,b){
 try{
  const data=await execute(pool,b);
  return {status:data.status||200,data};
 }catch(error){
  console.warn('[render-flyer]',error.code||'STORAGE_UNAVAILABLE');
  return {status:503,data:fail(503,'CREATIVE_STORAGE_UNAVAILABLE')};
 }
}
module.exports={renderFlyer,isLocal};

'use strict';
// PI: readiness only. Existing gallery and CP16 authorization are authoritative.
// Identity verification is not authorization to send; no provider is called here.
const {mediaCompatible}=require('./stage-publication-schedules');
const {createHash}=require('node:crypto');
const {pageAccess}=require('./stage-meta-checks');
const id=/^[1-9]\d{0,18}$/;
function validate(body,business){
 if(!body||typeof body.mediaId!=='string'||!id.test(body.mediaId)||typeof body.text!=='string'||body.text.length>2200||!['post','story','reel','video'].includes(body.type)||body.consent!==true||!Array.isArray(body.targets)||!body.targets.length||body.targets.length>12||new Set(body.targets).size!==body.targets.length)return 'INVALID_PUBLICATION';
 const authorized=(business.accounts||[]).filter(a=>a.validity==='identity_verified').map(a=>a.platform+':'+a.accountId);
 if(body.targets.some(t=>typeof t!=='string'||!authorized.includes(t)))return 'CHANNEL_REQUIRED';
 if(body.targets.some(t=>t.startsWith('tiktok:'))&&body.privacy!=='SELF_ONLY')return 'TIKTOK_SANDBOX_PRIVACY_REQUIRED';
 return null;
}
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const code=(c)=>Object.assign(Error(c),{code:c});
const supported=(b,item,target)=>target.startsWith('facebook:')&&b.type==='post'&&item.type==='image'&&b.privacy==='PUBLIC';
function image(item){
 const v=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(item.url||'');
 if(!v||v[2].length>12000000)throw code('MEDIA_FORMAT_INVALID');
 return {mime:'image/'+v[1],bytes:Buffer.from(v[2],'base64')};
}
async function facebookGrant({pool,unseal,config,tenantId,target}){
 const pageId=target.split(':')[1];
 if(!/^[1-9]\d{0,31}$/.test(pageId)||!config?.appId||!config?.appSecret)throw code('META_REAUTHORIZE');
 const r=await pool.query('SELECT credential_encrypted FROM vsp_stage_meta_page_credentials WHERE tenant_id=$1 AND fb_page_id=$2',[tenantId,pageId]);
 if(r.rows.length!==1)throw code('META_REAUTHORIZE');
 const g=unseal(r.rows[0].credential_encrypted);
 if(g.tenantId!==tenantId||g.pageId!==pageId||!g.pageToken)throw code('META_REAUTHORIZE');
 const d=await pageAccess(config,g);
 if(!['pages_manage_posts','pages_read_engagement'].every(s=>Array.isArray(d.scopes)&&d.scopes.includes(s)))throw code('META_REAUTHORIZE');
 if(Array.isArray(d.granular_scopes)&&d.granular_scopes.some(s=>s.scope==='pages_manage_posts'&&Array.isArray(s.target_ids)&&!s.target_ids.includes(pageId)))throw code('META_REAUTHORIZE');
 return g;
}
async function sendFacebook({config,grant,item,text,request=fetch}){
 const media=image(item),form=new FormData();
 form.set('source',new Blob([media.bytes],{type:media.mime}),'flyer.'+media.mime.split('/')[1]);
 form.set('message',text);form.set('published','true');
 try{
  const response=await request('https://graph.facebook.com/'+config.version+'/'+grant.pageId+'/photos',{method:'POST',headers:{Authorization:'Bearer '+grant.pageToken},body:form,redirect:'error',signal:AbortSignal.timeout(20000)});
  const d=await response.json();
  if(!response.ok||d.error)return {status:response.status>=500||response.status===429?'uncertain':'rejected',code:d.error?.code===190?'META_REAUTHORIZE':'META_PROVIDER_REJECTED'};
  if(typeof d.post_id!=='string'||!/^\d+_\d+$/.test(d.post_id)||!d.post_id.startsWith(grant.pageId+'_'))return {status:'uncertain',code:'PROVIDER_ID_UNCONFIRMED'};
  return {status:'published',externalId:d.post_id};
 }catch{return {status:'uncertain',code:'PROVIDER_RESPONSE_UNCERTAIN'}}
}
const ready=new WeakMap();
function ensure(pool){
 if(!ready.has(pool))ready.set(pool,pool.query(`CREATE TABLE IF NOT EXISTS vsp_cp16_immediate_publications(
 tenant_id text NOT NULL,brand_id text NOT NULL,business_key text NOT NULL,target text NOT NULL,
 fingerprint text NOT NULL,media_id text NOT NULL,title text NOT NULL,status text NOT NULL,
 external_id text,code text,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,brand_id,business_key,target,fingerprint))`).catch(e=>{ready.delete(pool);throw e}));
 return ready.get(pool);
}
async function dispatch({pool,scope,b,item,target,grant,config,send=sendFacebook}){
 await ensure(pool);
 const fingerprint=digest([b.mediaId,digest(item.url),b.type,b.text,b.privacy]);
 const key=[...scope,target,fingerprint];
 const where='tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND target=$4 AND fingerprint=$5';
 const insert=await pool.query("INSERT INTO vsp_cp16_immediate_publications(tenant_id,brand_id,business_key,target,fingerprint,media_id,title,status) VALUES($1,$2,$3,$4,$5,$6,$7,'sending') ON CONFLICT DO NOTHING RETURNING status",[...key,b.mediaId,String(item.name||'Publicación').slice(0,140)]);
 if(!insert.rows.length){
  const r=await pool.query('SELECT status,external_id AS "externalId",code FROM vsp_cp16_immediate_publications WHERE '+where,key);
  return {target,...r.rows[0],replayed:true};
 }
 let result;
 try{result=await send({config,grant,item,text:b.text});}catch{result={status:'uncertain',code:'PROVIDER_RESPONSE_UNCERTAIN'}}
 if(result.status==='published'&&!result.externalId)result={status:'uncertain',code:'PROVIDER_ID_UNCONFIRMED'};
 await pool.query('UPDATE vsp_cp16_immediate_publications SET status=$6,external_id=$7,code=$8 WHERE '+where,[...key,result.status,result.externalId||null,result.code||null]);
 return {target,...result};
}
function mount({app,cp16,parse,call,stageFail,unseal,config,grantFor=facebookGrant,send=sendFacebook}){
 const path=cp16.route+'/publication-immediate';
 const scope=req=>[req.cp16.tenantId,String(req.cp16.business.brandId),req.cp16.business.key];
 async function run(req,res,write){
  const fail=(status,c)=>stageFail(res,status,'publication_immediate',c);
  const b=req.body,business=req.cp16.business;
  const invalid=validate(b,business);
  if(invalid)return fail(invalid==='CHANNEL_REQUIRED'?403:400,invalid);
  if(write&&(b.sendConsent!==true||b.privacy!=='PUBLIC'))return fail(400,'SEND_CONSENT_REQUIRED');
  try{
   const source=await call('comunity',{operation:'cp16_source',session:parse(req).session,tenantId:req.cp16.tenantId,brandId:business.brandId,businessKey:business.key,mediaId:b.mediaId});
   if(source.status!==200||source.data?.ok!==true)return fail([403,404].includes(source.status)?source.status:503,'MEDIA_UNAVAILABLE');
   const item=source.data.item;
   if(!mediaCompatible(item,b))return fail(400,'MEDIA_FORMAT_INVALID');
   const pool=app.locals?.vspQaPool,cfg=config?.(),targets=[];
   for(const target of b.targets){
    if(!supported(b,item,target)){targets.push({target,status:'blocked',code:'PROVIDER_OR_FORMAT_NOT_ENABLED'});continue;}
    let grant;
    try{image(item);grant=await grantFor({pool,unseal,config:cfg,tenantId:req.cp16.tenantId,target});}
    catch(e){targets.push({target,status:'blocked',code:['MEDIA_FORMAT_INVALID','META_REAUTHORIZE','PAGE_TOKEN_EXPIRED','TOKEN_EXPIRED_OR_REVOKED','META_PERMISSION_DENIED'].includes(e.code)?e.code:'PERMISSION_UNCONFIRMED'});continue;}
    if(!write){targets.push({target,status:'ready',code:'PERMISSION_VERIFIED'});continue;}
    try{targets.push(await dispatch({pool,scope:scope(req),b,item,target,grant,config:cfg,send}));}
    catch{targets.push({target,status:'uncertain',code:'RECORD_UNCONFIRMED'});}
   }
   return res.set('Cache-Control','no-store').json({ok:true,mediaId:b.mediaId,dispatchEnabled:!write&&targets.some(r=>r.status==='ready'),published:write&&targets.every(r=>r.status==='published'),targets});
  }catch{return fail(503,'PUBLICATION_CHECK_UNAVAILABLE')}
 }
 app.post(path+'/check',...cp16.guard,(req,res)=>run(req,res,false));
 app.post(path+'/send',...cp16.guard,(req,res)=>run(req,res,true));
 app.get(path,...cp16.guard,async(req,res)=>{
  try{const pool=app.locals.vspQaPool;await ensure(pool);
   const r=await pool.query('SELECT target,media_id AS "mediaId",title,status,external_id AS "externalId",code,created_at AS "createdAt" FROM vsp_cp16_immediate_publications WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 ORDER BY created_at DESC LIMIT 500',scope(req));
   return res.set('Cache-Control','no-store').json({ok:true,rows:r.rows});
  }catch{return stageFail(res,503,'publication_immediate','STORAGE_UNAVAILABLE')}
 });
}
module.exports={validate,mount,supported,facebookGrant,sendFacebook,dispatch};

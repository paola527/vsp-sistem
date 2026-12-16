'use strict';
const {randomBytes,createHash}=require('node:crypto');
const {prepare,stamp}=require('./flyer-media');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash=x=>createHash('sha256').update(x).digest('hex');
const base='/api/comunity/landing-creative';
function mountGuestFlyers({app,pool,geminiRouter,authenticate,parse,call}){
 let schema;
 const fail=(res,status,code)=>res.status(status).json({ok:false,code});
 const wrap=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{
  if(!pool)return fail(res,503,'GUEST_STORAGE_UNAVAILABLE');
  schema??=pool.query("CREATE TABLE IF NOT EXISTS vsp_landing_visitors (id text PRIMARY KEY, tenant_id text, brand_id text, claimed boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()); CREATE TABLE IF NOT EXISTS vsp_landing_flyers (visitor_id text NOT NULL REFERENCES vsp_landing_visitors(id), request_id uuid NOT NULL,input_hash text NOT NULL,idea text NOT NULL,aspect_ratio text NOT NULL,state text NOT NULL CHECK(state IN ('pending','ready','failed')),image_url text,motion text,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(visitor_id,request_id)); CREATE INDEX IF NOT EXISTS vsp_landing_flyers_created_idx ON vsp_landing_flyers(created_at); ALTER TABLE vsp_landing_visitors ADD COLUMN IF NOT EXISTS kit jsonb NOT NULL DEFAULT '{}'::jsonb").catch(e=>{schema=null;throw e});
  await schema;await fn(req,res);
 }catch(e){console.warn('[landing-creative]',e.code||'UNAVAILABLE');if(!res.headersSent)fail(res,503,'GUEST_STORAGE_UNAVAILABLE')}};
 const visitor=req=>{const v=String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('vsp_landing_guest='))?.slice('vsp_landing_guest='.length);return /^[a-f0-9]{64}$/.test(v||'')?hash(v):null};
 const sameOrigin=(req,res,next)=>{
  const expected=process.env.RENDER_EXTERNAL_URL||'https://vsp-sistem-bridge-stage.onrender.com';
  if(req.get('origin')!==expected||!req.is('application/json'))return fail(res,403,'ORIGIN_REQUIRED');
  next();
 };
 const tx=async fn=>{const c=await pool.connect();try{await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}};
 const pieces=async(id,c=pool)=>(await c.query('SELECT request_id::text AS id,idea,aspect_ratio AS "aspectRatio",image_url AS "imageUrl",motion FROM vsp_landing_flyers WHERE visitor_id=$1 AND state=\'ready\' ORDER BY created_at,request_id',[id])).rows;
 const view=async(id)=>{const v=(await pool.query('SELECT tenant_id,claimed,kit FROM vsp_landing_visitors WHERE id=$1',[id])).rows[0];if(!v)return {ok:false,code:'VISITOR_REQUIRED'};if(v.claimed)return {ok:true,pieces:[],remaining:0,claimed:true};const items=await pieces(id);const pending=(await pool.query("SELECT count(*)::int AS n FROM vsp_landing_flyers WHERE visitor_id=$1 AND state='pending' AND created_at>now()-interval '3 minutes'",[id])).rows[0].n;return {ok:true,kit:v.kit,pieces:items,remaining:v.tenant_id?0:Math.max(0,3-items.length-pending),claimed:false}};
 app.get(base,wrap(async(req,res)=>{
  let id=visitor(req);
  if(!id||!(await pool.query('SELECT 1 FROM vsp_landing_visitors WHERE id=$1',[id])).rowCount){
   const raw=randomBytes(32).toString('hex');id=hash(raw);
   await pool.query('INSERT INTO vsp_landing_visitors(id) VALUES($1)',[id]);
   res.cookie('vsp_landing_guest',raw,{httpOnly:true,secure:true,sameSite:'lax',path:base,maxAge:365*86400000});
  }
  res.json(await view(id));
 }));
 app.post(base+'/style',sameOrigin,wrap(async(req,res)=>{
  const id=visitor(req),{logo,color,style}=req.body||{};
  if(!id)return fail(res,401,'VISITOR_REQUIRED');
  if(typeof logo!=='string'||typeof color!=='string'||(color&&!/^#[0-9a-f]{6}$/i.test(color))||typeof style!=='string'||style.length>160)return fail(res,400,'INVALID_BRAND_STYLE');
  let clean='';try{if(logo)clean=(await prepare(logo,true)).url}catch{return fail(res,400,'INVALID_BRAND_STYLE')}
  const kit={logo:clean,color,style};
  const r=await pool.query('UPDATE vsp_landing_visitors SET kit=$2 WHERE id=$1 AND tenant_id IS NULL RETURNING kit',[id,JSON.stringify(kit)]);
  if(!r.rowCount)return fail(res,409,'ALREADY_CLAIMED');res.json({ok:true,kit:r.rows[0].kit});
 }));
 app.post(base+'/generate',sameOrigin,wrap(async(req,res)=>{
  const id=visitor(req),b=req.body||{},idea=typeof b.idea==='string'?b.idea.trim():'';
  if(!id)return fail(res,401,'VISITOR_REQUIRED');
  if(!uuid.test(b.requestId||'')||!idea||idea.length>2000||!['1:1','4:5','9:16','16:9'].includes(b.aspectRatio)||(b.parentId!=null&&!uuid.test(b.parentId)))return fail(res,400,'INVALID_FLYER_INPUT');
  let photo;
  try{if(b.photo)photo=(await prepare(b.photo)).url}catch{return fail(res,400,'INVALID_PHOTO')}
  const reserve=await tx(async c=>{
   await c.query("SELECT pg_advisory_xact_lock(hashtext('vsp_landing_daily_budget'))");
   const v=(await c.query('SELECT tenant_id,kit FROM vsp_landing_visitors WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!v)return {status:401,code:'VISITOR_REQUIRED'};
   const kit=v.kit||{};
   const input=hash(JSON.stringify([idea,b.aspectRatio,b.parentId||null,photo||null,...(Object.keys(kit).length?[kit]:[]),...(b.regenerate===true?['regenerate']:[]),...(b.mode?[b.mode]:[])]));
   if(v.tenant_id)return {status:409,code:'ALREADY_CLAIMED'};
   await c.query("UPDATE vsp_landing_flyers SET state='failed' WHERE visitor_id=$1 AND state='pending' AND created_at<=now()-interval '3 minutes'",[id]);
   const prior=(await c.query('SELECT input_hash,state FROM vsp_landing_flyers WHERE visitor_id=$1 AND request_id=$2',[id,b.requestId])).rows[0];
   if(prior){if(prior.input_hash!==input)return {status:409,code:'REQUEST_CONFLICT'};if(prior.state==='ready')return {replay:true};return {status:409,code:prior.state==='pending'?'GENERATION_IN_PROGRESS':'RETRY_NEW_REQUEST'}}
   const count=(await c.query("SELECT count(*)::int AS n,count(*) FILTER (WHERE state='pending')::int AS pending FROM vsp_landing_flyers WHERE visitor_id=$1 AND state IN ('ready','pending')",[id])).rows[0];
   if(count.n>=3)return {status:429,code:'GUEST_QUOTA_EXHAUSTED'};
   if(count.pending)return {status:409,code:'GENERATION_IN_PROGRESS'};
   const daily=(await c.query("SELECT count(*)::int AS n FROM vsp_landing_flyers WHERE created_at>now()-interval '24 hours'")).rows[0].n;
   const cap=Math.max(1,Math.min(300,Number(process.env.VSP_LANDING_DAILY_CAP)||30));
   if(daily>=cap)return {status:429,code:'GUEST_DAILY_LIMIT'};
   let sourceImage;
   if(b.parentId){sourceImage=(await c.query("SELECT image_url FROM vsp_landing_flyers WHERE visitor_id=$1 AND request_id=$2 AND state='ready'",[id,b.parentId])).rows[0]?.image_url;if(!sourceImage)return {status:404,code:'GUEST_PIECE_NOT_FOUND'}}
   await c.query("INSERT INTO vsp_landing_flyers(visitor_id,request_id,input_hash,idea,aspect_ratio,state) VALUES($1,$2,$3,$4,$5,'pending')",[id,b.requestId,input,idea,b.aspectRatio]);
   return {sourceImage,kit};
  });
  if(reserve.status)return fail(res,reserve.status,reserve.code);
  if(reserve.replay)return res.json(await view(id));
  try{
   let img=await geminiRouter.generateFlyerImage({idea,aspectRatio:b.aspectRatio,sourceImage:b.regenerate===true||b.mode==='style_transform'?undefined:reserve.sourceImage,photo,mode:b.mode});
   img=await stamp(img,reserve.kit.logo);
   const url='data:'+img.mimeType+';base64,'+img.base64;
   if(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url)||url.length>12000100)throw Error('INVALID_IMAGE');
   const saved=await pool.query("UPDATE vsp_landing_flyers SET state='ready',image_url=$3 WHERE visitor_id=$1 AND request_id=$2 AND state='pending'",[id,b.requestId,url]);
   if(!saved.rowCount)return fail(res,409,'GENERATION_RESERVATION_EXPIRED');
  }catch(e){await pool.query("UPDATE vsp_landing_flyers SET state='failed' WHERE visitor_id=$1 AND request_id=$2 AND state='pending'",[id,b.requestId]);return fail(res,[400,429,503].includes(e.status)?e.status:502,'IMAGE_GENERATION_FAILED')}
  res.json(await view(id));
 }));
 app.post(base+'/motion',sameOrigin,wrap(async(req,res)=>{
  const id=visitor(req);if(!id||!uuid.test(req.body?.id||''))return fail(res,400,'INVALID_GUEST_PIECE');
  const r=await tx(async c=>{
   const v=(await c.query('SELECT tenant_id FROM vsp_landing_visitors WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!v||v.tenant_id)return null;
   return c.query("UPDATE vsp_landing_flyers SET motion='reveal' WHERE visitor_id=$1 AND request_id=$2 AND state='ready'",[id,req.body.id]);
  });
  if(!r?.rowCount)return fail(res,404,'GUEST_PIECE_NOT_FOUND');res.json({ok:true});
 }));
 app.post(base+'/claim',sameOrigin,authenticate,wrap(async(req,res)=>{
  const id=visitor(req),p=parse(req),tenant=String(req.body?.tenantId||''),brand=String(req.body?.brandId||'');
  const membership=req.vspSession.tenants.find(t=>String(t.id)===tenant&&['owner','admin'].includes(t.role));
  if(!id||p?.source!=='comunity'||!membership||!membership.brands?.some(b=>String(b.id)===brand))return fail(res,403,'GUEST_CLAIM_FORBIDDEN');
  const bound=await tx(async c=>{
   const v=(await c.query('SELECT tenant_id,brand_id,claimed FROM vsp_landing_visitors WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!v||(v.tenant_id&&(v.tenant_id!==tenant||v.brand_id!==brand)))return {status:403};
   if(v.claimed)return {claimed:true};
   if((await c.query("SELECT 1 FROM vsp_landing_flyers WHERE visitor_id=$1 AND state='pending' AND created_at>now()-interval '3 minutes'",[id])).rowCount)return {status:409};
   const items=await pieces(id,c);if(!items.length)return {status:409};
   await c.query('UPDATE vsp_landing_visitors SET tenant_id=$2,brand_id=$3 WHERE id=$1',[id,tenant,brand]);
   return {items};
  });
  if(bound.status)return fail(res,bound.status,'GUEST_CLAIM_UNAVAILABLE');
  if(bound.claimed)return res.json({ok:true,claimed:true});
  for(const item of bound.items){
   const result=await call('comunity',{operation:'flyer_guest_claim',session:p.session,tenantId:tenant,brandId:brand,requestId:item.id,idea:item.idea,aspectRatio:item.aspectRatio,imageUrl:item.imageUrl,motion:item.motion});
   if(result.status!==200||!result.data?.saved)return fail(res,503,'GUEST_CLAIM_RETRY');
  }
  await pool.query('UPDATE vsp_landing_visitors SET claimed=true WHERE id=$1',[id]);
  res.json({ok:true,claimed:true,count:bound.items.length});
 }));
}
module.exports={mountGuestFlyers};

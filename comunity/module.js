'use strict';
const crypto = require('crypto');
const { Pool } = require('pg');
const { OAuth2Client } = require('google-auth-library');
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const google = new OAuth2Client();
const pool = new Pool({connectionString:process.env.DATABASE_URL, max:4, idleTimeoutMillis:15000});
const graphVersion = String(process.env.META_GRAPH_VERSION||'v22.0');
const safe = async (fn,res) => {try {return await fn();} catch(e){console.error('Comunity route error:',e.code||e.message);return res.status(e.code==='23505'?409:500).json({ok:false,error:e.code==='23505'?'Registro duplicado':'Operación no disponible'});}};
const db = (sql,args=[]) => pool.query(sql,args);
function tokenHash(token){return crypto.createHash('sha256').update(token).digest('hex')}
function requireString(value, max=160){const v=String(value||'').trim();if(!v||v.length>max)throw Object.assign(new Error('Invalid input'),{status:400});return v}
function readLimit(v){return Number.isInteger(v) && v>=0 && v<=1000?v:150}
function fail(res,code,message){return res.status(code).json({ok:false,error:message})}
async function auth(req,res,next){
  const raw=/^Bearer\s+(\S+)$/i.exec(req.get('Authorization')||'')?.[1];
  if(!raw)return fail(res,401,'Inicia sesión');
  try{
    let subject=null, email='';
    if(process.env.GOOGLE_CLIENT_ID && raw.split('.').length===3){
      const ticket=await google.verifyIdToken({idToken:raw,audience:process.env.GOOGLE_CLIENT_ID});
      subject=ticket.getPayload()?.sub;email=ticket.getPayload()?.email||'';
    }
    if(!subject){
      const result=await db('SELECT google_sub FROM vsp_api_sessions WHERE token_hash=$1 AND expires_at>now()',[tokenHash(raw)]);
      subject=result.rows[0]?.google_sub;
    }
    if(!subject)return fail(res,401,'Sesión no válida');
    req.comunityUser={sub:subject,email};
    return next();
  }catch{return fail(res,401,'Sesión no válida')}
}
async function membership(req,res,next){
  if(!UUID.test(String(req.params.tenantId||'')))return fail(res,400,'ID de negocio inválido');
  return safe(async()=>{
    const r=await db('SELECT role FROM vsp_memberships WHERE tenant_id=$1 AND google_sub=$2',[req.params.tenantId,req.comunityUser.sub]);
    if(!r.rows.length)return fail(res,403,'Acceso no autorizado al negocio');
    req.tenantRole=r.rows[0].role;next();
  },res);
}
function registerComunity(app){
  app.post('/api/comunity/tenants/:tenantId/frutanovelas/validate',auth,membership,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try {
      const result=await require('./python-validator').validateScript(req.body?.script);
      return res.json({ok:true,tenantId:req.params.tenantId,...result});
    } catch(e) {
      return fail(res,[400,413,422,429,503].includes(e.status)?e.status:503,e.status?e.message:'Validador no disponible');
    }
  });

  app.get('/api/comunity/status',(_req,res)=>res.json({ok:true,service:'comunity-vsp',databaseConfigured:Boolean(process.env.DATABASE_URL),features:{payments:false,ads:false,webhooks:false}}));
  app.post('/api/comunity/register',async(req,res)=>safe(async()=>{
    const name=requireString(req.body?.name,160),email=requireString(req.body?.email,254).toLowerCase();
    const password=String(req.body?.password||'');
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<12||password.length>256)return fail(res,400,'Correo o contraseña inválidos (mínimo 12 caracteres)');
    const subject='local:'+crypto.randomUUID(), salt=crypto.randomBytes(16).toString('hex');
    const hash=crypto.scryptSync(password,salt,64).toString('hex');
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('INSERT INTO vsp_users(google_sub,email,display_name) VALUES($1,$2,$3)',[subject,email,name]);
      await client.query('INSERT INTO vsp_local_credentials(google_sub,password_salt,password_hash) VALUES($1,$2,$3)',[subject,salt,hash]);
      const t=await client.query('INSERT INTO vsp_tenants(name) VALUES($1) RETURNING id',[name]);
      await client.query('INSERT INTO vsp_memberships(tenant_id,google_sub,role) VALUES($1,$2,$3)',[t.rows[0].id,subject,'owner']);
      await client.query('COMMIT');
      return res.status(201).json({ok:true,tenantId:t.rows[0].id,registered:true,loginRequired:true});
    }catch(e){await client.query('ROLLBACK'); if(e.code==='23505')return fail(res,409,'Correo ya registrado');throw e}finally{client.release()}
  },res));
  app.post('/api/comunity/login',async(req,res)=>safe(async()=>{
    const email=String(req.body?.email||'').trim().toLowerCase(),password=String(req.body?.password||'');
    const row=await db('SELECT c.google_sub,c.password_salt,c.password_hash FROM vsp_local_credentials c JOIN vsp_users u ON u.google_sub=c.google_sub WHERE lower(u.email)=$1 LIMIT 1',[email]);
    const salt=row.rows[0]?.password_salt||crypto.randomBytes(16).toString('hex'),hash=row.rows[0]?.password_hash||'0'.repeat(128);
    const calculated=crypto.scryptSync(password,salt,64);
    const expected=Buffer.from(hash,'hex');
    if(expected.length!==calculated.length||!crypto.timingSafeEqual(expected,calculated)||!row.rows.length)return fail(res,401,'Credenciales incorrectas');
    const token=crypto.randomBytes(32).toString('base64url');
    await db("INSERT INTO vsp_api_sessions(token_hash,google_sub,expires_at) VALUES($1,$2,now()+interval '14 days')",[tokenHash(token),row.rows[0].google_sub]);
    const tenants=await db('SELECT t.id,t.name,m.role FROM vsp_tenants t JOIN vsp_memberships m ON m.tenant_id=t.id WHERE m.google_sub=$1',[row.rows[0].google_sub]);
    res.set('Cache-Control','no-store');
    return res.json({ok:true,token,tenants:tenants.rows});
  },res));
  app.post('/api/comunity/logout',auth,async(req,res)=>safe(async()=>{
    const raw=/^Bearer\s+(\S+)$/i.exec(req.get('Authorization')||'')?.[1];
    await db('DELETE FROM vsp_api_sessions WHERE token_hash=$1 AND google_sub=$2',[tokenHash(raw),req.comunityUser.sub]);
    return res.json({ok:true});
  },res));
  app.get('/api/comunity/tenants',auth,async(req,res)=>safe(async()=>{
    const r=await db('SELECT t.id,t.name,t.max_brands,t.credits,m.role FROM vsp_tenants t JOIN vsp_memberships m ON m.tenant_id=t.id WHERE m.google_sub=$1 ORDER BY t.created_at DESC',[req.comunityUser.sub]);
    return res.json({ok:true,tenants:r.rows});
  },res));
  app.get('/api/comunity/tenants/:tenantId/brands',auth,membership,async(req,res)=>safe(async()=>{
    const r=await db('SELECT id,name,created_at FROM vsp_brands WHERE tenant_id=$1 ORDER BY created_at DESC',[req.params.tenantId]);return res.json({ok:true,brands:r.rows});
  },res));
  app.post('/api/comunity/tenants/:tenantId/brands',auth,membership,async(req,res)=>safe(async()=>{
    if(!['owner','admin'].includes(req.tenantRole))return fail(res,403,'Se requiere administración');
    const name=requireString(req.body?.name,160);const client=await pool.connect();
    try{await client.query('BEGIN');
      const t=await client.query('SELECT max_brands FROM vsp_tenants WHERE id=$1 FOR UPDATE',[req.params.tenantId]);
      const count=await client.query('SELECT count(*)::int AS count FROM vsp_brands WHERE tenant_id=$1',[req.params.tenantId]);
      if(!t.rows.length||count.rows[0].count>=t.rows[0].max_brands){await client.query('ROLLBACK');return fail(res,409,'Límite del plan alcanzado')}
      const b=await client.query('INSERT INTO vsp_brands(tenant_id,name) VALUES($1,$2) RETURNING id,name',[req.params.tenantId,name]);
      await client.query('COMMIT');return res.status(201).json({ok:true,brand:b.rows[0]});
    }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
  },res));
  app.get('/api/comunity/tenants/:tenantId/pages',auth,membership,async(req,res)=>safe(async()=>{
    const r=await db('SELECT p.fb_page_id,p.brand_id,p.page_name,p.created_at FROM vsp_meta_pages p WHERE p.tenant_id=$1 ORDER BY p.created_at DESC',[req.params.tenantId]);
    return res.json({ok:true,pages:r.rows});
  },res));
  app.get('/api/comunity/tenants/:tenantId/creations',auth,membership,async(req,res)=>safe(async()=>{
    const r=await db('SELECT id,brand_id,fb_page_id,idea,image_url,video_url,fb_caption,fb_status,cloned_from,created_at FROM vsp_creations WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 100',[req.params.tenantId]);
    return res.json({ok:true,creations:r.rows});
  },res));
  app.post('/api/comunity/tenants/:tenantId/creations/:creationId/clone',auth,membership,async(req,res)=>safe(async()=>{
    if(!UUID.test(req.params.creationId))return fail(res,400,'ID de creación inválido');
    const r=await db(`INSERT INTO vsp_creations(tenant_id,brand_id,fb_page_id,idea,image_url,video_url,fb_caption,aspect_ratio,fb_status,cloned_from,ai_generated)
      SELECT tenant_id,brand_id,fb_page_id,idea,image_url,video_url,fb_caption,aspect_ratio,'draft',id,false
      FROM vsp_creations WHERE tenant_id=$1 AND id=$2 RETURNING id,cloned_from,fb_status`,[req.params.tenantId,req.params.creationId]);
    if(!r.rows.length)return fail(res,404,'Creación no encontrada');return res.status(201).json({ok:true,creation:r.rows[0],creditsUsed:0});
  },res));
  app.get('/api/comunity/tenants/:tenantId/page-agents/:pageId',auth,membership,async(req,res)=>safe(async()=>{
    const r=await db('SELECT * FROM vsp_page_agents WHERE tenant_id=$1 AND fb_page_id=$2',[req.params.tenantId,req.params.pageId]);
    if(!r.rows.length)return fail(res,404,'Página sin agente');return res.json({ok:true,agent:r.rows[0]});
  },res));
  app.put('/api/comunity/tenants/:tenantId/page-agents/:pageId',auth,membership,async(req,res)=>safe(async()=>{
    if(!['owner','admin'].includes(req.tenantRole))return fail(res,403,'Se requiere administración');
    const b=req.body||{};
    const cfg={profile:String(b.businessProfile||'').slice(0,8000),catalog:String(b.catalogAndPrices||'').slice(0,16000),faq:String(b.faqAndRules||'').slice(0,8000),whatsapp:String(b.whatsappHandoff||'').slice(0,250),tone:String(b.tone||'amable y directo').slice(0,120),limit:readLimit(b.dailyReplyLimit)};
    const r=await db(`INSERT INTO vsp_page_agents(tenant_id,fb_page_id,is_active,reply_comments,reply_messenger,business_profile,catalog_and_prices,faq_and_rules,whatsapp_handoff,tone,daily_reply_limit)
      SELECT tenant_id,fb_page_id,false,false,false,$3,$4,$5,$6,$7,$8 FROM vsp_meta_pages WHERE tenant_id=$1 AND fb_page_id=$2
      ON CONFLICT (tenant_id,fb_page_id) DO UPDATE SET business_profile=excluded.business_profile,catalog_and_prices=excluded.catalog_and_prices,faq_and_rules=excluded.faq_and_rules,whatsapp_handoff=excluded.whatsapp_handoff,tone=excluded.tone,daily_reply_limit=excluded.daily_reply_limit,updated_at=now()
      RETURNING tenant_id,fb_page_id,is_active,reply_comments,reply_messenger,updated_at`,[req.params.tenantId,req.params.pageId,cfg.profile,cfg.catalog,cfg.faq,cfg.whatsapp,cfg.tone,cfg.limit]);
    if(!r.rows.length)return fail(res,404,'Primero conecta una página autorizada');return res.json({ok:true,agent:r.rows[0],automaticRepliesEnabled:false});
  },res));
  app.post('/api/comunity/tenants/:tenantId/page-agents/:pageId/simulate',auth,membership,async(req,res)=>safe(async()=>{
    const msg=requireString(req.body?.message,2000);
    const a=await db('SELECT business_profile,catalog_and_prices,faq_and_rules,tone,whatsapp_handoff FROM vsp_page_agents WHERE tenant_id=$1 AND fb_page_id=$2',[req.params.tenantId,req.params.pageId]);
    if(!a.rows.length)return fail(res,404,'Configura primero el agente');
    // No paid inference without an explicit budget and generation enablement.
    return res.json({ok:true,simulation:true,requiresGenerationAuthorization:true,prompt:{context:a.rows[0],message:msg},response:null});
  },res));
  app.get('/api/comunity/tenants/:tenantId/meta-health',auth,membership,async(req,res)=>safe(async()=>{
    const r=await db('SELECT fb_page_id,page_name,encrypted_page_token FROM vsp_meta_pages WHERE tenant_id=$1',[req.params.tenantId]);
    const pages=r.rows.map(p=>({fbPageId:p.fb_page_id,name:p.page_name,connected:Boolean(p.encrypted_page_token),liveTokenCheck:'pending'}));
    return res.json({ok:true,pages});
  },res));
  app.post('/api/comunity/tenants/:tenantId/ads/create-paused',auth,membership,(_req,res)=>fail(res,503,'Publicidad Meta deshabilitada: requiere validación de cuenta y permisos; no se crearon anuncios ni cargos'));

  // Live credentials and payments are intentionally not exposed by these routes.
  app.get('/api/comunity/super-admin/tenants', auth, async(req,res)=>safe(async()=>{
    const adminSub=String(process.env.COMUNITY_SUPER_ADMIN_GOOGLE_SUB||'');
    if(!adminSub || req.comunityUser.sub!==adminSub)return fail(res,403,'Acceso exclusivo de Súper Admin');
    const result=await db(`SELECT t.id,t.name,t.max_brands,t.credits,t.created_at,
      (SELECT count(*)::int FROM vsp_brands b WHERE b.tenant_id=t.id) AS brand_count,
      (SELECT count(*)::int FROM vsp_creations c WHERE c.tenant_id=t.id) AS creations,
      (SELECT count(*)::int FROM vsp_agent_reply_logs a WHERE a.tenant_id=t.id AND a.delivery_status='sent') AS agent_replies
      FROM vsp_tenants t ORDER BY t.created_at DESC LIMIT 250`);
    return res.json({ok:true,tenants:result.rows});
  },res));
  app.post('/api/comunity/super-admin/tenants/:tenantId/adjust',auth,async(req,res)=>safe(async()=>{
    const adminSub=String(process.env.COMUNITY_SUPER_ADMIN_GOOGLE_SUB||'');
    if(!adminSub || req.comunityUser.sub!==adminSub)return fail(res,403,'Acceso exclusivo de Súper Admin');
    if(!UUID.test(String(req.params.tenantId||'')))return fail(res,400,'ID de negocio inválido');
    const maxBrands=req.body?.maxBrands===undefined?null:Number(req.body.maxBrands);
    const addCredits=Number(req.body?.addCredits??0);
    const reason=String(req.body?.reason||'').trim();
    if((maxBrands!==null&&![1,2,3,10].includes(maxBrands))||!Number.isInteger(addCredits)||Math.abs(addCredits)>10000||reason.length<10||reason.length>500)return fail(res,400,'Plan, créditos o motivo inválidos');
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const existing=await client.query('SELECT id,credits,max_brands FROM vsp_tenants WHERE id=$1 FOR UPDATE',[req.params.tenantId]);
      if(!existing.rows.length){await client.query('ROLLBACK');return fail(res,404,'Negocio inexistente')}
      if(existing.rows[0].credits+addCredits<0){await client.query('ROLLBACK');return fail(res,409,'Créditos insuficientes')}
      const changed=await client.query('UPDATE vsp_tenants SET max_brands=COALESCE($2,max_brands),credits=credits+$3 WHERE id=$1 RETURNING id,name,max_brands,credits',[req.params.tenantId,maxBrands,addCredits]);
      await client.query(`INSERT INTO vsp_admin_audit(admin_google_sub,tenant_id,old_credits,new_credits,old_max_brands,new_max_brands,reason)
       VALUES($1,$2,$3,$4,$5,$6,$7)`,[adminSub,req.params.tenantId,existing.rows[0].credits,changed.rows[0].credits,existing.rows[0].max_brands,changed.rows[0].max_brands,reason]);
      await client.query('COMMIT');return res.json({ok:true,tenant:changed.rows[0]});
    }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
  },res));

  app.get('/api/comunity/webhooks/meta', (req,res)=> {
    if(process.env.META_VERIFY_TOKEN && req.query['hub.verify_token']===process.env.META_VERIFY_TOKEN && req.query['hub.mode']==='subscribe')return res.status(200).send(String(req.query['hub.challenge']||''));
    return fail(res,403,'Verificación Meta no configurada');
  });
  app.post('/api/comunity/webhooks/meta',(_req,res)=>fail(res,503,'Webhooks deshabilitados hasta validar firma y deduplicación'));
}
module.exports={registerComunity, tokenHash, UUID};

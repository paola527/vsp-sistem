'use strict';
const crypto = require('node:crypto');
const {invalid} = require('./providers');
const PLAN_LIMITS=Object.freeze({starter:{maxBots:2,maxRatePerMin:20,label:'Plan Arranque'},business:{maxBots:5,maxRatePerMin:60,label:'Plan Negocio'},pro:{maxBots:20,maxRatePerMin:200,label:'Plan Pro'}});
// Adjuntos por bot: la extensión decide el tipo; nada de HTML ni SVG.
const FILE_KINDS=Object.freeze({
  foto:{jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',heic:'image/heic',heif:'image/heif'},
  documento:{pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',txt:'text/plain',csv:'text/csv'},
  voz:{m4a:'audio/mp4',mp3:'audio/mpeg',aac:'audio/aac',ogg:'audio/ogg',opus:'audio/ogg',wav:'audio/wav',webm:'audio/webm',mp4:'audio/mp4'},
  video:{mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm'}
});
const FILE_LIMITS=Object.freeze({bytes:10*1024*1024,perBot:20,tenantBytes:200*1024*1024});
const TECH_LIMIT={maxBots:1000,maxRatePerMin:500,label:'Capacidad técnica (sin plan local asignado)'};

function createVault(rawKey) {
  if (typeof rawKey!=='string'||! /^[0-9a-f]{64}$/i.test(rawKey)) return null;
  const key=Buffer.from(rawKey,'hex');
  const aad=(tenant,platform,id)=>Buffer.from(JSON.stringify(['granja-v1',tenant,platform,id]));
  return {
    seal(grant,tenant,platform,id) {
      const iv=crypto.randomBytes(12);
      const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
      cipher.setAAD(aad(tenant,platform,id));
      const payload=Buffer.concat([cipher.update(JSON.stringify(grant),'utf8'),cipher.final()]);
      return [iv,cipher.getAuthTag(),payload].map(b=>b.toString('base64url')).join('.');
    },
    open(raw,tenant,platform,id) {
      try {
        const parts=raw.split('.');if(parts.length!==3)throw Error();
        const [iv,tag,payload]=parts.map(x=>Buffer.from(x,'base64url'));
        const d=crypto.createDecipheriv('aes-256-gcm',key,iv);d.setAAD(aad(tenant,platform,id));d.setAuthTag(tag);
        const g=JSON.parse(Buffer.concat([d.update(payload),d.final()]).toString('utf8'));
        if(typeof g.accessToken!=='string'||!g.accessToken)throw Error();
        return g;
      }catch{throw invalid('CREDENCIAL_NO_VERIFICABLE');}
    }
  };
}

function createStore(pool,vault) {
  let init;
  const ready=()=> {
    if(!pool)throw invalid('BASE_NO_CONFIGURADA');
    if(!init)init=(async()=>{
      await pool.query(`CREATE TABLE IF NOT EXISTS vsp_granja_links_v1 (
        tenant_id TEXT NOT NULL, platform TEXT NOT NULL, account_id TEXT NOT NULL,
        account_name TEXT NOT NULL, credential_encrypted TEXT NOT NULL, expires_at BIGINT,
        validity TEXT NOT NULL, verified_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY(tenant_id,platform,account_id), UNIQUE(platform,account_id))`);
      await pool.query(`CREATE TABLE IF NOT EXISTS vsp_granja_bots_v1 (
        tenant_id TEXT NOT NULL, bot_id UUID NOT NULL, data JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,bot_id))`);
      await pool.query(`CREATE TABLE IF NOT EXISTS vsp_granja_files_v1 (
        tenant_id TEXT NOT NULL, file_id UUID NOT NULL, bot_id UUID NOT NULL, kind TEXT NOT NULL,
        name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,file_id))`);
      await pool.query(`CREATE TABLE IF NOT EXISTS vsp_granja_plans_v1 (tenant_id TEXT PRIMARY KEY, plan TEXT, active BOOLEAN NOT NULL DEFAULT true)`);
    })().catch(e=>{init=null;throw e;});
    return init;
  };
  const publicLink=r=>({platform:r.platform,accountId:r.account_id,name:r.account_name,
    expiresAt:r.expires_at===null?null:Number(r.expires_at),
    validity:r.validity,verifiedAt:new Date(r.verified_at).toISOString()});
  async function planFor(tenant,client=pool){
    const q=await client.query('SELECT plan,active FROM vsp_granja_plans_v1 WHERE tenant_id=$1',[tenant]);
    const row=q.rows[0];return {tenant:{tenantId:tenant,plan:row?.plan||null,active:row?.active??true},limits:PLAN_LIMITS[row?.plan]||TECH_LIMIT};
  }
  const publicFile=r=>({id:r.file_id,botId:r.bot_id,kind:r.kind,name:r.name,size:Number(r.size)});
  function keyRequired(){if(!vault)throw invalid('CIFRADO_NO_CONFIGURADO');}
  return {
    async health(){if(!pool)return false;try{await pool.query('SELECT 1');return true;}catch{return false;}},
    async listLinks(tenant){await ready();const q=await pool.query('SELECT platform,account_id,account_name,expires_at,validity,verified_at FROM vsp_granja_links_v1 WHERE tenant_id=$1 ORDER BY platform,account_name',[tenant]);return q.rows.map(publicLink);},
    async getLink(tenant,platform,id){await ready();const q=await pool.query('SELECT * FROM vsp_granja_links_v1 WHERE tenant_id=$1 AND platform=$2 AND account_id=$3',[tenant,platform,id]);return q.rows[0]?publicLink(q.rows[0]):null;},
    async grant(tenant,platform,id){keyRequired();await ready();const q=await pool.query('SELECT credential_encrypted FROM vsp_granja_links_v1 WHERE tenant_id=$1 AND platform=$2 AND account_id=$3',[tenant,platform,id]);if(!q.rows.length||!q.rows[0].credential_encrypted)throw invalid('CUENTA_NO_ENLAZADA');return vault.open(q.rows[0].credential_encrypted,tenant,platform,id);},
    async saveLink(tenant,platform,a,g){
      keyRequired();await ready();
      const encrypted=vault.seal(g,tenant,platform,a.accountId);
      try{
        const q=await pool.query(`INSERT INTO vsp_granja_links_v1(tenant_id,platform,account_id,account_name,credential_encrypted,expires_at,validity,verified_at)
        VALUES($1,$2,$3,$4,$5,$6,'identity_verified',now())
        ON CONFLICT(tenant_id,platform,account_id) DO UPDATE SET account_name=EXCLUDED.account_name,credential_encrypted=EXCLUDED.credential_encrypted,
        expires_at=EXCLUDED.expires_at,validity='identity_verified',verified_at=now() RETURNING *`,[tenant,platform,a.accountId,a.name,encrypted,g.expiresAt??null]);
        return publicLink(q.rows[0]);
      }catch(e){if(e.code==='23505')throw invalid('CUENTA_EN_OTRO_NEGOCIO');throw e;}
    },
    async updateGrant(tenant,platform,id,g){
      keyRequired();await ready();
      const q=await pool.query('UPDATE vsp_granja_links_v1 SET credential_encrypted=$4,expires_at=$5 WHERE tenant_id=$1 AND platform=$2 AND account_id=$3 RETURNING account_id',[tenant,platform,id,vault.seal(g,tenant,platform,id),g.expiresAt??null]);
      if(!q.rows.length)throw invalid('CUENTA_NO_ENLAZADA');
    },
    async invalidate(tenant,platform,id,validity,disconnect=false){await ready();const c=await pool.connect();try{
      await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['granja-bots:'+tenant]);
      const changed=await c.query("UPDATE vsp_granja_links_v1 SET validity=$4, credential_encrypted=CASE WHEN $5 THEN '' ELSE credential_encrypted END, expires_at=CASE WHEN $5 THEN NULL ELSE expires_at END WHERE tenant_id=$1 AND platform=$2 AND account_id=$3 RETURNING account_id",[tenant,platform,id,validity,disconnect]);
      const label={facebook:'Facebook Page',instagram:'Instagram',whatsapp:'WhatsApp Business',tiktok:'TikTok',youtube:'YouTube',telegram:'Telegram'}[platform];
      await c.query("UPDATE vsp_granja_bots_v1 SET data=data || $4::jsonb WHERE tenant_id=$1 AND data->>'platform'=$2 AND data->>'accountId'=$3",[tenant,label,id,JSON.stringify({status:'paused',lastResult:'Cuenta requiere revalidación; sin ejecución externa.'})]);
      await c.query('COMMIT');return changed.rowCount===1;
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}},
    async getPlan(tenant){await ready();const p=await planFor(tenant);const q=await pool.query('SELECT count(*)::int AS total FROM vsp_granja_bots_v1 WHERE tenant_id=$1',[tenant]);return {...p,usedBots:q.rows[0].total};},
    async setPlan(tenant,plan,active){await ready();const c=await pool.connect();try{
      await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['granja-bots:'+tenant]);
      const current=await planFor(tenant,c);
      const p=plan===undefined?current.tenant.plan:plan,a=active===undefined?current.tenant.active:active;
      if(p!==null&&!Object.hasOwn(PLAN_LIMITS,p)||typeof a!=='boolean')throw invalid('DATOS_INVALIDOS');
      const limits=PLAN_LIMITS[p]||TECH_LIMIT;
      const bots=(await c.query('SELECT data FROM vsp_granja_bots_v1 WHERE tenant_id=$1',[tenant])).rows;
      if(a&&(bots.length>limits.maxBots||bots.some(r=>r.data.rateLimitPerMin>limits.maxRatePerMin)))throw invalid('CAPACIDAD_AGOTADA');
      await c.query('INSERT INTO vsp_granja_plans_v1(tenant_id,plan,active) VALUES($1,$2,$3) ON CONFLICT(tenant_id) DO UPDATE SET plan=EXCLUDED.plan,active=EXCLUDED.active',[tenant,p,a]);
      if(!a)await c.query('UPDATE vsp_granja_bots_v1 SET data=data || $2::jsonb WHERE tenant_id=$1',[tenant,JSON.stringify({status:'paused'})]);
      await c.query('COMMIT');return {tenant:{tenantId:tenant,plan:p,active:a},limits,usedBots:bots.length};
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}},
    async listBots(tenant){await ready();const q=await pool.query('SELECT data FROM vsp_granja_bots_v1 WHERE tenant_id=$1 ORDER BY created_at DESC',[tenant]);return q.rows.map(r=>r.data);},
    async getBot(tenant,id){await ready();const q=await pool.query('SELECT data FROM vsp_granja_bots_v1 WHERE tenant_id=$1 AND bot_id=$2',[tenant,id]);return q.rows[0]?.data||null;},
    async createBot(tenant,bot){await ready();const c=await pool.connect();try{
      await c.query('BEGIN');
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['granja-bots:'+tenant]);
      const q=await c.query('SELECT count(*)::int AS total FROM vsp_granja_bots_v1 WHERE tenant_id=$1',[tenant]);
      const plan=await planFor(tenant,c);
      if(!plan.tenant.active)throw invalid('PLAN_INACTIVO');
      if(q.rows[0].total>=plan.limits.maxBots||bot.rateLimitPerMin>plan.limits.maxRatePerMin)throw invalid('CAPACIDAD_AGOTADA');
      await c.query('INSERT INTO vsp_granja_bots_v1(tenant_id,bot_id,data) VALUES($1,$2,$3::jsonb)',[tenant,bot.id,JSON.stringify(bot)]);
      await c.query('COMMIT');return bot;
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}},
    async updateBot(tenant,id,patch){await ready();const c=await pool.connect();try{
      await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['granja-bots:'+tenant]);
      const plan=await planFor(tenant,c);if(patch.status==='running'&&!plan.tenant.active)throw invalid('PLAN_INACTIVO');
      if(patch.rateLimitPerMin!==undefined&&patch.rateLimitPerMin>plan.limits.maxRatePerMin)throw invalid('CAPACIDAD_AGOTADA');
      const q=await c.query('UPDATE vsp_granja_bots_v1 SET data=data || $3::jsonb WHERE tenant_id=$1 AND bot_id=$2 RETURNING data',[tenant,id,JSON.stringify(patch)]);
      await c.query('COMMIT');return q.rows[0]?.data||null;
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}},
    async removeBot(tenant,id){await ready();const q=await pool.query('DELETE FROM vsp_granja_bots_v1 WHERE tenant_id=$1 AND bot_id=$2 RETURNING bot_id',[tenant,id]);if(q.rowCount===1)await pool.query('DELETE FROM vsp_granja_files_v1 WHERE tenant_id=$1 AND bot_id=$2',[tenant,id]);return q.rowCount===1;},
    async listFiles(tenant){await ready();const q=await pool.query('SELECT file_id,bot_id,kind,name,size FROM vsp_granja_files_v1 WHERE tenant_id=$1 ORDER BY created_at',[tenant]);return q.rows.map(publicFile);},
    async addFile(tenant,botId,f){await ready();const c=await pool.connect();try{
      await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['granja-bots:'+tenant]);
      const bot=await c.query('SELECT 1 FROM vsp_granja_bots_v1 WHERE tenant_id=$1 AND bot_id=$2',[tenant,botId]);
      if(!bot.rows.length)throw invalid('BOT_NO_ENCONTRADO');
      const use=(await c.query('SELECT count(*) FILTER (WHERE bot_id=$2)::int AS files, coalesce(sum(size),0)::bigint AS bytes FROM vsp_granja_files_v1 WHERE tenant_id=$1',[tenant,botId])).rows[0];
      if(use.files>=FILE_LIMITS.perBot||Number(use.bytes)+f.data.length>FILE_LIMITS.tenantBytes)throw invalid('ARCHIVOS_LLENOS');
      const q=await c.query('INSERT INTO vsp_granja_files_v1(tenant_id,file_id,bot_id,kind,name,mime,size,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING file_id,bot_id,kind,name,size',[tenant,f.id,botId,f.kind,f.name,f.mime,f.data.length,f.data]);
      await c.query('COMMIT');return publicFile(q.rows[0]);
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}},
    async getFile(tenant,botId,id){await ready();const q=await pool.query('SELECT name,mime,data FROM vsp_granja_files_v1 WHERE tenant_id=$1 AND bot_id=$2 AND file_id=$3',[tenant,botId,id]);return q.rows[0]?{name:q.rows[0].name,mime:q.rows[0].mime,data:Buffer.from(q.rows[0].data)}:null;},
    async removeFile(tenant,botId,id){await ready();const q=await pool.query('DELETE FROM vsp_granja_files_v1 WHERE tenant_id=$1 AND bot_id=$2 AND file_id=$3 RETURNING file_id',[tenant,botId,id]);return q.rowCount===1;}
  };
}
module.exports={createStore,createVault,FILE_KINDS,FILE_LIMITS};

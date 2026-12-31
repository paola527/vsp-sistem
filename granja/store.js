'use strict';
const crypto = require('node:crypto');
const {invalid} = require('./providers');
const O=require('./operations');
const PLAN_LIMITS=Object.freeze({starter:{maxBots:2,maxRatePerMin:20,label:'Plan Arranque'},business:{maxBots:5,maxRatePerMin:60,label:'Plan Negocio'},pro:{maxBots:20,maxRatePerMin:200,label:'Plan Pro'}});
const TECH_LIMIT={maxBots:1000,maxRatePerMin:500,label:'Capacidad técnica (sin plan local asignado)'};

function createVault(rawKey) {
  if (typeof rawKey!=='string'||! /^[0-9a-f]{64}$/i.test(rawKey)) return null;
  const key=Buffer.from(rawKey,'hex');
  const aad=(tenant,platform,id)=>Buffer.from(JSON.stringify(['granja-v1',tenant,platform,id]));
  const fileAAD=(tenant,bot,id)=>Buffer.from(JSON.stringify(['granja-files-v1',tenant,bot,id]));
  return {
    sealFile(bytes,tenant,bot,id){
      const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
      cipher.setAAD(fileAAD(tenant,bot,id));
      const body=Buffer.concat([cipher.update(bytes),cipher.final()]);
      return Buffer.concat([iv,cipher.getAuthTag(),body]);
    },
    openFile(bytes,tenant,bot,id){
      try{
        const data=Buffer.from(bytes),d=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
        d.setAAD(fileAAD(tenant,bot,id));d.setAuthTag(data.subarray(12,28));
        return Buffer.concat([d.update(data.subarray(28)),d.final()]);
      }catch{throw invalid('CREDENCIAL_NO_VERIFICABLE');}
    },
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
      await pool.query(`CREATE TABLE IF NOT EXISTS vsp_granja_plans_v1 (tenant_id TEXT PRIMARY KEY, plan TEXT, active BOOLEAN NOT NULL DEFAULT true)`);
      await pool.query(`CREATE TABLE IF NOT EXISTS vsp_granja_files_v1 (
        tenant_id TEXT NOT NULL, bot_id UUID NOT NULL, file_id UUID NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
        mime TEXT NOT NULL, size_bytes INTEGER NOT NULL CHECK(size_bytes>0), encrypted BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY(tenant_id,bot_id,file_id),
        FOREIGN KEY(tenant_id,bot_id) REFERENCES vsp_granja_bots_v1(tenant_id,bot_id) ON DELETE CASCADE)`);
      await pool.query(`CREATE TABLE IF NOT EXISTS vsp_granja_calendar_v1 (
        tenant_id TEXT NOT NULL, action_id UUID NOT NULL, bot_id UUID NOT NULL, bot_name TEXT NOT NULL,
        platform TEXT NOT NULL, account_id TEXT NOT NULL, page_name TEXT NOT NULL,
        action TEXT NOT NULL, instructions TEXT NOT NULL, scheduled_at TIMESTAMPTZ NOT NULL, attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
        status TEXT NOT NULL DEFAULT 'programada' CHECK(status IN ('programada','completada','cancelada')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY(tenant_id,action_id))`);
      await pool.query('CREATE INDEX IF NOT EXISTS vsp_granja_calendar_month_idx ON vsp_granja_calendar_v1(tenant_id,scheduled_at)');
      // Cambios aditivos: las acciones anteriores conservan su identidad y estado.
      await pool.query('ALTER TABLE vsp_granja_calendar_v1 ADD COLUMN IF NOT EXISTS batch_id UUID');
      await pool.query('ALTER TABLE vsp_granja_calendar_v1 ADD COLUMN IF NOT EXISTS batch_size INTEGER NOT NULL DEFAULT 1');
      await pool.query('ALTER TABLE vsp_granja_calendar_v1 ADD COLUMN IF NOT EXISTS batch_hash TEXT');
      await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS vsp_granja_calendar_batch_idx ON vsp_granja_calendar_v1(tenant_id,batch_id,bot_id) WHERE batch_id IS NOT NULL');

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
  function keyRequired(){if(!vault)throw invalid('CIFRADO_NO_CONFIGURADO');}
  const filePublic=r=>({id:r.file_id,name:r.name,kind:r.kind,mime:r.mime,size:r.size_bytes,createdAt:new Date(r.created_at).toISOString()});
  async function insertFiles(c,tenant,bot,files){
    if(!files.length)return;
    keyRequired();
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['granja-files-global']);
    const count=(await c.query('SELECT count(*)::int AS n FROM vsp_granja_files_v1 WHERE tenant_id=$1 AND bot_id=$2',[tenant,bot])).rows[0].n;
    const size=files.reduce((n,f)=>n+f.size,0);
    const sums=(await c.query('SELECT COALESCE(sum(size_bytes),0) AS global, COALESCE(sum(size_bytes) FILTER (WHERE tenant_id=$1),0) AS tenant FROM vsp_granja_files_v1',[tenant])).rows[0];
    if(count+files.length>O.MAX_BOT_FILES||Number(sums.tenant)+size>O.MAX_TENANT_BYTES||Number(sums.global)+size>O.MAX_GLOBAL_BYTES)throw invalid('ARCHIVO_LIMITE');
    for(const f of files){
      const id=crypto.randomUUID();
      await c.query('INSERT INTO vsp_granja_files_v1(tenant_id,bot_id,file_id,name,kind,mime,size_bytes,encrypted) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[tenant,bot,id,f.name,f.kind,f.mime,f.size,vault.sealFile(f.bytes,tenant,bot,id)]);
    }
  }
  const actionPublic=r=>{
    const scheduledAt=new Date(r.scheduled_at).toISOString();
    return {id:r.action_id,botId:r.bot_id,botName:r.bot_name,platform:r.platform,accountId:r.account_id,pageName:r.page_name,action:r.action,instructions:r.instructions,scheduledAt,...O.localParts(scheduledAt),
      attachments:r.attachments||[],batchId:r.batch_id||null,batchSize:r.batch_size||1,status:r.status==='programada'&&Date.parse(scheduledAt)<=Date.now()?'pendiente':r.status,updatedAt:new Date(r.updated_at).toISOString()};
  };
  async function calendarFiles(c,tenant,bot,ids=[]){
    const out=[];
    for(const id of ids){
      const q=await c.query('SELECT file_id,name,kind,mime,size_bytes,created_at FROM vsp_granja_files_v1 WHERE tenant_id=$1 AND bot_id=$2 AND file_id=$3',[tenant,bot,id]);
      if(!q.rows.length)throw invalid('ARCHIVO_NO_ENCONTRADO');
      out.push({...filePublic(q.rows[0]),botId:bot});
    }
    return out;
  }
  async function calendarTarget(c,tenant,botId){
    const bot=(await c.query('SELECT data FROM vsp_granja_bots_v1 WHERE tenant_id=$1 AND bot_id=$2',[tenant,botId])).rows[0]?.data;
    if(!bot)throw invalid('BOT_NO_ENCONTRADO');
    const platform={'Facebook Page':'facebook','Instagram':'instagram','WhatsApp Business':'whatsapp','TikTok':'tiktok','YouTube':'youtube','Telegram':'telegram'}[bot.platform];
    const page=(await c.query('SELECT account_name,expires_at,validity FROM vsp_granja_links_v1 WHERE tenant_id=$1 AND platform=$2 AND account_id=$3',[tenant,platform||'',bot.accountId||''])).rows[0];
    if(!page||page.validity!=='identity_verified'||(page.expires_at!==null&&Number(page.expires_at)<=Date.now()))throw invalid('CUENTA_NO_VERIFICADA');
    return {botName:bot.name,platform:bot.platform,accountId:bot.accountId,pageName:page.account_name};
  }
  async function locked(tenant,fn){
    await ready();const c=await pool.connect();
    try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['granja-bots:'+tenant]);const value=await fn(c);await c.query('COMMIT');return value;}
    catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
  }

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
      const changed=await c.query("UPDATE vsp_granja_links_v1 SET validity=CASE WHEN $4='unconfirmed' AND validity IN ('revoked_or_expired','disconnected') THEN validity ELSE $4 END, credential_encrypted=CASE WHEN $5 THEN '' ELSE credential_encrypted END, expires_at=CASE WHEN $5 THEN NULL ELSE expires_at END WHERE tenant_id=$1 AND platform=$2 AND account_id=$3 RETURNING account_id",[tenant,platform,id,validity,disconnect]);
      const label={facebook:'Facebook Page',instagram:'Instagram',whatsapp:'WhatsApp Business',tiktok:'TikTok',youtube:'YouTube',telegram:'Telegram'}[platform];
      // Un fallo temporal bloquea la verificación, no cambia la preferencia de habilitación.
      const patch=validity==='unconfirmed'
        ? {lastResult:'Verificación temporalmente no disponible; sin ejecución externa.'}
        : {status:'paused',lastResult:'Cuenta requiere revalidación; sin ejecución externa.'};
      await c.query("UPDATE vsp_granja_bots_v1 SET data=data || $4::jsonb WHERE tenant_id=$1 AND data->>'platform'=$2 AND data->>'accountId'=$3",[tenant,label,id,JSON.stringify(patch)]);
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
    async createBot(tenant,bot,files=[]){await ready();const c=await pool.connect();try{
      await c.query('BEGIN');
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['granja-bots:'+tenant]);
      const q=await c.query('SELECT count(*)::int AS total FROM vsp_granja_bots_v1 WHERE tenant_id=$1',[tenant]);
      const plan=await planFor(tenant,c);
      if(!plan.tenant.active)throw invalid('PLAN_INACTIVO');
      if(q.rows[0].total>=plan.limits.maxBots||bot.rateLimitPerMin>plan.limits.maxRatePerMin)throw invalid('CAPACIDAD_AGOTADA');
      await c.query('INSERT INTO vsp_granja_bots_v1(tenant_id,bot_id,data) VALUES($1,$2,$3::jsonb)',[tenant,bot.id,JSON.stringify(bot)]);
      await insertFiles(c,tenant,bot.id,files);
      await c.query('COMMIT');return bot;
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}},
    async updateBot(tenant,id,patch,files=[]){await ready();const c=await pool.connect();try{
      await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['granja-bots:'+tenant]);
      const plan=await planFor(tenant,c);if(patch.status==='running'&&!plan.tenant.active)throw invalid('PLAN_INACTIVO');
      if(patch.rateLimitPerMin!==undefined&&patch.rateLimitPerMin>plan.limits.maxRatePerMin)throw invalid('CAPACIDAD_AGOTADA');
      const q=await c.query('UPDATE vsp_granja_bots_v1 SET data=data || $3::jsonb WHERE tenant_id=$1 AND bot_id=$2 RETURNING data',[tenant,id,JSON.stringify(patch)]);
      if(q.rows.length)await insertFiles(c,tenant,id,files);
      await c.query('COMMIT');return q.rows[0]?.data||null;
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}},
    async listFiles(tenant,bot){
      await ready();const q=await pool.query('SELECT file_id,name,kind,mime,size_bytes,created_at FROM vsp_granja_files_v1 WHERE tenant_id=$1 AND bot_id=$2 ORDER BY created_at,file_id',[tenant,bot]);
      return q.rows.map(filePublic);
    },
    async getFile(tenant,bot,id){
      keyRequired();await ready();const q=await pool.query('SELECT * FROM vsp_granja_files_v1 WHERE tenant_id=$1 AND bot_id=$2 AND file_id=$3',[tenant,bot,id]);
      const r=q.rows[0];if(!r)throw invalid('ARCHIVO_NO_ENCONTRADO');
      return {...filePublic(r),bytes:vault.openFile(r.encrypted,tenant,bot,id)};
    },
    async removeFile(tenant,bot,id){
      return locked(tenant,async c=>{
        const q=await c.query("SELECT 1 FROM vsp_granja_calendar_v1 WHERE tenant_id=$1 AND status='programada' AND attachments @> $2::jsonb LIMIT 1",[tenant,JSON.stringify([{id}])]);
        if(q.rows.length)throw invalid('ARCHIVO_PROGRAMADO');
        return (await c.query('DELETE FROM vsp_granja_files_v1 WHERE tenant_id=$1 AND bot_id=$2 AND file_id=$3 RETURNING file_id',[tenant,bot,id])).rowCount===1;
      });
    },
    async listCalendar(tenant,month){
      await ready();const [start,end]=O.monthBounds(month);
      const q=await pool.query('SELECT * FROM vsp_granja_calendar_v1 WHERE tenant_id=$1 AND scheduled_at>=$2 AND scheduled_at<$3 ORDER BY scheduled_at,action_id',[tenant,start,end]);
      return q.rows.map(actionPublic);
    },
    async createActions(tenant,fields){
      return locked(tenant,async c=>{
        const batchId=fields.requestId||crypto.randomUUID();
        const hash=crypto.createHash('sha256').update(JSON.stringify([fields.botIds,fields.action,fields.instructions,fields.scheduledAt,fields.fileIds])).digest('hex');
        // Reintentos del mismo envío recuperan los registros ya creados.
        const existing=(await c.query('SELECT * FROM vsp_granja_calendar_v1 WHERE tenant_id=$1 AND batch_id=$2 ORDER BY action_id',[tenant,batchId])).rows;
        if(existing.length){
          if(existing.some(r=>r.batch_hash!==hash)||existing.length!==fields.botIds.length)throw invalid('ACCION_DUPLICADA');
          return existing.length===1?[actionPublic(existing[0])]:fields.botIds.map(id=>actionPublic(existing.find(r=>r.bot_id===id)));
        }
        if(Date.parse(fields.scheduledAt)<Date.now())throw invalid('FECHA_PASADA');
        const targets=[],seen=new Set();
        for(const botId of fields.botIds){
          const t=await calendarTarget(c,tenant,botId),key=JSON.stringify([t.platform,t.accountId]);
          if(seen.has(key))throw invalid('PAGINA_DUPLICADA');
          seen.add(key);targets.push({botId,...t});
        }
        const attachments=await calendarFiles(c,tenant,fields.botId,fields.fileIds);
        const n=Number((await c.query('SELECT count(*) AS n FROM vsp_granja_calendar_v1 WHERE tenant_id=$1',[tenant])).rows[0].n);
        if(n+targets.length>5000)throw invalid('CALENDARIO_LIMITE');
        const result=[];
        for(const t of targets){
          const q=await c.query('INSERT INTO vsp_granja_calendar_v1(tenant_id,action_id,bot_id,bot_name,platform,account_id,page_name,action,instructions,scheduled_at,attachments,batch_id,batch_size,batch_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14) RETURNING *',[tenant,crypto.randomUUID(),t.botId,t.botName,t.platform,t.accountId,t.pageName,fields.action,fields.instructions,fields.scheduledAt,JSON.stringify(attachments),batchId,targets.length,hash]);
          result.push(actionPublic(q.rows[0]));
        }
        return result;
      });
    },
    async editAction(tenant,id,fields){
      return locked(tenant,async c=>{
        if(fields.botIds.length!==1)throw invalid('PAGINAS_INVALIDAS');
        if(Date.parse(fields.scheduledAt)<Date.now())throw invalid('FECHA_PASADA');
        const prior=(await c.query("SELECT * FROM vsp_granja_calendar_v1 WHERE tenant_id=$1 AND action_id=$2 AND status='programada'",[tenant,id])).rows[0];
        if(!prior)throw invalid('ACCION_NO_EDITABLE');
        // Una edición individual de un lote no cambia ni sustituye su destino.
        if(prior.batch_size>1&&prior.bot_id!==fields.botId)throw invalid('PAGINAS_INVALIDAS');
        const t=await calendarTarget(c,tenant,fields.botId);
        const attachments=fields.keepFiles?(prior.attachments||[]):await calendarFiles(c,tenant,fields.botId,fields.fileIds);
        const q=await c.query("UPDATE vsp_granja_calendar_v1 SET bot_id=$3,bot_name=$4,platform=$5,account_id=$6,page_name=$7,action=$8,instructions=$9,scheduled_at=$10,attachments=$11::jsonb,updated_at=now() WHERE tenant_id=$1 AND action_id=$2 AND status='programada' RETURNING *",[tenant,id,fields.botId,t.botName,t.platform,t.accountId,t.pageName,fields.action,fields.instructions,fields.scheduledAt,JSON.stringify(attachments)]);
        if(!q.rows.length)throw invalid('ACCION_NO_EDITABLE');return actionPublic(q.rows[0]);
      });
    },
    async finishAction(tenant,id,status){
      return locked(tenant,async c=>{
        const q=await c.query("UPDATE vsp_granja_calendar_v1 SET status=$3,updated_at=now() WHERE tenant_id=$1 AND action_id=$2 AND status='programada' RETURNING *",[tenant,id,status]);
        if(!q.rows.length)throw invalid('ACCION_NO_EDITABLE');return actionPublic(q.rows[0]);
      });
    },
    async removeBot(tenant,id){
      return locked(tenant,async c=>{
        const q=await c.query('DELETE FROM vsp_granja_bots_v1 WHERE tenant_id=$1 AND bot_id=$2 RETURNING bot_id',[tenant,id]);
        if(q.rowCount===1)await c.query("UPDATE vsp_granja_calendar_v1 SET status='cancelada',updated_at=now() WHERE tenant_id=$1 AND status='programada' AND (bot_id=$2 OR attachments @> $3::jsonb)",[tenant,id,JSON.stringify([{botId:id}])]);
        return q.rowCount===1;
      });
    }
  };
}
module.exports={createStore,createVault};

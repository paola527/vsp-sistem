'use strict';
const express = require('express');
const crypto = require('node:crypto');

// ESPN CP-003: stage-only storage, separate from Floot's authoritative identities.
// Mounted only after real session authentication and tenant membership.
const readyByPool=new WeakMap();
function ensureCalendar(pool) {
    if (!pool) return Promise.reject(new Error('DATABASE_NOT_CONFIGURED'));
    if (!readyByPool.has(pool)) {
      const ready = pool.query(`
        CREATE TABLE IF NOT EXISTS vsp_stage_calendar (
          tenant_id TEXT NOT NULL, id UUID NOT NULL,
          brand_id TEXT NOT NULL, brand_name TEXT NOT NULL,
          title VARCHAR(80) NOT NULL,
          network TEXT NOT NULL, scheduled_at TIMESTAMPTZ,
          conversions INT NOT NULL DEFAULT 0,
          cost NUMERIC(14,2) NOT NULL DEFAULT 0,
          income NUMERIC(14,2) NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY(tenant_id,id)
        )`).then(()=>pool.query('ALTER TABLE vsp_stage_calendar ADD COLUMN IF NOT EXISTS request_hash TEXT')).then(()=>pool.query('ALTER TABLE vsp_stage_calendar ADD COLUMN IF NOT EXISTS publication JSONB')).catch(err => { readyByPool.delete(pool); throw err; });
      readyByPool.set(pool,ready);
    }
    return readyByPool.get(pool);
}
function createStageCalendarRouter(pool) {
  const router = express.Router({ mergeParams: true });
  const noStore = res => res.set('Cache-Control', 'no-store');
  const ensureDb=()=>ensureCalendar(pool);
  const fail = (res,status,code) => noStore(res).status(status).json({ok:false,stage:'calendar',code});
  const ownTenant = req => req.vspSession?.tenants?.find(t=>String(t.id)===String(req.params.tenantId));
  router.get('/', async(req,res)=>{
    if(!ownTenant(req)||req.vspSession?.source==='qa')return fail(res,403,'TENANT_NOT_AUTHORIZED');
    try {
      await ensureDb();
      const {rows}=await pool.query(`
        SELECT id::text AS id,title,brand_id AS "brandId",brand_name AS brand,
          network,scheduled_at AS "scheduledAt",conversions,
          cost::float8 AS cost,income::float8 AS income
        FROM vsp_stage_calendar WHERE tenant_id=$1 AND publication IS NULL ORDER BY created_at DESC LIMIT 500`,
        [String(req.params.tenantId)]);
      return noStore(res).json({ok:true,rows});
    }catch{return fail(res,503,'STORAGE_UNAVAILABLE')}
  });
  router.post('/',async(req,res)=>{
    const tenant=ownTenant(req);
    if(!tenant)return fail(res,403,'TENANT_NOT_AUTHORIZED');
    if(req.vspSession?.source==='qa')return fail(res,403,'QA_MUTATION_DISABLED');
    const b=req.body||{};
    const id=typeof b.requestId==='string'?b.requestId.toLowerCase():'';
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))return fail(res,400,'INVALID_REQUEST_ID');
    const title=typeof b.title==='string'?b.title.trim():'';
    const brand=(tenant.brands||[]).find(v=>String(v.id)===String(b.brandId));
    const scheduled=b.scheduledAt==null||b.scheduledAt===''?null:new Date(b.scheduledAt);
    const conversions=Number(b.conversions),cost=Number(b.cost),income=Number(b.income);
    if(!title||title.length>80||!brand||
      !['Meta Ads','Instagram','Google Ads','TikTok Ads'].includes(b.network)||
      (scheduled!==null && (!Number.isFinite(scheduled.getTime())||String(b.scheduledAt).length>40))||
      !Number.isSafeInteger(conversions)||conversions<0||conversions>1000000||
      ![cost,income].every(n=>Number.isFinite(n)&&n>=0&&n<=100000000&&Math.abs(Math.round(n*100)-n*100)<1e-6))
      return fail(res,400,'INVALID_CAMPAIGN');
    try {
      await ensureDb();
      const tenantId=String(req.params.tenantId), scheduledAt=scheduled?.toISOString()||null;
      const requestHash=crypto.createHash('sha256').update(JSON.stringify([String(brand.id),title,b.network,scheduledAt,conversions,Math.round(cost*100),Math.round(income*100)])).digest('hex');
      const inserted=await pool.query(`
        INSERT INTO vsp_stage_calendar
        (tenant_id,id,brand_id,brand_name,title,network,scheduled_at,conversions,cost,income,request_hash)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (tenant_id,id) DO NOTHING RETURNING id`,
        [tenantId,id,String(brand.id),String(brand.name),title,
          b.network,scheduledAt,conversions,cost,income,requestHash]);
      if(inserted.rows.length)return noStore(res).status(201).json({ok:true,id,saved:true});
      const existing=await pool.query('SELECT request_hash FROM vsp_stage_calendar WHERE tenant_id=$1 AND id=$2',[tenantId,id]);
      if(existing.rows[0]?.request_hash!==requestHash)return fail(res,409,'REQUEST_ID_CONFLICT');
      return noStore(res).status(200).json({ok:true,id,saved:true,replayed:true});
    }catch{return fail(res,503,'STORAGE_UNAVAILABLE')}
  });
  return router;
}
module.exports={createStageCalendarRouter,ensureCalendar};

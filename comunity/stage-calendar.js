'use strict';
const express = require('express');
const crypto = require('node:crypto');

// ESPN CP-003: stage-only storage, separate from Floot's authoritative identities.
// Mounted only after real session authentication and tenant membership.
function createStageCalendarRouter(pool) {
  const router = express.Router({ mergeParams: true });
  let ready;
  const noStore = res => res.set('Cache-Control', 'no-store');
  function ensureDb() {
    if (!pool) return Promise.reject(new Error('DATABASE_NOT_CONFIGURED'));
    if (!ready) {
      ready = pool.query(`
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
        )`).catch(err => { ready = null; throw err; });
    }
    return ready;
  }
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
        FROM vsp_stage_calendar WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 500`,
        [String(req.params.tenantId)]);
      return noStore(res).json({ok:true,rows});
    }catch{return fail(res,503,'STORAGE_UNAVAILABLE')}
  });
  router.post('/',async(req,res)=>{
    const tenant=ownTenant(req);
    if(!tenant)return fail(res,403,'TENANT_NOT_AUTHORIZED');
    if(req.vspSession?.source==='qa')return fail(res,403,'QA_MUTATION_DISABLED');
    const b=req.body||{};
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
      const id=crypto.randomUUID();
      await pool.query(`
        INSERT INTO vsp_stage_calendar
        (tenant_id,id,brand_id,brand_name,title,network,scheduled_at,conversions,cost,income)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [String(req.params.tenantId),id,String(brand.id),String(brand.name),title,
          b.network,scheduled?.toISOString()||null,conversions,cost,income]);
      return noStore(res).status(201).json({ok:true,id,saved:true});
    }catch{return fail(res,503,'STORAGE_UNAVAILABLE')}
  });
  return router;
}
module.exports={createStageCalendarRouter};

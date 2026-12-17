'use strict';
const crypto = require('node:crypto');
const express = require('express');
const { getStoreCatalog } = require('./store-catalog');

const PRICES = Object.freeze({
  'vsp-199': 'STRIPE_TEST_PRICE_VSP_199',
  'vsp-399': 'STRIPE_TEST_PRICE_VSP_399'
});
const STAGE_ORIGIN = 'https://vsp-sistem-bridge-stage.onrender.com';
const EVENT_TABLE = 'CREATE TABLE IF NOT EXISTS vsp_stage_stripe_test_events (' +
  'event_id TEXT PRIMARY KEY, event_type TEXT NOT NULL, tenant_id TEXT, ' +
  'subscription_id TEXT, processing_status TEXT NOT NULL DEFAULT \'pending_reconciliation\', ' +
  'received_at TIMESTAMPTZ NOT NULL DEFAULT NOW())';

function config(env = process.env, pool) {
  const secret = String(env.STRIPE_TEST_SECRET_KEY || '');
  const webhookSecret = String(env.STRIPE_TEST_WEBHOOK_SECRET || '');
  const prices = {};
  for (const [id, key] of Object.entries(PRICES)) prices[id] = String(env[key] || '');
  const keysOk = /^sk_test_[A-Za-z0-9]+$/.test(secret) &&
    /^whsec_[A-Za-z0-9]+$/.test(webhookSecret) &&
    Object.values(prices).every(p => /^price_[A-Za-z0-9]+$/.test(p)) &&
    new Set(Object.values(prices)).size === Object.keys(PRICES).length;
  const enabled = Boolean(pool) && keysOk && env.VSP_STRIPE_TEST_CHECKOUT_ENABLED === 'true';
  return { secret, webhookSecret, prices, enabled };
}
function readinessHandler(pool, env = process.env) {
  return (_req, res) => res.set('Cache-Control', 'no-store').json({
    ok: true, mode: 'test', enabled: config(env, pool).enabled,
    grantsCredits: false,
    reason: config(env, pool).enabled ? 'TEST_CHECKOUT_ONLY' : 'TEST_NOT_CONFIGURED'
  });
}
function planFor(id) {
  return getStoreCatalog().plans.find(p => p.id === id);
}
function safeStripeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'checkout.stripe.com' &&
      !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
async function stripeRequest(secret, endpoint, init = {}, performFetch = fetch) {
  const response = await performFetch('https://api.stripe.com/v1/' + endpoint, {
    method: init.method || 'GET', redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + secret,
      ...(init.body ? {'Content-Type':'application/x-www-form-urlencoded'} : {}),
      ...(init.key ? {'Idempotency-Key':init.key} : {})
    },
    body: init.body,
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error('STRIPE_TEST_UPSTREAM_' + response.status);
  return data;
}
function checkoutHandler(pool, env = process.env, performFetch) {
  return async (req,res) => {
    res.set('Cache-Control','no-store');
    const tenant = String(req.params.tenantId || '');
    const owner = req.vspSession?.source === 'comunity' &&
      req.vspSession?.tenants?.some(t => String(t.id) === tenant);
    if (!owner) return res.status(403).json({ok:false,code:'TENANT_NOT_AUTHORIZED'});
    const id = req.body?.planId;
    const plan = planFor(id);
    if (!plan) return res.status(400).json({ok:false,code:'INVALID_PLAN'});
    const settings = config(env, pool);
    if (!settings.enabled) return res.status(503).json({ok:false,code:'STRIPE_TEST_NOT_READY'});
    const requestId = String(req.body?.requestId || '');
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) return res.status(400).json({ok:false,code:'INVALID_REQUEST_ID'});
    try {
      const priceId = settings.prices[id];
      const price = await stripeRequest(settings.secret,'prices/' + encodeURIComponent(priceId),{},performFetch);
      if (!price || price.id !== priceId || price.active !== true ||
          price.livemode !== false || price.currency !== 'mxn' ||
          price.unit_amount !== plan.priceMinor ||
          price.recurring?.interval !== 'month' ||
          price.recurring?.interval_count !== 1) {
        return res.status(409).json({ok:false,code:'STRIPE_TEST_PRICE_MISMATCH'});
      }
      const body = new URLSearchParams({
        mode:'subscription',
        'line_items[0][price]':priceId,
        'line_items[0][quantity]':'1',
        client_reference_id:tenant,
        'metadata[vsp_tenant_id]':tenant,
        'metadata[vsp_plan_id]':id,
        'subscription_data[metadata][vsp_tenant_id]':tenant,
        'subscription_data[metadata][vsp_plan_id]':id,
        success_url:STAGE_ORIGIN + '/?stripe_test=return#tienda',
        cancel_url:STAGE_ORIGIN + '/?stripe_test=cancel#tienda'
      });
      const key = crypto.createHash('sha256').update('vsp-cp003-test:' + tenant + ':' + id + ':' + requestId).digest('hex');
      const session = await stripeRequest(settings.secret,'checkout/sessions',{method:'POST',body,key},performFetch);
      const url = safeStripeUrl(session?.url);
      if (!url || !/^cs_test_/.test(session?.id || '') || session?.livemode !== false) {
        return res.status(502).json({ok:false,code:'STRIPE_TEST_INVALID_CHECKOUT'});
      }
      return res.json({ok:true,mode:'test',checkoutUrl:url,grantsCredits:false});
    } catch {
      return res.status(502).json({ok:false,code:'STRIPE_TEST_UPSTREAM_UNAVAILABLE'});
    }
  };
}
function verifySignature(raw, header, secret, nowSeconds = Math.floor(Date.now()/1000)) {
  if (!Buffer.isBuffer(raw) || !/^whsec_[A-Za-z0-9]+$/.test(secret) || typeof header !== 'string')
    return false;
  const parts = header.split(',');
  const timestamp = parts.find(p => p.trim().startsWith('t='))?.trim().slice(2);
  const signatures = parts.filter(p => p.trim().startsWith('v1=')).map(p => p.trim().slice(3));
  if (!/^\d{10}$/.test(timestamp || '') || !signatures.length ||
      Math.abs(nowSeconds - Number(timestamp)) > 300) return false;
  const expected = crypto.createHmac('sha256',secret).update(timestamp + '.').update(raw).digest();
  return signatures.some(v => {
    if (!/^[a-f0-9]{64}$/i.test(v)) return false;
    return crypto.timingSafeEqual(expected,Buffer.from(v,'hex'));
  });
}
function webhookHandler(pool, env=process.env) {
  return async (req,res) => {
    res.set('Cache-Control','no-store');
    const secret=String(env.STRIPE_TEST_WEBHOOK_SECRET || '');
    if (!pool || !/^whsec_[A-Za-z0-9]+$/.test(secret))
      return res.status(503).json({ok:false,code:'STRIPE_TEST_WEBHOOK_NOT_CONFIGURED'});
    if (!verifySignature(req.body,req.get('Stripe-Signature'),secret))
      return res.status(400).json({ok:false,code:'STRIPE_TEST_SIGNATURE_INVALID'});
    let event;
    try {event=JSON.parse(req.body.toString('utf8'));}catch {
      return res.status(400).json({ok:false,code:'STRIPE_TEST_EVENT_INVALID'});
    }
    if (event?.livemode !== false || !/^evt_[A-Za-z0-9]+$/.test(event?.id || '') ||
        typeof event.type !== 'string' || event.type.length > 150)
      return res.status(400).json({ok:false,code:'STRIPE_TEST_EVENT_REJECTED'});
    const o=event.data?.object || {};
    const tenantId=String(o.client_reference_id || o.metadata?.vsp_tenant_id || '');
    const subId=String(o.subscription || (o.object==='subscription'?o.id:'') || '');
    if (tenantId.length > 100 || subId.length > 120)
      return res.status(400).json({ok:false,code:'STRIPE_TEST_EVENT_REJECTED'});
    try {
      await pool.query(EVENT_TABLE);
      const inserted=await pool.query(
        'INSERT INTO vsp_stage_stripe_test_events (event_id,event_type,tenant_id,subscription_id) ' +
        'VALUES($1,$2,$3,$4) ON CONFLICT (event_id) DO NOTHING RETURNING event_id',
        [event.id,event.type,tenantId||null,subId||null]
      );
      return res.status(200).json({ok:true,received:true,duplicate:inserted.rows.length===0,grantsCredits:false});
    } catch {
      return res.status(503).json({ok:false,code:'STRIPE_TEST_EVENT_STORAGE_UNAVAILABLE'});
    }
  };
}
function mountWebhook(app,pool,env=process.env) {
  app.post('/api/comunity/stripe-test/webhook',
    express.raw({type:'application/json',limit:'256kb'}),webhookHandler(pool,env));
}
module.exports={stripeRequest,config,readinessHandler,checkoutHandler,verifySignature,webhookHandler,mountWebhook,planFor,safeStripeUrl};

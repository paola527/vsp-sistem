'use strict';
const express = require('express');
const { safeEqual, verifyMetaSignature, extractMetaEvents } = require('./security');
const ROUTE = '/api/comunity/webhooks/meta';

// Diagnostic ingress only: no tenant writes, no content logs, no automatic replies.
function mountMetaWebhook(app, { env = process.env, logger = console, dispatch, whatsappDispatch } = {}) {
  app.get(ROUTE, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const token = env.META_WEBHOOK_VERIFY_TOKEN;
    const q = req.query;
    if (!token) return res.sendStatus(503);
    if (q['hub.mode'] !== 'subscribe' || !safeEqual(q['hub.verify_token'], token))
      return res.sendStatus(403);
    const challenge = q['hub.challenge'];
    if (typeof challenge !== 'string' || !/^\d{1,128}$/.test(challenge))
      return res.sendStatus(400);
    return res.status(200).type('text/plain').send(challenge);
  });
  app.post(ROUTE, express.raw({ type: 'application/json', limit: '256kb', inflate: false }), async (req, res) => {
    const secret = env.META_APP_SECRET, waSecret=env.VSP_WHATSAPP_APP_SECRET;
    if (!secret&&!waSecret) return res.sendStatus(503);
    const signature=req.get('X-Hub-Signature-256');
    const metaOK=Boolean(secret&&verifyMetaSignature(req.body,signature,secret));
    const waOK=Boolean(waSecret&&verifyMetaSignature(req.body,signature,waSecret));
    if(!metaOK&&!waOK)return res.sendStatus(403);
    let body;
    try { body = JSON.parse(req.body.toString('utf8')); }
    catch { return res.sendStatus(400); }
    if(body?.object==='whatsapp_business_account'){
      if(!waOK)return res.sendStatus(403);
      if(!Array.isArray(body.entry))return res.sendStatus(400);
      if(!whatsappDispatch)return res.sendStatus(503);
      try{await whatsappDispatch(body);return res.sendStatus(200)}catch{return res.sendStatus(503)}
    }
    if(!metaOK)return res.sendStatus(403);
    if (!body || !['page','instagram'].includes(body.object) || !Array.isArray(body.entry))
      return res.sendStatus(400);
    const events = extractMetaEvents(body);
    logger.info(JSON.stringify({ event: 'stage_meta_webhook_diagnostic', comments: events.filter(x => x.channel === 'comment').length, messenger: events.filter(x => x.channel === 'messenger').length, automaticReplies: Boolean(dispatch && env.VSP_META_AGENT_REPLIES_ENABLED === 'true') }));
    if (dispatch && env.VSP_META_AGENT_REPLIES_ENABLED === 'true') {
      try { await dispatch(events); } catch { return res.sendStatus(503); }
    }
    return res.sendStatus(200);
  });
}
module.exports = { mountMetaWebhook, ROUTE };

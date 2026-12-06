'use strict';
const crypto = require('node:crypto');

function safeEqual(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyWebhookSignature(raw, header, appSecret) {
  if (!Buffer.isBuffer(raw) || typeof appSecret !== 'string' || !appSecret ||
      typeof header !== 'string' || !/^sha256=[a-f0-9]{64}$/i.test(header)) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(raw).digest('hex');
  return safeEqual(header.slice(7).toLowerCase(), expected);
}

function mountMetaWebhook(app, { appSecret, verifyToken, rawParser, dispatch }) {
  const verifySubscription = (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!appSecret || !verifyToken) return res.sendStatus(503);
    const query = req.query || {};
    if (query['hub.mode'] !== 'subscribe' ||
        !safeEqual(query['hub.verify_token'], verifyToken) ||
        typeof query['hub.challenge'] !== 'string' ||
        !/^[0-9]{1,32}$/.test(query['hub.challenge'])) return res.sendStatus(403);
    return res.status(200).type('text/plain').send(query['hub.challenge']);
  };
  const receiveEvent = async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!appSecret) return res.sendStatus(503);
    if (!verifyWebhookSignature(req.body, req.get('x-hub-signature-256'), appSecret))
      return res.sendStatus(401);
    let payload;
    try { payload = JSON.parse(req.body.toString('utf8')); }
    catch { return res.sendStatus(400); }
    if (!payload || payload.object !== 'page' || !Array.isArray(payload.entry))
      return res.sendStatus(400);
    // Acknowledge only AFTER the durable inbox confirms acceptance.
    try {
      if (typeof dispatch !== 'function') throw Error('Receiver not configured');
      await dispatch(payload);
      return res.sendStatus(200);
    } catch {
      return res.sendStatus(503); // Meta can retry; never silently drop events.
    }
  };
  for (const path of ['/api/meta/webhook', '/api/webhooks/meta']) {
    app.get(path, verifySubscription);
    app.post(path, rawParser, receiveEvent);
  }
}
module.exports = { mountMetaWebhook, verifyWebhookSignature };

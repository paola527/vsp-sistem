const express = require('express');

/**
 * Crea las rutas API para enlazar comunity-bot-farm.html con tu servidor en Render.
 */
function createBotFarmModule({ panelGuard } = {}) {
  const router = express.Router();
  const guard = panelGuard || ((_req, _res, next) => next());

  const bots = [
    {
      id: 'b_wa_01',
      name: 'Bot WhatsApp CTA (Ommi)',
      purpose: 'Atención WhatsApp',
      stack: 'Node.js · Gemini 2.0',
      host: 'Render · PostgreSQL',
      status: 'running',
      runs: 14,
      errors: 0,
      security: 'OAuth / Token EAA***'
    },
    {
      id: 'b_scraper_02',
      name: 'Bot Recopilador Precios',
      purpose: 'Recopilación de datos',
      stack: 'Python · requests',
      host: 'Docker · Redis + Postgres',
      status: 'paused',
      runs: 6,
      errors: 0,
      security: 'API Key en ENV'
    }
  ];

  router.get('/api/bot-farm/bots', guard, (_req, res) => {
    res.json({ ok: true, bots });
  });

  router.post('/api/bot-farm/bots', guard, (req, res) => {
    const b = req.body || {};
    if (!b.name) return res.status(400).json({ ok: false, error: 'Nombre requerido' });
    const bot = {
      id: b.id || 'b_' + Date.now(),
      name: String(b.name),
      purpose: String(b.purpose || 'Automatización'),
      stack: String(b.stack || 'Node.js · API REST'),
      host: String(b.host || 'Render · PostgreSQL'),
      status: 'paused',
      runs: 0,
      errors: 0,
      security: 'Variables ENV'
    };
    bots.unshift(bot);
    res.json({ ok: true, bot });
  });

  router.post('/api/bot-farm/bots/:id/status', guard, (req, res) => {
    const bot = bots.find((x) => x.id === req.params.id);
    if (!bot) return res.status(404).json({ ok: false, error: 'Bot no encontrado' });
    bot.status = req.body?.status === 'running' ? 'running' : 'paused';
    res.json({ ok: true, bot });
  });

  router.post('/api/bot-farm/bots/:id/run', guard, async (req, res) => {
    const bot = bots.find((x) => x.id === req.params.id);
    if (!bot) return res.status(404).json({ ok: false, error: 'Bot no encontrado' });
    try {
      bot.runs += 1;
      bot.status = 'running';
      res.json({ ok: true, bot });
    } catch (err) {
      bot.errors += 1;
      bot.status = 'error';
      res.status(500).json({ ok: false, error: err.message, bot });
    }
  });

  return { router, bots };
}

module.exports = { createBotFarmModule };

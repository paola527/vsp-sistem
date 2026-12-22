const express = require('express');

/**
 * Crea las rutas API para enlazar comunity-bot-farm.html con tu servidor en Render.
 */
function createBotFarmModule({ panelGuard } = {}) {
  const router = express.Router();
  const guard = panelGuard || ((_req, _res, next) => next());

  // Almacén en memoria (puedes reemplazarlo por PostgreSQL después)
  const bots = [
    {
      id: 'b_wa_01',
      name: 'Bot WhatsApp CTA (Ommi)',
      purpose: 'Atención a clientes',
      goal: 'Responder en menos de 1 minuto y cerrar más reservaciones.',
      task: 'Responder mensaje entrante con precios, horario y ubicación.',
      schedule: 'Al recibir mensaje (Webhook)',
      platform: 'WhatsApp / Facebook',
      pageName: 'Ommi Progreso',
      pageUrl: 'https://wa.me/5219990000000',
      whereRun: 'Render · COMUNITY VSP®',
      instructions: 'Saluda amablemente, da precios y horarios del negocio. Si preguntan por un asesor o tienen una queja, pausa y avisa a un humano.',
      stack: 'Node.js · Gemini 2.0',
      host: 'Render · PostgreSQL',
      status: 'running',
      runs: 14,
      errors: 0,
      lastRunAt: '',
      lastResult: 'Listo para atender mensajes.',
      security: 'OAuth / Token EAA***'
    },
    {
      id: 'b_scraper_02',
      name: 'Bot Recopilador Precios',
      purpose: 'Monitoreo / Alertas',
      goal: 'Detectar cambios de precios y promociones de referencia.',
      task: 'Revisar estado y registrar alertas relevantes en logs.',
      schedule: 'Diario',
      platform: 'Web / API',
      pageName: 'Monitor interno',
      pageUrl: '',
      whereRun: 'Render · COMUNITY VSP®',
      instructions: 'Revisa precios y promociones de referencia una vez al día y registra cambios relevantes en los logs.',
      stack: 'Python · requests',
      host: 'Docker · Redis + Postgres',
      status: 'paused',
      runs: 6,
      errors: 0,
      lastRunAt: '',
      lastResult: '',
      security: 'API Key en ENV'
    }
  ];

  // Listar bots
  router.get('/api/bot-farm/bots', guard, (_req, res) => {
    res.json({ ok: true, bots });
  });

  // Estado simple de conexiones API (no expone llaves privadas)
  router.get('/api/bot-farm/connections', guard, (_req, res) => {
    res.json({
      ok: true,
      connections: {
        server: true,
        database: Boolean(process.env.DATABASE_URL),
        gemini: Boolean(process.env.GEMINI_API_KEY),
        meta: Boolean(process.env.META_ACCESS_TOKEN),
        webhook: Boolean(process.env.META_VERIFY_TOKEN)
      }
    });
  });

  // Registrar nuevo bot
  router.post('/api/bot-farm/bots', guard, (req, res) => {
    const b = req.body || {};
    if (!b.name) return res.status(400).json({ ok: false, error: 'Nombre requerido' });
    const status = b.status === 'running' ? 'running' : 'paused';
    const bot = {
      id: b.id || 'b_' + Date.now(),
      name: String(b.name).trim(),
      purpose: String(b.purpose || 'Atención a clientes'),
      goal: String(b.goal || ''),
      task: String(b.task || ''),
      schedule: String(b.schedule || 'Manual (al tocar Ejecutar)'),
      platform: String(b.platform || 'WhatsApp / Facebook'),
      pageName: String(b.pageName || ''),
      pageUrl: String(b.pageUrl || ''),
      whereRun: String(b.whereRun || 'Render · COMUNITY VSP®'),
      instructions: String(b.instructions || ''),
      stack: String(b.stack || 'Node.js · Gemini 2.0'),
      host: String(b.host || 'Render · PostgreSQL'),
      status,
      runs: 0,
      errors: 0,
      lastRunAt: '',
      lastResult: status === 'running' ? 'Creado e iniciado.' : 'Creado en pausa.',
      security: 'Variables ENV'
    };
    bots.unshift(bot);
    res.json({ ok: true, bot });
  });

  // Editar bot existente (nombre, página, plataforma e indicaciones)
  router.put('/api/bot-farm/bots/:id', guard, (req, res) => {
    const bot = bots.find((x) => x.id === req.params.id);
    if (!bot) return res.status(404).json({ ok: false, error: 'Bot no encontrado' });
    const b = req.body || {};
    if (b.name !== undefined) bot.name = String(b.name).trim() || bot.name;
    if (b.purpose !== undefined) bot.purpose = String(b.purpose);
    if (b.goal !== undefined) bot.goal = String(b.goal);
    if (b.task !== undefined) bot.task = String(b.task);
    if (b.schedule !== undefined) bot.schedule = String(b.schedule);
    if (b.platform !== undefined) bot.platform = String(b.platform);
    if (b.pageName !== undefined) bot.pageName = String(b.pageName);
    if (b.pageUrl !== undefined) bot.pageUrl = String(b.pageUrl);
    if (b.whereRun !== undefined) bot.whereRun = String(b.whereRun);
    if (b.instructions !== undefined) bot.instructions = String(b.instructions);
    if (b.stack !== undefined) bot.stack = String(b.stack);
    if (b.host !== undefined) bot.host = String(b.host);
    res.json({ ok: true, bot });
  });

  // Iniciar / Pausar bot
  router.post('/api/bot-farm/bots/:id/status', guard, (req, res) => {
    const bot = bots.find((x) => x.id === req.params.id);
    if (!bot) return res.status(404).json({ ok: false, error: 'Bot no encontrado' });
    bot.status = req.body?.status === 'running' ? 'running' : 'paused';
    res.json({ ok: true, bot });
  });

  // Ejecutar tarea de un bot
  router.post('/api/bot-farm/bots/:id/run', guard, async (req, res) => {
    const bot = bots.find((x) => x.id === req.params.id);
    if (!bot) return res.status(404).json({ ok: false, error: 'Bot no encontrado' });
    try {
      bot.runs = (bot.runs || 0) + 1;
      bot.status = 'running';
      bot.lastRunAt = new Date().toISOString();
      bot.lastResult = `Tarea OK (${bot.purpose || 'general'}) en ${bot.pageName || bot.platform}.`;
      res.json({ ok: true, bot });
    } catch (err) {
      bot.errors = (bot.errors || 0) + 1;
      bot.status = 'error';
      bot.lastRunAt = new Date().toISOString();
      bot.lastResult = err.message || 'Error al ejecutar';
      res.status(500).json({ ok: false, error: err.message, bot });
    }
  });

  // Eliminar bot
  router.delete('/api/bot-farm/bots/:id', guard, (req, res) => {
    const idx = bots.findIndex((x) => x.id === req.params.id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Bot no encontrado' });
    const [removed] = bots.splice(idx, 1);
    res.json({ ok: true, removedId: removed.id });
  });

  return { router, bots };
}

module.exports = { createBotFarmModule };

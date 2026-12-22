const express = require('express');

const HANDOFF_KEYWORDS = [
  'asesor',
  'humano',
  'queja',
  'reclamo',
  'reembolso',
  'demanda',
  'enojado',
  'mal servicio'
];

const PLAN_LIMITS = {
  starter: { maxBots: 2, maxRatePerMin: 20, label: 'Plan Arranque' },
  business: { maxBots: 5, maxRatePerMin: 60, label: 'Plan Negocio' },
  pro: { maxBots: 20, maxRatePerMin: 200, label: 'Plan Pro' }
};

/**
 * Valida y limpia una URL para permitir únicamente http:// o https://.
 */
function sanitizePageUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  return /^https?:\/\//i.test(value) ? value.slice(0, 500) : '';
}

/**
 * Crea el módulo backend de "Granja Mundial" bajo /api/granja-mundial/*
 * Incluye:
 *  - Aislamiento por negocio (tenantId)
 *  - Versionado de instrucciones (v1, v2, v3...)
 *  - Clonación en 1 clic
 *  - Detección automática de Handoff a humano
 *  - Integración con Gemini 2.0 Flash cuando GEMINI_API_KEY está configurada
 *  - Webhook de WhatsApp (GET / POST /api/whatsapp/webhook)
 */
function createGranjaMundialModule({ panelGuard } = {}) {
  const router = express.Router();
  const guard = panelGuard || ((_req, _res, next) => next());

  // Registro simple de planes por negocio (tenantId)
  const tenants = new Map([
    ['ommi-progreso', { tenantId: 'ommi-progreso', plan: 'business', active: true }]
  ]);

  function getTenantConfig(tenantId) {
    const key = String(tenantId || 'default').trim() || 'default';
    if (!tenants.has(key)) {
      tenants.set(key, { tenantId: key, plan: 'starter', active: true });
    }
    return tenants.get(key);
  }

  const bots = [
    {
      id: 'b_wa_01',
      tenantId: 'ommi-progreso',
      name: 'Bot WhatsApp CTA (Ommi)',
      purpose: 'Atención a clientes',
      platform: 'WhatsApp / Facebook',
      pageName: 'Ommi Progreso',
      pageUrl: 'https://wa.me/5219993501139',
      instructions: 'Saluda amablemente, da precios y horarios reales. Si hay queja o piden asesor, pausa y avisa a un humano.',
      rateLimitPerMin: 30,
      avgLatencyMs: 920,
      version: 1,
      versions: [
        {
          version: 1,
          at: new Date().toISOString(),
          instructions: 'Saluda amablemente, da precios y horarios reales. Si hay queja o piden asesor, pausa y avisa a un humano.'
        }
      ],
      status: 'running',
      runs: 24,
      errors: 0,
      lastRunAt: '',
      lastResult: 'Listo para atender mensajes.'
    }
  ];

  // Listar bots filtrados por tenantId (si se envía)
  router.get('/api/granja-mundial/bots', guard, (req, res) => {
    const tenantId = String(req.query.tenantId || '').trim();
    const result = tenantId ? bots.filter((b) => b.tenantId === tenantId) : bots;
    res.json({ ok: true, bots: result });
  });

  // Consultar plan y uso actual de un negocio
  router.get('/api/granja-mundial/tenants/:tenantId/plan', guard, (req, res) => {
    const cfg = getTenantConfig(req.params.tenantId);
    const limits = PLAN_LIMITS[cfg.plan] || PLAN_LIMITS.starter;
    const usedBots = bots.filter((b) => b.tenantId === cfg.tenantId).length;
    res.json({ ok: true, tenant: cfg, limits, usedBots });
  });

  // Actualizar plan o estado de suscripción (al desactivar, pausa sus bots)
  router.post('/api/granja-mundial/tenants/:tenantId/plan', guard, (req, res) => {
    const cfg = getTenantConfig(req.params.tenantId);
    const nextPlan = String(req.body?.plan || cfg.plan).toLowerCase();
    if (PLAN_LIMITS[nextPlan]) cfg.plan = nextPlan;
    if (typeof req.body?.active === 'boolean') {
      cfg.active = req.body.active;
      if (!cfg.active) {
        bots.forEach((b) => {
          if (b.tenantId === cfg.tenantId) b.status = 'paused';
        });
      }
    }
    const limits = PLAN_LIMITS[cfg.plan] || PLAN_LIMITS.starter;
    const usedBots = bots.filter((b) => b.tenantId === cfg.tenantId).length;
    res.json({ ok: true, tenant: cfg, limits, usedBots });
  });

  // Crear bot
  router.post('/api/granja-mundial/bots', guard, (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 120);
    if (!name) return res.status(400).json({ ok: false, error: 'Nombre requerido' });
    const tenantId = String(b.tenantId || 'default').slice(0, 80);
    const cfg = getTenantConfig(tenantId);
    if (!cfg.active) {
      return res.status(403).json({ ok: false, error: 'Suscripción inactiva para este negocio.' });
    }
    const limits = PLAN_LIMITS[cfg.plan] || PLAN_LIMITS.starter;
    const tenantBotsCount = bots.filter((x) => x.tenantId === tenantId).length;
    if (tenantBotsCount >= limits.maxBots) {
      return res.status(403).json({
        ok: false,
        error: `Límite alcanzado (${limits.maxBots} bots en ${limits.label}). Sube de plan para agregar más.`
      });
    }
    const instructions = String(b.instructions || '').slice(0, 2000);
    const bot = {
      id: b.id ? String(b.id).slice(0, 64) : 'gm_' + Date.now(),
      tenantId,
      name,
      purpose: String(b.purpose || 'Atención a clientes').slice(0, 120),
      platform: String(b.platform || 'WhatsApp / Facebook').slice(0, 80),
      pageName: String(b.pageName || '').slice(0, 120),
      pageUrl: sanitizePageUrl(b.pageUrl),
      instructions,
      rateLimitPerMin: Math.max(1, Math.min(limits.maxRatePerMin, Number(b.rateLimitPerMin) || 30)),
      avgLatencyMs: 900,
      version: 1,
      versions: [{ version: 1, at: new Date().toISOString(), instructions }],
      status: b.status === 'paused' ? 'paused' : 'running',
      runs: 0,
      errors: 0,
      lastRunAt: '',
      lastResult: 'Creado en Granja Mundial.'
    };
    bots.unshift(bot);
    res.json({ ok: true, bot });
  });

  // Editar bot (guarda nueva versión automáticamente)
  router.put('/api/granja-mundial/bots/:id', guard, (req, res) => {
    const bot = bots.find((x) => x.id === req.params.id);
    if (!bot) return res.status(404).json({ ok: false, error: 'Bot no encontrado' });
    const b = req.body || {};
    if (b.name !== undefined) bot.name = String(b.name).trim().slice(0, 120) || bot.name;
    if (b.purpose !== undefined) bot.purpose = String(b.purpose).slice(0, 120);
    if (b.platform !== undefined) bot.platform = String(b.platform).slice(0, 80);
    if (b.pageName !== undefined) bot.pageName = String(b.pageName).slice(0, 120);
    if (b.pageUrl !== undefined) bot.pageUrl = sanitizePageUrl(b.pageUrl);
    if (b.rateLimitPerMin !== undefined) {
      bot.rateLimitPerMin = Math.max(1, Math.min(500, Number(b.rateLimitPerMin) || 30));
    }
    if (b.instructions !== undefined) {
      const nextInst = String(b.instructions).slice(0, 2000);
      if (nextInst !== bot.instructions) {
        bot.version = (bot.version || 1) + 1;
        bot.versions = bot.versions || [];
        bot.versions.unshift({ version: bot.version, at: new Date().toISOString(), instructions: nextInst });
        bot.instructions = nextInst;
      }
    }
    res.json({ ok: true, bot });
  });

  // Clonar bot en 1 clic
  router.post('/api/granja-mundial/bots/:id/clone', guard, (req, res) => {
    const original = bots.find((x) => x.id === req.params.id);
    if (!original) return res.status(404).json({ ok: false, error: 'Bot no encontrado' });
    const cfg = getTenantConfig(original.tenantId);
    const limits = PLAN_LIMITS[cfg.plan] || PLAN_LIMITS.starter;
    const tenantBotsCount = bots.filter((x) => x.tenantId === original.tenantId).length;
    if (tenantBotsCount >= limits.maxBots) {
      return res.status(403).json({
        ok: false,
        error: `Límite alcanzado (${limits.maxBots} bots en ${limits.label}). Sube de plan para clonar.`
      });
    }
    const copy = {
      ...original,
      id: 'gm_' + Date.now(),
      name: `${original.name} (Copia)`,
      status: 'paused',
      runs: 0,
      errors: 0,
      versions: [...(original.versions || [])]
    };
    bots.unshift(copy);
    res.json({ ok: true, bot: copy });
  });

  // Probar respuesta con detección de Handoff y Gemini real
  router.post('/api/granja-mundial/bots/:id/test', guard, async (req, res) => {
    const bot = bots.find((x) => x.id === req.params.id);
    if (!bot) return res.status(404).json({ ok: false, error: 'Bot no encontrado' });
    const message = String(req.body?.message || '').trim().slice(0, 1000);
    if (!message) return res.status(400).json({ ok: false, error: 'Mensaje requerido' });

    const lower = message.toLowerCase();
    const matched = HANDOFF_KEYWORDS.find((k) => lower.includes(k));
    if (matched) {
      bot.status = 'handoff';
      return res.json({
        ok: true,
        handoff: true,
        keyword: matched,
        source: 'handoff-guard',
        reply: `Handoff automático activado por "${matched}". Un asesor humano debe continuar este chat.`,
        bot
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey && typeof fetch === 'function') {
      try {
        const prompt = [
          `Eres "${bot.name}", bot de "${bot.purpose}" para "${bot.pageName || bot.platform}".`,
          bot.instructions ? `Instrucciones obligatorias: ${bot.instructions}` : '',
          'Responde en español, breve y amable.',
          `Mensaje del cliente: "${message}"`
        ].filter(Boolean).join('\n');

        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] })
          }
        );
        if (geminiRes.ok) {
          const data = await geminiRes.json();
          const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (reply) return res.json({ ok: true, handoff: false, source: 'gemini-2.0-flash', reply });
        }
      } catch (_err) {
        // Respaldo simulado si falla Gemini
      }
    }

    res.json({
      ok: true,
      handoff: false,
      source: 'simulacion-servidor',
      reply: `¡Hola! Gracias por escribir a ${bot.pageName || bot.name}. Recibimos: "${message}". Con gusto te apoyamos.`
    });
  });

  // Verificación del Webhook de WhatsApp (Meta Developers)
  router.get('/api/whatsapp/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const verifyToken = process.env.META_VERIFY_TOKEN || '';

    if (mode === 'subscribe' && token && verifyToken && token === verifyToken) {
      return res.status(200).send(String(challenge || ''));
    }
    return res.sendStatus(403);
  });

  // Recepción de mensajes reales de WhatsApp (Webhook POST)
  router.post('/api/whatsapp/webhook', async (req, res) => {
    res.sendStatus(200);

    try {
      const value = req.body?.entry?.[0]?.changes?.[0]?.value;
      const msg = value?.messages?.[0];
      if (!msg || msg.type !== 'text') return;

      const from = String(msg.from || '').trim();
      const text = String(msg.text?.body || '').trim();
      const phoneNumberId = value?.metadata?.phone_number_id || process.env.META_PHONE_NUMBER_ID || '';
      const metaToken = process.env.META_ACCESS_TOKEN || '';

      if (!from || !text) return;

      const bot = bots.find((b) => b.status === 'running') || bots[0];
      if (!bot) return;

      const lower = text.toLowerCase();
      const matched = HANDOFF_KEYWORDS.find((k) => lower.includes(k));
      let replyText = '';

      if (matched) {
        bot.status = 'handoff';
        bot.lastRunAt = new Date().toISOString();
        bot.lastResult = `Handoff WhatsApp por "${matched}" (${from}).`;
        replyText = 'Gracias por escribirnos. En este momento paso tu chat con un asesor humano para ayudarte personalmente.';
      } else {
        const apiKey = process.env.GEMINI_API_KEY;
        if (apiKey && typeof fetch === 'function') {
          try {
            const prompt = [
              `Eres "${bot.name}", bot de "${bot.purpose}" para "${bot.pageName || bot.platform}".`,
              bot.instructions ? `Instrucciones obligatorias: ${bot.instructions}` : '',
              bot.faqs ? `Conocimiento oficial (FAQs / Precios): ${bot.faqs}` : '',
              'Responde en español, breve, amable y sin inventar datos.',
              `Mensaje del cliente: "${text}"`
            ].filter(Boolean).join('\n');

            const geminiRes = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] })
              }
            );
            if (geminiRes.ok) {
              const data = await geminiRes.json();
              replyText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
            }
          } catch (_err) {
            // Respaldo si falla Gemini
          }
        }

        if (!replyText) {
          replyText = `¡Hola! Gracias por escribir a ${bot.pageName || bot.name}. Recibimos tu mensaje y en breve te apoyamos.`;
        }

        bot.runs = (bot.runs || 0) + 1;
        bot.lastRunAt = new Date().toISOString();
        bot.lastResult = `Respondido por WhatsApp a ${from}.`;
      }

      if (metaToken && phoneNumberId && typeof fetch === 'function') {
        await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${metaToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: from,
            type: 'text',
            text: { body: replyText.slice(0, 4000) }
          })
        });
      }
    } catch (_err) {
      // Evita tumbar el servidor ante payloads inesperados
    }
  });

  // Eliminar bot
  router.delete('/api/granja-mundial/bots/:id', guard, (req, res) => {
    const idx = bots.findIndex((x) => x.id === req.params.id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Bot no encontrado' });
    const [removed] = bots.splice(idx, 1);
    res.json({ ok: true, removedId: removed.id });
  });

  return { router, bots };
}

module.exports = { createGranjaMundialModule };

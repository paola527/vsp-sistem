const express = require('express');
const crypto = require('crypto');

function createGeminiAgentStageRouter({ pool, geminiApiKey }) {
  const router = express.Router();
  const ok = (res, data = {}) => res.json({ ok: true, ...data });
  const fail = (res, status, error) => res.status(status).json({ ok: false, error });

  async function initAgentTable() {
    if (!pool) return;
    await pool.query(`
      CREATE TABLE IF NOT EXISTS vsp_page_agents (
        tenant_id TEXT NOT NULL,
        fb_page_id TEXT NOT NULL,
        business_profile TEXT DEFAULT '',
        catalog_and_prices TEXT DEFAULT '',
        faq_and_rules TEXT DEFAULT '',
        whatsapp_handoff TEXT DEFAULT '',
        tone TEXT DEFAULT 'Cercano y profesional',
        daily_reply_limit INT NOT NULL DEFAULT 150,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (tenant_id, fb_page_id)
      );
    `);
  }
  initAgentTable().catch(err => console.error('Agent table error:', err.message));

  router.post('/tenants/:tenantId/creative/gemini-prompt', async (req, res) => {
    const { idea = '', tone = 'Profesional', aspectRatio = '1:1', mode = 'flyer' } = req.body || {};
    if (!idea.trim()) return fail(res, 400, 'Escribe una idea o prompt primero.');

    const key = geminiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
    if (!key) {
      return ok(res, {
        source: 'fallback_local',
        refinedPrompt: `${idea.trim()}. Estilo ${tone}, formato ${aspectRatio}, composición limpia y alto contraste${mode === 'video' ? ', movimiento suave de cámara de 5 segundos' : ', diseño publicitario claro'}.`
      });
    }

    try {
      const instruction = mode === 'video'
        ? `Convierte esta idea en un prompt visual conciso (máx. 125 caracteres) para animación de 5s en formato ${aspectRatio} y tono ${tone}: ${idea.trim()}`
        : `Mejora este texto de flyer publicitario en español (máx. 125 caracteres) con tono ${tone} y proporción ${aspectRatio}: ${idea.trim()}`;

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: instruction }] }] })
      });
      const json = await resp.json().catch(() => null);
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
      if (!resp.ok || !text) {
        return ok(res, {
          source: 'fallback_local',
          refinedPrompt: `${idea.trim()} (${tone}, ${aspectRatio})`
        });
      }
      return ok(res, { source: 'gemini', refinedPrompt: text.slice(0, 130) });
    } catch {
      return ok(res, {
        source: 'fallback_local',
        refinedPrompt: `${idea.trim()} (${tone}, ${aspectRatio})`
      });
    }
  });

  router.post('/tenants/:tenantId/creative/animate-5s', async (req, res) => {
    const { prompt = '', aspectRatio = '1:1', fbPageId = '' } = req.body || {};
    if (!prompt.trim()) return fail(res, 400, 'Falta prompt para animar 5 segundos.');
    const jobId = 'anim_' + crypto.randomUUID().slice(0, 8);
    return ok(res, {
      jobId,
      durationSec: 5,
      aspectRatio,
      fbPageId,
      status: 'ready_preview',
      summary: `Animación de 5s preparada para ${aspectRatio}: ${prompt.trim().slice(0, 80)}`
    });
  });

  router.get('/tenants/:tenantId/page-agents/:fbPageId', async (req, res) => {
    if (!pool) return fail(res, 503, 'PostgreSQL no configurado en STAGE.');
    const q = await pool.query(
      `SELECT business_profile, catalog_and_prices, faq_and_rules, whatsapp_handoff, tone, daily_reply_limit
       FROM vsp_page_agents WHERE tenant_id = $1 AND fb_page_id = $2`,
      [req.params.tenantId, req.params.fbPageId]
    );
    if (!q.rows[0]) return fail(res, 404, 'Agente aún no configurado.');
    return ok(res, { agent: q.rows[0] });
  });

  router.put('/tenants/:tenantId/page-agents/:fbPageId', async (req, res) => {
    if (!pool) return fail(res, 503, 'PostgreSQL no configurado en STAGE.');
    const {
      businessProfile = '',
      catalogAndPrices = '',
      faqAndRules = '',
      whatsappHandoff = '',
      tone = 'Cercano y profesional',
      dailyReplyLimit = 150
    } = req.body || {};
    await pool.query(
      `INSERT INTO vsp_page_agents
        (tenant_id, fb_page_id, business_profile, catalog_and_prices, faq_and_rules, whatsapp_handoff, tone, daily_reply_limit, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
       ON CONFLICT (tenant_id, fb_page_id) DO UPDATE SET
        business_profile = EXCLUDED.business_profile,
        catalog_and_prices = EXCLUDED.catalog_and_prices,
        faq_and_rules = EXCLUDED.faq_and_rules,
        whatsapp_handoff = EXCLUDED.whatsapp_handoff,
        tone = EXCLUDED.tone,
        daily_reply_limit = EXCLUDED.daily_reply_limit,
        updated_at = NOW()`,
      [req.params.tenantId, req.params.fbPageId, businessProfile, catalogAndPrices, faqAndRules, whatsappHandoff, tone, Number(dailyReplyLimit) || 150]
    );
    return ok(res, { saved: true });
  });

  router.post('/tenants/:tenantId/page-agents/:fbPageId/simulate', async (req, res) => {
    const msg = String(req.body?.message || '').trim();
    if (!msg) return fail(res, 400, 'Escribe un mensaje de prueba.');
    let tone = 'Cercano y profesional';
    let whatsapp = '';
    if (pool) {
      const q = await pool.query(
        'SELECT tone, whatsapp_handoff FROM vsp_page_agents WHERE tenant_id = $1 AND fb_page_id = $2',
        [req.params.tenantId, req.params.fbPageId]
      );
      if (q.rows[0]) {
        tone = q.rows[0].tone || tone;
        whatsapp = q.rows[0].whatsapp_handoff || '';
      }
    }
    const handoffText = whatsapp ? ` Si gustas seguimiento directo, escríbenos por WhatsApp al ${whatsapp}.` : '';
    return ok(res, {
      response: `[${tone}] Recibimos tu mensaje sobre "${msg.slice(0, 90)}". Te compartimos información y opciones disponibles.${handoffText}`
    });
  });

  return router;
}

module.exports = { createGeminiAgentStageRouter };

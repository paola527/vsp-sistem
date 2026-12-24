const express = require('express');
const crypto = require('crypto');
const {classifySubject,fidelityContract}=require('./comunity/creative-subject');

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
      return fail(res, 503, 'Gemini no configurado en STAGE.');
    }

    try {
      const instruction = mode === 'video'
        ? `Convierte esta idea en un prompt visual conciso (máx. 125 caracteres) para animación de 5s en formato ${aspectRatio} y tono ${tone}: ${idea.trim()}`
        : `Mejora este texto de flyer publicitario en español (máx. 125 caracteres) con tono ${tone} y proporción ${aspectRatio}: ${idea.trim()}`;

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ contents: [{ parts: [{ text: instruction }] }] })
      });
      const json = await resp.json().catch(() => null);
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
      if (!resp.ok || !text) {
        return fail(res, 502, 'Gemini no devolvió una respuesta válida (HTTP ' + resp.status + ').');
      }
      return ok(res, { source: 'gemini', refinedPrompt: text.slice(0, 130) });
    } catch {
      return fail(res, 502, 'No se pudo contactar a Gemini.');
    }
  });

  // Internal provider, not a public route: credit authority must settle each request.
  router.generateFlyerImage = async ({idea, aspectRatio = '1:1', sourceImage, photo, identity={}, mode, hasLogo=false}) => {
    if (typeof idea !== 'string' || !idea.trim() || idea.length > 2000 || !['1:1','4:5','9:16','16:9'].includes(aspectRatio))
      throw Object.assign(new Error('INVALID_FLYER_INPUT'), {status:400});
    const key = geminiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    const model = process.env.VSP_GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';
    if (!key || !/^gemini-[a-z0-9.-]+$/.test(model)) throw Object.assign(new Error('IMAGE_PROVIDER_NOT_CONFIGURED'), {status:503});
    const {splitStyledIdea}=await import('./comunity/cp16/design.mjs');
    const selection=splitStyledIdea(idea);
    const originalIdea=selection.idea.trim();
    if(!originalIdea)throw Object.assign(new Error('INVALID_FLYER_INPUT'),{status:400});
    const parts=[];
    for(const reference of [sourceImage,photo].filter(Boolean)){
      const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(reference);
      if(!match)throw Object.assign(new Error('INVALID_REFERENCE'),{status:400});
      parts.push({inlineData:{mimeType:match[1],data:match[2]}});
    }
    const styleGuide={
      'Fotografía hiperrealista':'Fotografía de apariencia real con detalle óptico y texturas físicas. Luz: natural o de estudio con sombras creíbles. Color: fiel al sujeto. Composición: encuadre fotográfico con profundidad de campo. Evita: trazos de dibujo, brillos plásticos y adornos gráficos.',
      'Elegante y minimalista':'Diseño sereno y depurado. Luz: suave y difusa. Color: pocos tonos neutros o pastel. Composición: mucho espacio negativo, un solo punto focal y tipografía fina. Evita: efectos, sellos, bandas de color y fondos recargados.',
      'Publicitario moderno':'Diseño comercial contemporáneo de alto impacto. Luz: contrastada y brillante. Color: saturado, en bloques y alto contraste. Composición: diagonales, formas geométricas y titulares grandes y gruesos. Evita: tonos apagados y composición centrada y pasiva.',
      'Ilustración artística':'Lenguaje pictórico expresivo, no un filtro sobre una foto. Luz: interpretada con manchas y capas. Color: paleta de autor armonizada. Composición: pinceladas o trazos visibles y textura de papel o lienzo. Evita: acabado fotográfico.',
      'Caricatura':'Dibujo animado con rasgos exagerados. Luz: sombreado plano de dos o tres tonos. Color: vivo y uniforme. Composición: contornos gruesos y gestos amplios. Evita: realismo fotográfico y degradados complejos.',
      'Lifestyle cinematográfico':'Fotografía comercial con narrativa visual, profundidad e iluminación cinematográfica.',
      'Lifestyle natural HD':'Commercial Lifestyle Photography: escena auténtica, luz natural y detalle fotográfico.',
      'Publicidad Vintage Retro':'Cartel publicitario impreso de época. Luz: plana con sombras de serigrafía. Color: crema, rojo, mostaza y verde apagados. Composición: tipografía retro, marcos y textura de papel envejecido. Evita: acabados digitales brillantes.',
      'Publicidad minimalista premium':'Minimalist Commercial Design de lujo. Luz: de estudio, dirigida, con reflejos controlados. Color: fondo profundo o marfil con un solo acento metálico. Composición: producto protagonista grande, sombra de contacto y tipografía espaciada. Evita: tonos pastel, adornos y más de un bloque de texto de apoyo.'
    };
    const operation=mode==='style_transform'?'style_transform':sourceImage?'content_edit':mode==='fresh_regeneration'?'fresh_regeneration':'create';
    const direction=operation==='style_transform'?'Crea un diseño totalmente nuevo en el estilo elegido. Mantén la información comercial vigente de la idea, no la estética anterior.':sourceImage?'Ejecuta las indicaciones actuales del usuario con prioridad sobre la imagen anterior; conserva solamente lo que corresponda a la edición.':'Desarrolla creativamente la idea como diseño publicitario profesional. Crea una composición nueva e independiente.';
    const classification=await classifySubject(originalIdea);
    parts.push({text:direction+'\nIdea: '+originalIdea+'\n'+(selection.visualStyle?'Estilo: '+selection.visualStyle+'\nDirección visual: '+styleGuide[selection.visualStyle]+'\n':'')+
      'Proporción: '+aspectRatio+'. No añadas textos no solicitados.\n'+
      (sourceImage||photo?'El producto de la foto de referencia es el real: conserva su forma, colores, proporciones, empaque y etiqueta; no lo sustituyas ni lo deformes.\n':'')+
      'Escribe los textos en español con ortografía y acentos correctos, salvo que la idea pida otro idioma o escriba un nombre de otra forma. Cuando haya textos, ordénalos: producto, precio y marca.\n'+
      'Copia precios, cantidades y textos de la idea exactamente como están; no los redondees, cambies ni inventes. Si la idea trae textos, hazlos legibles, con buen contraste y jerarquía; destaca el precio y la llamada a la acción solo cuando vengan en la idea.\n'+
      (hasLogo?'No dibujes ni recrees ningún logotipo, tampoco el que aparezca en la referencia: el logotipo original se coloca después en la esquina inferior derecha, así que déjala despejada.\n'
        :'No inventes ni rediseñes logotipos; si la referencia muestra uno, consérvalo igual.\n')+fidelityContract(classification.category)});
    console.info('[GF-CREATIVE]',JSON.stringify({operation,style:selection.visualStyle||'auto',sourceImage:!!sourceImage,photo:!!photo,aspectRatio,model}));
    const classifier=classification.optimizer;
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(60000),
      headers:{'Content-Type':'application/json','x-goog-api-key':key},
      body:JSON.stringify({contents:[{parts}],generationConfig:{responseModalities:['IMAGE'],imageConfig:{aspectRatio}}})
    });
    if(!response.ok) throw Object.assign(new Error('IMAGE_PROVIDER_HTTP_'+response.status),{status:response.status===429?429:502});
    const data=await response.json();
    const image=data?.candidates?.flatMap(c=>c.content?.parts||[]).find(p=>p.inlineData?.data)?.inlineData;
    if(!image || !['image/png','image/jpeg','image/webp'].includes(image.mimeType) || typeof image.data!=='string' || image.data.length>12000000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data))
      throw Object.assign(new Error('INVALID_IMAGE_PROVIDER_RESPONSE'),{status:502});
    return {mimeType:image.mimeType,base64:image.data,optimizer:classifier};
  };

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

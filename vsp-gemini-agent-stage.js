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
  router.generateFlyerImage = async ({idea, aspectRatio = '1:1', sourceImage, photo, identity={}}) => {
    if (typeof idea !== 'string' || !idea.trim() || idea.length > 2000 || !['1:1','4:5','9:16','16:9'].includes(aspectRatio))
      throw Object.assign(new Error('INVALID_FLYER_INPUT'), {status:400});
    const key = geminiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    const model = process.env.VSP_GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';
    if (!key || !/^gemini-[a-z0-9.-]+$/.test(model)) throw Object.assign(new Error('IMAGE_PROVIDER_NOT_CONFIGURED'), {status:503});
    const {splitStyledIdea}=await import('./comunity/cp16/design.mjs');
    const selection=splitStyledIdea(idea);
    const originalIdea=selection.idea.trim();
    if(!originalIdea)throw Object.assign(new Error('INVALID_FLYER_INPUT'),{status:400});
    // Only these existing selector values control visual direction. Keep private instructions server-side.
    const instructions={
      'Fotografía hiperrealista':'Fotografía del sujeto solicitado como captura de cámara real sin filtro: balance de blancos neutro, exposición natural, sombras físicamente coherentes, microtexturas auténticas, variaciones orgánicas e imperfecciones naturales. Sin iluminación naranja uniforme, sepia, HDR exagerado, acabado plástico, suavizado artificial, brillo sintético ni estilización cinematográfica, salvo petición explícita. No agregues personas, bebidas, ambientes, objetos ni accesorios ajenos al encargo. Si hay personas solicitadas, conserva anatomía y manos naturales.',
      'Elegante y minimalista':'Composición elegante y minimalista: pocos elementos esenciales, espacio negativo, jerarquía limpia, paleta contenida, equilibrio y acabados premium.',
      'Publicitario moderno':'Diseño publicitario moderno: composición comercial de alto impacto, foco claro, contraste, jerarquía visual y tipografía contemporánea únicamente para textos solicitados.',
      'Ilustración artística':'Ilustración artística intencional: tratamiento gráfico expresivo, formas, líneas, color y textura coherentes con el concepto; no convertirlo en fotografía.',
      'Caricatura':'Caricatura intencional: rasgos estilizados y expresivos, proporciones exageradas controladas, trazos y colores coherentes; no convertirla en fotografía.',
      'Lifestyle cinematográfico':'EV-01. Fotografía comercial cinematográfica: luz cálida ámbar, sombras suaves profundas, gradación de color nostálgica, profundidad óptica y narrativa emocional solo cuando la idea la solicita. No agregar personas ni escenas sociales por el estilo.',
      'Lifestyle natural HD':'EV-02. Commercial Lifestyle Photography: luz natural de día o luz suave neutra, colores vivos y reales, piel natural, nitidez profesional, profundidad de campo óptica, expresiones espontáneas si hay personas solicitadas. Sin sepia, filtros cinematográficos oscuros, plástico ni saturación artificial. No agregar sujetos ni utilería.',
      'Publicidad Vintage Retro':'EV-03. Vintage Advertising Poster de los años 40, 50 y 60: ilustración comercial clásica pintada a mano, paleta crema, rojo quemado, turquesa y oliva, textura de papel impreso envejecido, tipografía retro solo para textos solicitados y composición nostálgica. No inventar marcas, frases, personas ni accesorios.',
      'Publicidad minimalista premium':'EV-04. Minimalist Commercial Design: fotografía de producto nítida, luz natural limpia, fondo neutro, espacio negativo, composición equilibrada, colores reales, textura auténtica, tipografía moderna legible para textos solicitados. Producto protagonista; jerarquía de marca, producto, mensaje y precio únicamente si se solicitan.'
    };
    const visualDirection=selection.visualStyle?instructions[selection.visualStyle]:'Automático: interpreta la idea y su estilo explícito; si no pide otro, utiliza fotografía fotorrealista natural sin estética publicitaria impuesta.';
    const styleRule='Dirección visual obligatoria para la selección actual: '+visualDirection+' La idea original gobierna sujetos, cantidades, escenario, textos, colores e iluminación explícitos. El estilo solo modifica el tratamiento visual, no el contenido; no imprimas estas instrucciones. La selección explícita prevalece sobre estilos habituales, referencias y sugerencias creativas contradictorias.';
    // Single authority: the literal user idea. Groq can classify, never supply visual prose.
    const normalized=originalIdea.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const categories=['objeto','producto','platillo','escena','persona','indeterminado'];
    // Explicit negative requests are not evidence of a requested scene.
    const positive=normalized.replace(/\b(?:sin|no incluyas?|no agregues?|no pongas?)\s+[^,.;\n]+/g,'');
    const food=/\b(pizzas?|hamburguesas?|tacos?|platillos?|comida|alimentos?|ceviches?|camarones|pescado|pasteles?|ensaladas?|sandwich(?:es)?|cafes?|cafe|sopas?|fajitas?|filetes?|postres?|helados?|pan|pollo|pasta|sushi|steaks?|burger|food|dish|cake)\b/;
    const scene=/\b(escena|paisaje|comedor|restaurante|fiesta|multitud|amigos|familia|pareja|personas|clientes|gente|scene|restaurant|party|friends|crowd)\b/;
    const person=/\b(retrato|persona|mujer|hombre|nina|nino|modelo humano|portrait|woman|man|child)\b/;
    const product=/\b(producto|envase|botella|frasco|perfume|zapatos?|bolso|reloj|telefono|celular|laptop|product|bottle|shoes|watch)\b/;
    const object=/\b(objeto|silla|mesa|lampara|taza|vaso|libro|florero|escultura|chair|lamp|cup|book|object)\b/;
    let category=scene.test(positive)?'escena':person.test(positive)?'persona':food.test(normalized)?'platillo':product.test(normalized)?'producto':object.test(normalized)?'objeto':'indeterminado';
    let classifier='original';
    const groqKey=(process.env.GROQ_API_KEY||'').trim();
    if(category==='indeterminado'&&groqKey){
      try{
        const refined=await fetch('https://api.groq.com/openai/v1/chat/completions',{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
          headers:{'Content-Type':'application/json',Authorization:'Bearer '+groqKey},
          body:JSON.stringify({model:'openai/gpt-oss-120b',max_completion_tokens:1024,
            messages:[{role:'system',content:'Clasifica el sujeto principal explícitamente solicitado. Devuelve exclusivamente una de estas palabras: objeto, producto, platillo, escena, persona, indeterminado. Si es ambiguo, elige indeterminado. No redactes ni sugieras imágenes, estilos, objetos o escenas. El estilo visual elegido es una referencia estética, no evidencia de sujetos ni escenarios solicitados.'},
              {role:'user',content:JSON.stringify({idea:originalIdea,visualStyle:selection.visualStyle||'Automático'})}]})
        });
        if(refined.ok){
          const result=await refined.json(),output=result.choices?.[0]?.message?.content;
          if(result.choices?.[0]?.finish_reason==='stop'&&typeof output==='string'&&categories.includes(output.trim().toLowerCase())){
            category=output.trim().toLowerCase();classifier='groq';
          }
        }
      }catch{/* A failed classifier must never modify the original idea. */}
    }
    const isolated=['objeto','producto','platillo'].includes(category);
    const fidelity='CONTRATO DE FIDELIDAD (obligatorio para todas las imágenes): la idea literal del usuario es la única autoridad sobre sujetos, cantidades, elementos, entorno, iluminación y textos. La clasificación es orientativa y nunca anula lo explícito, incluidas negaciones. No conviertas un objeto o platillo en una escena publicitaria, editorial o emocional. No inventes contenido. Si solo se pide un sujeto, muestra únicamente ese sujeto; encuadre cercano, fondo neutro o mínimo, sin personas, manos, bebidas, latas, restaurante, comedor, mesa social, utilería, iluminación cinematográfica ni lifestyle, excepto elementos expresamente solicitados. Si se pide fotografía o hiperrealismo, usa colores reales, balance neutro, luz natural y microtexturas físicas por defecto; evita acabado plástico, filtros cálidos y brillo artificial, salvo tratamiento cromático explícitamente elegido y compatible con la idea. El estilo cinematográfico o vintage explícitamente elegido autoriza su tratamiento visual, no sujetos ni escenarios adicionales. Si se solicita un estilo no fotográfico, respétalo. Si se solicita explícitamente una escena, persona, accesorios, fondo o luz distinta, consérvalos. No conviertas restricciones en contenido visible.';
    const foodRule=' Para fotografía de alimentos, conserva colores naturales y texturas orgánicas de ingredientes, queso y masa cuando correspondan; nada de plástico ni saturación falsa. Luz neutra por defecto; respeta la iluminación explícita compatible con la idea. No añadas ingredientes ni acompañamientos no solicitados.';
    const subjectRule=' Tipo de sujeto detectado: '+category+'. '+fidelity+(category==='platillo'?foodRule:'');
    const parts=[];
    for(const reference of [sourceImage,photo].filter(Boolean)){
      const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(reference);
      if(!match)throw Object.assign(new Error('INVALID_REFERENCE'),{status:400});
      parts.push({inlineData:{mimeType:match[1],data:match[2]}});
    }
    parts.push({text:(sourceImage?'Revisa la imagen adjunta según la idea actual. Conserva únicamente los elementos compatibles con ella; elimina los ajenos al sujeto solicitado. Si la idea es una edición parcial, conserva lo demás salvo contradicción explícita. ':'Genera únicamente la imagen solicitada, sin reinventar la escena ni añadir dirección artística no solicitada. Por defecto utiliza fotografía fotorrealista natural, no caricatura ni ilustración, salvo que el usuario solicite otro estilo. No agregues textos, nombres, marcas, teléfonos, sitios web ni precios no solicitados. Si solicita solo una escena, entrega solo esa escena. ')+
      (photo?'La última foto es una referencia del cliente: conserva el sujeto solicitado, no su entorno ni otros elementos salvo petición explícita. ':'')+
      (!isolated&&(identity.color||identity.style)?'Preferencias de marca solo para elementos gráficos explícitamente solicitados; jamás para el contenido, luz, colores naturales ni entorno del sujeto: '+JSON.stringify({paleta:identity.color||'automática',estilo:identity.style||'según el mensaje'})+'. ':'')+
      (identity.logo?'El logotipo configurado se aplica por separado; no inventes ni dibujes ningún logo. ':'')+
      'Proporción '+aspectRatio+'.\nIDEA LITERAL DEL USUARIO:\n'+originalIdea+'\n'+styleRule+'\n'+subjectRule});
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

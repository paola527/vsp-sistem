const express = require('express');
const crypto = require('crypto');
const { GoogleGenAI } = require('@google/genai');

const app = express();
const PORT = process.env.PORT || 3000;

// Guardar rawBody para verificar la firma del webhook de TikTok
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true }));

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, storedHash) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(storedHash, 'hex'));
}

const usersStore = new Map();
const SUPER_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || 'admin@complete.com').toLowerCase();
const SUPER_ADMIN_KEY = process.env.SUPER_ADMIN_KEY || 'complete-admin-2026';

// Contador mensual: redes gratis sin límite vs candado seguro en WhatsApp
const MONTHLY_WHATSAPP_LIMIT = Number(process.env.WHATSAPP_FREE_LIMIT || 1000);
const usageStats = {
  month: new Date().toISOString().slice(0, 7),
  freeNetworks: { tiktok: 0, facebook: 0, instagram: 0, web: 0 },
  whatsapp: 0,
  whatsappLimit: MONTHLY_WHATSAPP_LIMIT,
  alerts: [],
};

function checkMonthRollover() {
  const currentMonth = new Date().toISOString().slice(0, 7);
  if (usageStats.month !== currentMonth) {
    usageStats.month = currentMonth;
    usageStats.freeNetworks = { tiktok: 0, facebook: 0, instagram: 0, web: 0 };
    usageStats.whatsapp = 0;
    usageStats.alerts = [];
  }
}

function recordUsage(channel) {
  checkMonthRollover();
  if (channel === 'whatsapp') {
    usageStats.whatsapp += 1;
    if (usageStats.whatsapp === Math.floor(usageStats.whatsappLimit * 0.8)) {
      usageStats.alerts.push(`Aviso 80%: WhatsApp llegó a ${usageStats.whatsapp} conversaciones este mes.`);
    }
    if (usageStats.whatsapp >= usageStats.whatsappLimit) {
      usageStats.alerts.push(`Candado activo: WhatsApp alcanzó su límite gratuito de ${usageStats.whatsappLimit}.`);
    }
  } else {
    const key = ['tiktok', 'facebook', 'instagram', 'web'].includes(channel) ? channel : 'web';
    usageStats.freeNetworks[key] += 1;
  }
}

function canReplyWhatsApp() {
  checkMonthRollover();
  return usageStats.whatsapp < usageStats.whatsappLimit;
}

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function generateGranjaMundialReply(userMessage, channel = 'web') {
  try {
    if (channel === 'whatsapp' && !canReplyWhatsApp()) {
      return 'Gracias por escribirnos. En un momento un asesor humano continuará tu atención.';
    }
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-lite',
      contents: userMessage,
      config: {
        systemInstruction:
          'Eres el asistente virtual oficial de Granja Mundial. Responde de forma amigable, concisa y útil. Máximo 2-3 oraciones.',
        temperature: 0.7,
      },
    });
    recordUsage(channel);
    return response.text || '¡Hola! Gracias por escribir a Granja Mundial.';
  } catch (error) {
    console.error('Error al generar respuesta con Gemini:', error);
    return '¡Hola! En breve te responderemos.';
  }
}

function requireSuperAdmin(req, res, next) {
  const key = req.headers['x-admin-key'] || req.query.key;
  if (key !== SUPER_ADMIN_KEY) {
    return res.status(401).json({ error: 'Llave de Super Admin inválida.' });
  }
  next();
}

app.get('/', (req, res) => {
  res.status(200).send('Complete SaaS en línea · Usa /admin para el panel.');
});

app.get('/admin', (req, res) => {
  res.status(200).send(`
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Super Admin · Complete</title>
      <script src="https://cdn.tailwindcss.com"></script>
    </head>
    <body class="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6">
      <div class="max-w-4xl mx-auto space-y-5">
        <header class="flex items-center justify-between bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <div>
            <p class="text-[11px] font-bold uppercase tracking-wider text-amber-400">Super Admin</p>
            <h1 class="text-lg font-extrabold text-white">Complete · Medidor en vivo</h1>
          </div>
          <a href="/" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 text-slate-200">Inicio</a>
        </header>
        <section id="keyGate" class="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div class="flex gap-2">
            <input id="adminKeyInput" type="password" placeholder="SUPER_ADMIN_KEY" class="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white" />
            <button onclick="loadAdminData()" class="px-5 py-2.5 rounded-xl font-bold text-sm bg-amber-500 text-slate-950 cursor-pointer">Entrar</button>
          </div>
          <p id="adminErr" class="hidden text-xs text-rose-400"></p>
        </section>
        <section id="adminPanel" class="hidden grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div class="bg-slate-900 border border-emerald-500/40 rounded-2xl p-4">
            <p class="text-xs text-emerald-300">Redes Gratis (FB/IG/TikTok)</p>
            <p id="statFreeMsgs" class="text-2xl font-extrabold text-white mt-1">0</p>
            <p class="text-[11px] text-emerald-400 mt-0.5">Sin límite</p>
          </div>
          <div class="bg-slate-900 border border-amber-500/40 rounded-2xl p-4">
            <p class="text-xs text-amber-300">WhatsApp</p>
            <p id="statWaMsgs" class="text-2xl font-extrabold text-white mt-1">0 / 1000</p>
          </div>
          <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <p class="text-xs text-slate-400">Modelo IA</p>
            <p class="text-sm font-mono text-sky-300 mt-1">gemini-2.5-flash-lite</p>
            <button onclick="resetUsage()" class="mt-2 text-xs font-bold text-amber-400 hover:underline cursor-pointer">Reiniciar mes</button>
          </div>
        </section>
      </div>
      <script>
        let savedKey = '';
        async function loadAdminData() {
          const key = document.getElementById('adminKeyInput').value.trim() || savedKey;
          const res = await fetch('/api/admin/usage', { headers: { 'x-admin-key': key } });
          if (!res.ok) {
            document.getElementById('adminErr').classList.remove('hidden');
            document.getElementById('adminErr').textContent = 'Clave incorrecta.';
            return;
          }
          savedKey = key;
          const u = await res.json();
          document.getElementById('keyGate').classList.add('hidden');
          document.getElementById('adminPanel').classList.remove('hidden');
          const freeTotal = (u.freeNetworks.tiktok || 0) + (u.freeNetworks.facebook || 0) + (u.freeNetworks.instagram || 0) + (u.freeNetworks.web || 0);
          document.getElementById('statFreeMsgs').textContent = freeTotal;
          document.getElementById('statWaMsgs').textContent = u.whatsapp + ' / ' + u.whatsappLimit;
        }
        async function resetUsage() {
          await fetch('/api/admin/usage/reset', { method: 'POST', headers: { 'x-admin-key': savedKey } });
          loadAdminData();
        }
      </script>
    </body>
    </html>
  `);
});

app.get('/api/admin/usage', requireSuperAdmin, (req, res) => {
  checkMonthRollover();
  return res.status(200).json(usageStats);
});

app.post('/api/admin/usage/reset', requireSuperAdmin, (req, res) => {
  usageStats.month = new Date().toISOString().slice(0, 7);
  usageStats.freeNetworks = { tiktok: 0, facebook: 0, instagram: 0, web: 0 };
  usageStats.whatsapp = 0;
  usageStats.alerts = [];
  return res.status(200).json({ reset: true, usage: usageStats });
});

app.post('/api/chat', async (req, res) => {
  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Escribe un mensaje.' });
  const reply = await generateGranjaMundialReply(message, 'web');
  return res.status(200).json({ reply });
});

app.get('/webhook/tiktok', (req, res) => {
  const challenge = req.query.challenge;
  if (challenge) return res.status(200).send(challenge);
  res.status(200).send('OK');
});

app.post('/webhook/tiktok', async (req, res) => {
  res.status(200).json({ status: 'success' });
  const payload = req.body || {};
  const senderId = payload.data?.sender_openid;
  const text = payload.data?.message?.text;
  if (senderId && text) {
    await generateGranjaMundialReply(text, 'tiktok');
  }
});

app.get('/webhook/facebook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const verifyToken = process.env.META_VERIFY_TOKEN || 'complete_meta_2026';
  if (mode === 'subscribe' && token === verifyToken) return res.status(200).send(challenge);
  return res.status(403).send('Forbidden');
});

app.post('/webhook/facebook', async (req, res) => {
  res.status(200).send('EVENT_RECEIVED');
  const body = req.body || {};
  if (body.object === 'page' && Array.isArray(body.entry)) {
    for (const entry of body.entry) {
      for (const event of entry.messaging || []) {
        if (event.sender?.id && event.message?.text) {
          await generateGranjaMundialReply(event.message.text, 'facebook');
        }
      }
    }
  }
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});

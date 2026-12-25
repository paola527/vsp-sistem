// Almacén en memoria para usuarios registrados (correo -> { name, salt, hash, role, createdAt })
// Nota: Para producción permanente en Render, puedes conectarlo después a PostgreSQL o MongoDB.
const usersStore = new Map();
const SUPER_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || 'admin@complete.com').toLowerCase();
const SUPER_ADMIN_KEY = process.env.SUPER_ADMIN_KEY || 'complete-admin-2026';

// Contador mensual de mensajes por canal (redes gratis ilimitadas vs candado seguro en WhatsApp)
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

function verifyPassword(password, salt, storedHash) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(storedHash, 'hex'));
}

// ==========================================
// PÁGINA DE INICIO CON REGISTRO Y LOGIN (/)
// ==========================================
app.get('/', (req, res) => {
  res.status(200).send(`
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Complete · SaaS</title>
      <script src="https://cdn.tailwindcss.com"></script>
    </head>
    <body class="min-h-screen bg-slate-950 text-slate-100">

      <!-- VISTA 0: LANDING PAGE DE COMPLETE -->
      <div id="landingView" class="min-h-screen flex flex-col">
        <header class="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur sticky top-0 z-20">
          <div class="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
            <div class="flex items-center gap-2.5">
              <div class="w-9 h-9 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center justify-center text-sm shadow-lg shadow-emerald-500/20">
                C
              </div>
              <span class="text-lg font-extrabold tracking-tight text-white">Complete</span>
            </div>
            <div class="flex items-center gap-2">
              <a href="/admin" class="hidden sm:inline-block px-3 py-2 rounded-xl text-xs font-semibold text-amber-300 hover:bg-amber-500/10 transition">
                Super Admin
              </a>
              <button onclick="showAuth('login')" class="px-4 py-2 rounded-xl text-xs font-semibold text-slate-200 hover:text-white border border-slate-800 hover:border-slate-700 transition cursor-pointer">
                Iniciar sesión
              </button>
              <button onclick="showAuth('register')" class="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer">
                Crear cuenta
              </button>
            </div>
          </div>
        </header>

        <main class="flex-1">
          <!-- Hero -->
          <section class="max-w-6xl mx-auto px-4 pt-16 pb-14 text-center space-y-6">
            <div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
              <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              Un mundo total de tecnología a tu alcance
            </div>
            <h1 class="text-4xl sm:text-6xl font-extrabold tracking-tight text-white max-w-3xl mx-auto leading-tight">
              Automatiza tus redes y clientes con <span class="text-emerald-400">IA en un solo lugar</span>
            </h1>
            <p class="text-base sm:text-lg text-slate-400 max-w-2xl mx-auto">
              Conecta TikTok, YouTube y tu asistente inteligente con Gemini desde un panel SaaS rápido, seguro y listo para escalar.
            </p>
            <div class="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button onclick="showAuth('register')" class="w-full sm:w-auto px-7 py-3.5 rounded-2xl font-bold text-sm bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/20 transition cursor-pointer">
                Empezar gratis ahora →
              </button>
              <button onclick="showAuth('login')" class="w-full sm:w-auto px-7 py-3.5 rounded-2xl font-semibold text-sm bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition cursor-pointer">
                Ya tengo cuenta
              </button>
            </div>
          </section>

          <!-- Características -->
          <section class="max-w-6xl mx-auto px-4 py-10 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div class="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 space-y-2">
              <div class="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 font-bold">
                IA
              </div>
              <h3 class="text-base font-bold text-white">Asistente con Gemini</h3>
              <p class="text-sm text-slate-400">Responde mensajes de clientes 24/7 con respuestas naturales, rápidas y personalizadas.</p>
            </div>
            <div class="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 space-y-2">
              <div class="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 font-bold">
                API
              </div>
              <h3 class="text-base font-bold text-white">TikTok, YouTube &amp; Facebook</h3>
              <p class="text-sm text-slate-400">Webhooks verificados y conexión segura para contestar Messenger, comentarios y DMs.</p>
            </div>
            <div class="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 space-y-2">
              <div class="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 font-bold">
                ADS
              </div>
              <h3 class="text-base font-bold text-white">Meta Ads &amp; Leads</h3>
              <p class="text-sm text-slate-400">Captura leads de tus anuncios y respóndeles al instante desde tu panel SaaS.</p>
            </div>
          </section>
        </main>

        <footer class="border-t border-slate-800/80 py-6 mt-8">
          <div class="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <p>© 2026 Complete · Un mundo total de tecnología a tu alcance.</p>
            <div class="flex items-center gap-4">
              <a href="/terms" class="hover:text-slate-300">Términos</a>
              <a href="/privacy" class="hover:text-slate-300">Privacidad</a>
              <a href="/admin" class="hover:text-amber-300">Super Admin</a>
            </div>
          </div>
        </footer>
      </div>

      <!-- VISTA 1: LOGIN / REGISTRO -->
      <div id="authView" class="hidden min-h-screen flex flex-col items-center justify-center p-4">
        <main class="w-full max-w-md space-y-6">
          <div class="text-center space-y-2">
            <button onclick="showLanding()" class="text-xs text-slate-400 hover:text-white mb-1 inline-block cursor-pointer">
              ← Volver al inicio
            </button>
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-semibold">
              <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              SaaS Platform · v1.0
            </div>
            <h1 class="text-4xl font-extrabold tracking-tight text-white">Complete</h1>
            <p class="text-sm text-slate-400">Un mundo total de tecnología a tu alcance</p>
          </div>

          <section class="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl">
            <div class="flex bg-slate-950 p-1 rounded-xl border border-slate-800 mb-5">
              <button id="tabLogin" onclick="switchTab('login')" class="flex-1 py-2 text-xs font-bold rounded-lg bg-emerald-500 text-slate-950 transition cursor-pointer">
                Iniciar sesión
              </button>
              <button id="tabRegister" onclick="switchTab('register')" class="flex-1 py-2 text-xs font-bold rounded-lg text-slate-400 hover:text-white transition cursor-pointer">
                Registrarse
              </button>
            </div>

            <form id="authForm" onsubmit="handleAuth(event)" class="space-y-4">
              <div id="nameGroup" class="hidden">
                <label class="block text-xs font-medium text-slate-300 mb-1">Nombre completo</label>
                <input id="nameInput" type="text" placeholder="Ej. Eduardo Pérez" class="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-400" />
              </div>

              <div>
                <label class="block text-xs font-medium text-slate-300 mb-1">Correo electrónico</label>
                <input id="emailInput" type="email" required placeholder="tu@correo.com" class="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-400" />
              </div>

              <div>
                <label class="block text-xs font-medium text-slate-300 mb-1">Contraseña</label>
                <input id="passwordInput" type="password" required minlength="6" placeholder="Mínimo 6 caracteres" class="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-400" />
              </div>

              <button id="submitBtn" type="submit" class="w-full py-3 rounded-xl font-bold text-sm bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer">
                Entrar a mi cuenta
              </button>
            </form>

            <div id="authMessage" class="hidden mt-4 p-3 rounded-xl text-xs font-medium"></div>
          </section>
        </main>
      </div>

      <!-- VISTA 2: DASHBOARD SAAS (Tras iniciar sesión) -->
      <div id="dashboardView" class="hidden min-h-screen flex flex-col">
        <!-- Barra superior -->
        <header class="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-10">
          <div class="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
            <div class="flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center justify-center text-sm">
                C
              </div>
              <div>
                <h2 class="text-sm font-bold text-white leading-none">Complete</h2>
                <p id="userBadge" class="text-[11px] text-slate-400 mt-0.5">Panel SaaS</p>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <a href="/admin" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition">
                Super Admin
              </a>
              <button onclick="logout()" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer">
                Cerrar sesión
              </button>
            </div>
          </div>
        </header>

        <!-- Contenido principal -->
        <main class="max-w-5xl w-full mx-auto px-4 py-6 space-y-6 flex-1">
          <!-- KPIs / Estado -->
          <section class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p class="text-[11px] text-slate-400">Bot IA (Gemini)</p>
              <p class="text-sm font-bold text-emerald-400 mt-1">● En línea</p>
            </div>
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p class="text-[11px] text-slate-400">TikTok Webhook</p>
              <p class="text-sm font-bold text-emerald-400 mt-1">● Conectado</p>
            </div>
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p class="text-[11px] text-slate-400">Facebook / IG</p>
              <p class="text-sm font-bold text-blue-400 mt-1">● Listo (Webhook)</p>
            </div>
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p class="text-[11px] text-slate-400">Meta Ads / Leads</p>
              <p class="text-sm font-bold text-indigo-400 mt-1">● Auto-respuesta</p>
            </div>
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p class="text-[11px] text-slate-400">YouTube OAuth</p>
              <a href="/auth/youtube" class="text-sm font-bold text-sky-400 hover:underline mt-1 inline-block">Conectar →</a>
            </div>
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p class="text-[11px] text-slate-400">Legal</p>
              <div class="flex gap-2 mt-1 text-xs font-semibold">
                <a href="/terms" class="text-slate-300 hover:text-white underline">Terms</a>
                <a href="/privacy" class="text-slate-300 hover:text-white underline">Privacy</a>
              </div>
            </div>
          </section>

          <!-- Probador de Bot IA en vivo -->
          <section class="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
            <div class="flex items-center justify-between">
              <div>
                <h3 class="text-base font-bold text-white">Asistente IA · Prueba en vivo</h3>
                <p class="text-xs text-slate-400">Escribe un mensaje como cliente para probar la respuesta de Gemini.</p>
              </div>
              <span class="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                gemini-2.5-flash-lite
              </span>
            </div>

            <div id="chatLog" class="bg-slate-950 border border-slate-800 rounded-2xl p-4 h-60 overflow-y-auto space-y-3 text-sm">
              <div class="bg-slate-900 border border-slate-800 rounded-2xl rounded-tl-sm px-3.5 py-2.5 max-w-[85%] text-slate-200">
                ¡Hola! Soy el asistente de <strong>Complete</strong>. Escribe cualquier pregunta para probar tu bot.
              </div>
            </div>

            <form onsubmit="sendChat(event)" class="flex gap-2">
              <input id="chatInput" type="text" required placeholder="Ej. ¿Qué horarios manejan?" class="flex-1 px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-400" />
              <button id="chatBtn" type="submit" class="px-5 py-2.5 rounded-xl font-bold text-sm bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer">
                Enviar
              </button>
            </form>
          </section>
        </main>
      </div>

      <script>
        let currentMode = 'login';

        function showLanding() {
          document.getElementById('landingView').classList.remove('hidden');
          document.getElementById('authView').classList.add('hidden');
          document.getElementById('dashboardView').classList.add('hidden');
        }

        function showAuth(mode) {
          document.getElementById('landingView').classList.add('hidden');
          document.getElementById('authView').classList.remove('hidden');
          document.getElementById('dashboardView').classList.add('hidden');
          switchTab(mode || 'login');
        }

        function switchTab(mode) {
          currentMode = mode;
          const isLogin = mode === 'login';
          document.getElementById('tabLogin').className = isLogin
            ? 'flex-1 py-2 text-xs font-bold rounded-lg bg-emerald-500 text-slate-950 transition cursor-pointer'
            : 'flex-1 py-2 text-xs font-bold rounded-lg text-slate-400 hover:text-white transition cursor-pointer';
          document.getElementById('tabRegister').className = !isLogin
            ? 'flex-1 py-2 text-xs font-bold rounded-lg bg-emerald-500 text-slate-950 transition cursor-pointer'
            : 'flex-1 py-2 text-xs font-bold rounded-lg text-slate-400 hover:text-white transition cursor-pointer';

          document.getElementById('nameGroup').classList.toggle('hidden', isLogin);
          document.getElementById('submitBtn').textContent = isLogin ? 'Entrar a mi cuenta' : 'Crear cuenta';
          document.getElementById('authMessage').classList.add('hidden');
        }

        function openDashboard(user) {
          document.getElementById('landingView').classList.add('hidden');
          document.getElementById('authView').classList.add('hidden');
          document.getElementById('dashboardView').classList.remove('hidden');
          document.getElementById('userBadge').textContent = (user.name || 'Usuario') + ' · ' + (user.email || '');
          localStorage.setItem('complete_user', JSON.stringify(user));
        }

        function logout() {
          localStorage.removeItem('complete_user');
          document.getElementById('dashboardView').classList.add('hidden');
          document.getElementById('authView').classList.add('hidden');
          document.getElementById('landingView').classList.remove('hidden');
          document.getElementById('authForm').reset();
          document.getElementById('authMessage').classList.add('hidden');
        }

        async function handleAuth(e) {
          e.preventDefault();
          const name = document.getElementById('nameInput').value.trim();
          const email = document.getElementById('emailInput').value.trim();
          const password = document.getElementById('passwordInput').value;
          const msgBox = document.getElementById('authMessage');

          const endpoint = currentMode === 'login' ? '/api/login' : '/api/register';
          try {
            const res = await fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name, email, password }),
            });
            const data = await res.json();
            msgBox.classList.remove('hidden');
            if (res.ok) {
              openDashboard(data.user || { name: name || 'Usuario', email });
            } else {
              msgBox.className = 'mt-4 p-3 rounded-xl text-xs font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30';
              msgBox.textContent = data.error || 'Ocurrió un error.';
            }
          } catch (err) {
            msgBox.classList.remove('hidden');
            msgBox.className = 'mt-4 p-3 rounded-xl text-xs font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30';
            msgBox.textContent = 'Error de conexión con el servidor.';
          }
        }

        async function sendChat(e) {
          e.preventDefault();
          const input = document.getElementById('chatInput');
          const btn = document.getElementById('chatBtn');
          const log = document.getElementById('chatLog');
          const text = input.value.trim();
          if (!text) return;

          const userBubble = document.createElement('div');
          userBubble.className = 'bg-emerald-500 text-slate-950 font-medium rounded-2xl rounded-tr-sm px-3.5 py-2.5 max-w-[85%] ml-auto';
          userBubble.textContent = text;
          log.appendChild(userBubble);
          input.value = '';
          btn.disabled = true;
          btn.textContent = '...';
          log.scrollTop = log.scrollHeight;

          try {
            const res = await fetch('/api/chat', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ message: text }),
            });
            const data = await res.json();
            const botBubble = document.createElement('div');
            botBubble.className = 'bg-slate-900 border border-slate-800 rounded-2xl rounded-tl-sm px-3.5 py-2.5 max-w-[85%] text-slate-200';
            botBubble.textContent = data.reply || 'Sin respuesta.';
            log.appendChild(botBubble);
          } catch (err) {
            const errBubble = document.createElement('div');
            errBubble.className = 'bg-rose-500/15 border border-rose-500/30 rounded-2xl px-3.5 py-2.5 max-w-[85%] text-rose-300 text-xs';
            errBubble.textContent = 'Error al conectar con la IA.';
            log.appendChild(errBubble);
          } finally {
            btn.disabled = false;
            btn.textContent = 'Enviar';
            log.scrollTop = log.scrollHeight;
          }
        }

        // Restaurar sesión guardada en el navegador
        const saved = localStorage.getItem('complete_user');
        if (saved) {
          try { openDashboard(JSON.parse(saved)); } catch (_) {}
        }
      </script>
    </body>
    </html>
  `);
});

// ==========================================
// ENDPOINTS DE REGISTRO, LOGIN Y CHAT IA
// ==========================================
app.post('/api/register', (req, res) => {
  const { name, email, password } = req.body || {};
  const normalizedEmail = String(email || '').trim().toLowerCase();

  if (!normalizedEmail || !password || String(password).length < 6) {
    return res.status(400).json({ error: 'Ingresa un correo válido y una contraseña de al menos 6 caracteres.' });
  }
  if (usersStore.has(normalizedEmail)) {
    return res.status(409).json({ error: 'Este correo ya está registrado.' });
  }

  const userName = String(name || 'Usuario').trim();
  const { salt, hash } = hashPassword(String(password));
  const role = normalizedEmail === SUPER_ADMIN_EMAIL ? 'super_admin' : 'user';
  usersStore.set(normalizedEmail, {
    name: userName,
    salt,
    hash,
    role,
    createdAt: new Date().toISOString(),
  });

  console.log('Nuevo usuario registrado:', normalizedEmail);
  return res.status(201).json({
    message: `¡Cuenta creada con éxito para ${normalizedEmail}!`,
    user: { name: userName, email: normalizedEmail, role },
  });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const user = usersStore.get(normalizedEmail);

  if (!user || !password || !verifyPassword(String(password), user.salt, user.hash)) {
    return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
  }

  return res.status(200).json({
    message: `¡Bienvenido de nuevo, ${user.name}!`,
    user: { name: user.name, email: normalizedEmail, role: user.role || 'user' },
  });
});

// ==========================================
// MÓDULO SUPER ADMIN (/admin y /api/admin/*)
// ==========================================
function requireSuperAdmin(req, res, next) {
  const key = req.headers['x-admin-key'] || req.query.key;
  if (key !== SUPER_ADMIN_KEY) {
    return res.status(401).json({ error: 'Llave de Super Admin inválida.' });
  }
  next();
}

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
            <p class="text-[11px] font-bold uppercase tracking-wider text-amber-400">Módulo Super Admin</p>
            <h1 class="text-lg font-extrabold text-white">Complete · Control Total</h1>
          </div>
          <a href="/" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700">← Volver</a>
        </header>

        <section id="keyGate" class="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <p class="text-xs text-slate-400">Ingresa tu clave de Super Admin (<code class="text-amber-300">SUPER_ADMIN_KEY</code>).</p>
          <div class="flex gap-2">
            <input id="adminKeyInput" type="password" placeholder="Clave de Super Admin" class="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white" />
            <button onclick="loadAdminData()" class="px-5 py-2.5 rounded-xl font-bold text-sm bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer">Entrar</button>
          </div>
          <p id="adminErr" class="hidden text-xs text-rose-400"></p>
        </section>

        <section id="adminPanel" class="hidden space-y-4">
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p class="text-[11px] text-slate-400">Usuarios registrados</p>
              <p id="statUsers" class="text-2xl font-extrabold text-emerald-400 mt-1">0</p>
            </div>
            <div class="bg-slate-900 border border-emerald-500/40 rounded-2xl p-4">
              <p class="text-[11px] text-emerald-300">Redes Gratis (FB/IG/TikTok)</p>
              <p id="statFreeMsgs" class="text-2xl font-extrabold text-white mt-1">0</p>
              <p class="text-[10px] text-emerald-400 mt-0.5">Interacción sin límite</p>
            </div>
            <div class="bg-slate-900 border border-amber-500/40 rounded-2xl p-4">
              <p class="text-[11px] text-amber-300">WhatsApp (Límite 1,000)</p>
              <p id="statWaMsgs" class="text-2xl font-extrabold text-white mt-1">0 / 1000</p>
              <p id="statWaStatus" class="text-[10px] text-emerald-400 mt-0.5">Dentro del plan gratis</p>
            </div>
            <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <p class="text-[11px] text-slate-400">Modelo IA activo</p>
              <p class="text-xs font-mono text-sky-300 mt-2">gemini-2.5-flash-lite</p>
              <button onclick="resetUsage()" class="mt-2 text-[10px] font-bold text-amber-400 hover:underline cursor-pointer">Reiniciar mes</button>
            </div>
          </div>

          <div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div class="p-4 border-b border-slate-800 flex items-center justify-between">
              <h2 class="text-sm font-bold text-white">Usuarios</h2>
              <button onclick="loadAdminData()" class="text-xs text-emerald-400 hover:underline cursor-pointer">Actualizar</button>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs">
                <thead class="bg-slate-950 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th class="px-4 py-3">Nombre</th>
                    <th class="px-4 py-3">Correo</th>
                    <th class="px-4 py-3">Rol</th>
                    <th class="px-4 py-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody id="usersTableBody" class="divide-y divide-slate-800"></tbody>
              </table>
            </div>
          </div>
        </section>
      </div>

      <script>
        let savedKey = '';
        async function loadAdminData() {
          const inputKey = document.getElementById('adminKeyInput').value.trim();
          const key = inputKey || savedKey;
          const err = document.getElementById('adminErr');
          const res = await fetch('/api/admin/users', { headers: { 'x-admin-key': key } });
          if (!res.ok) {
            err.classList.remove('hidden');
            err.textContent = 'Clave incorrecta.';
            return;
          }
          savedKey = key;
          err.classList.add('hidden');
          document.getElementById('keyGate').classList.add('hidden');
          document.getElementById('adminPanel').classList.remove('hidden');

          const data = await res.json();
          document.getElementById('statUsers').textContent = data.users.length;
          const usageRes = await fetch('/api/admin/usage', { headers: { 'x-admin-key': key } });
          if (usageRes.ok) {
            const u = await usageRes.json();
            const freeTotal = (u.freeNetworks.tiktok || 0) + (u.freeNetworks.facebook || 0) + (u.freeNetworks.instagram || 0) + (u.freeNetworks.web || 0);
            document.getElementById('statFreeMsgs').textContent = freeTotal;
            document.getElementById('statWaMsgs').textContent = u.whatsapp + ' / ' + u.whatsappLimit;
            const waStatus = document.getElementById('statWaStatus');
            if (u.whatsapp >= u.whatsappLimit) {
              waStatus.textContent = 'Candado seguro activo';
              waStatus.className = 'text-[10px] text-rose-400 mt-0.5 font-bold';
            } else if (u.whatsapp >= Math.floor(u.whatsappLimit * 0.8)) {
              waStatus.textContent = 'Alerta: 80% alcanzado';
              waStatus.className = 'text-[10px] text-amber-400 mt-0.5 font-bold';
            } else {
              waStatus.textContent = 'Dentro del plan gratis';
              waStatus.className = 'text-[10px] text-emerald-400 mt-0.5';
            }
          }
          const tbody = document.getElementById('usersTableBody');
          tbody.innerHTML = data.users.map(u => \`
            <tr>
              <td class="px-4 py-3 font-medium text-white">\${u.name}</td>
              <td class="px-4 py-3 text-slate-300">\${u.email}</td>
              <td class="px-4 py-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-semibold \${u.role === 'super_admin' ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-300'}">\${u.role}</span></td>
              <td class="px-4 py-3 text-right">
                <button onclick="deleteUser('\${u.email}')" class="text-rose-400 hover:underline cursor-pointer">Eliminar</button>
              </td>
            </tr>
          \`).join('') || '<tr><td colspan="4" class="px-4 py-6 text-center text-slate-500">Sin usuarios registrados aún.</td></tr>';
        }

        async function deleteUser(email) {
          await fetch('/api/admin/users/' + encodeURIComponent(email), {
            method: 'DELETE',
            headers: { 'x-admin-key': savedKey }
          });
          loadAdminData();
        }

        async function resetUsage() {
          await fetch('/api/admin/usage/reset', {
            method: 'POST',
            headers: { 'x-admin-key': savedKey }
          });
          loadAdminData();
        }
      </script>
    </body>
    </html>
  `);
});

app.get('/api/admin/users', requireSuperAdmin, (req, res) => {
  const users = Array.from(usersStore.entries()).map(([email, u]) => ({
    email,
    name: u.name,
    role: u.role || 'user',
    createdAt: u.createdAt || null,
  }));
  return res.status(200).json({ total: users.length, users });
});

app.delete('/api/admin/users/:email', requireSuperAdmin, (req, res) => {
  const targetEmail = String(req.params.email || '').trim().toLowerCase();
  if (!usersStore.has(targetEmail)) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }
  usersStore.delete(targetEmail);
  return res.status(200).json({ deleted: targetEmail });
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
  if (!message) {
    return res.status(400).json({ error: 'Escribe un mensaje.' });
  }
  const reply = await generateGranjaMundialReply(message, 'web');
  return res.status(200).json({ reply });
});

// Inicializar cliente de Gemini
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

/**
 * Función auxiliar para verificar la firma del webhook de TikTok (Seguridad)
 * TikTok envía un header 'tiktok-signature' con un hash HMAC-SHA256.
 */
function verifyTikTokSignature(req) {
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  if (!clientSecret) {
    return true;
  }

  const signatureHeader = req.headers['tiktok-signature'];
  if (!signatureHeader || !req.rawBody) {
    return false;
  }

  const hmac = crypto.createHmac('sha256', clientSecret);
  hmac.update(req.rawBody);
  const expectedSignature = hmac.digest('hex');

  return crypto.timingSafeEqual(
    Buffer.from(signatureHeader),
    Buffer.from(expectedSignature)
  );
}

/**
 * 1. Genera una respuesta inteligente usando Gemini Flash-Lite (ultra económico) para el bot de Granja Mundial.
 */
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
          'Eres el asistente virtual oficial de Granja Mundial. Responde de forma amigable, concisa y útil a los mensajes de los clientes. Mantén tus respuestas breves (máximo 2-3 oraciones) para que sean fáciles de leer en un chat móvil. Cuando sea natural, invita al cliente a seguir interactuando o preguntar más.',
        temperature: 0.7,
      },
    });

    recordUsage(channel);
    return response.text || '¡Hola! Gracias por escribir a Granja Mundial. ¿En qué te podemos ayudar?';
  } catch (error) {
    console.error('Error al generar respuesta con Gemini:', error);
    return '¡Hola! En este momento estamos teniendo mucha actividad en la granja. En breve te responderemos.';
  }
}

/**
 * 2. Envía un mensaje de vuelta al usuario usando la API oficial de TikTok.
 */
async function sendTikTokMessage(recipientOpenId, text) {
  const accessToken = process.env.TIKTOK_ACCESS_TOKEN;
  if (!accessToken) {
    console.warn('TIKTOK_ACCESS_TOKEN no configurado. Mensaje simulado:', {
      to: recipientOpenId,
      text,
    });
    return;
  }

  try {
    const response = await fetch('https://open.tiktokapis.com/v2/im/message/send/', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient_openid: recipientOpenId,
        message: {
          message_type: 'TEXT',
          content: {
            text: text,
          },
        },
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      console.error('Error en la API de TikTok:', data);
    } else {
      console.log(`Respuesta enviada a ${recipientOpenId} en TikTok correctamente.`);
    }
  } catch (error) {
    console.error('Error de red al enviar mensaje a TikTok:', error);
  }
}

// ==========================================
// VERIFICACIÓN DE PROPIEDAD DE TIKTOK
// ==========================================
app.get('/tiktoknKd0yo822nZJ9r5epSFy1Zu4rWlkyI9C.txt', (req, res) => {
  res
    .status(200)
    .type('text/plain')
    .send('tiktok-developers-site-verification=nKd0yo822nZJ9r5epSFy1Zu4rWlkyI9C');
});

// ==========================================
// RUTAS LEGALES REQUERIDAS POR TIKTOK
// ==========================================

app.get('/terms', (req, res) => {
  res.status(200).send(`
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Términos de Servicio - Granja Mundial</title>
      <style>
        body { font-family: system-ui, sans-serif; max-width: 800px; margin: 40px auto; padding: 0 20px; line-height: 1.6; color: #1e293b; }
        h1 { color: #0f172a; }
      </style>
    </head>
    <body>
      <h1>Términos de Servicio – Granja Mundial Bot</h1>
      <p><strong>Última actualización:</strong> Diciembre 2026</p>
      <p>Al interactuar con el asistente automatizado de <strong>Granja Mundial</strong> a través de TikTok, aceptas los siguientes términos:</p>
      <ul>
        <li><strong>Propósito:</strong> El bot proporciona atención al cliente, información y respuestas automatizadas mediante inteligencia artificial.</li>
        <li><strong>Uso aceptable:</strong> Te comprometes a no enviar contenido ilegal, ofensivo ni spam.</li>
        <li><strong>Disponibilidad:</strong> El servicio se ofrece tal cual y puede experimentar interrupciones temporales por mantenimiento.</li>
      </ul>
      <p>Para dudas o soporte, contáctanos a través de nuestros canales oficiales de Granja Mundial.</p>
    </body>
    </html>
  `);
});

app.get('/privacy', (req, res) => {
  res.status(200).send(`
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Política de Privacidad - Granja Mundial</title>
      <style>
        body { font-family: system-ui, sans-serif; max-width: 800px; margin: 40px auto; padding: 0 20px; line-height: 1.6; color: #1e293b; }
        h1 { color: #0f172a; }
      </style>
    </head>
    <body>
      <h1>Política de Privacidad – Granja Mundial Bot</h1>
      <p><strong>Última actualización:</strong> Diciembre 2026</p>
      <p>En <strong>Granja Mundial</strong> respetamos tu privacidad. Esta política explica cómo manejamos la información cuando interactúas con nuestro bot en TikTok:</p>
      <ul>
        <li><strong>Datos que recibimos:</strong> Únicamente tu identificador de usuario de TikTok (OpenID) y el texto del mensaje que nos envías.</li>
        <li><strong>Uso de los datos:</strong> Usamos el texto del mensaje exclusivamente para generar una respuesta mediante IA y enviártela de vuelta.</li>
        <li><strong>Compartición y almacenamiento:</strong> No vendemos ni compartimos tus datos personales con terceros ajenos a la operación del servicio de respuesta.</li>
        <li><strong>Eliminación de datos:</strong> Puedes solicitar la eliminación de cualquier registro enviando un mensaje directo a nuestra cuenta oficial.</li>
      </ul>
    </body>
    </html>
  `);
});

// ==========================================
// RUTAS DEL WEBHOOK DE TIKTOK
// ==========================================

app.get('/webhook/tiktok', (req, res) => {
  const challenge = req.query.challenge;
  if (challenge) {
    console.log('Validación de Webhook de TikTok recibida:', challenge);
    return res.status(200).send(challenge);
  }
  res.status(200).send('OK');
});

app.post('/webhook/tiktok', async (req, res) => {
  try {
    if (!verifyTikTokSignature(req)) {
      console.warn('Firma de Webhook de TikTok inválida.');
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const payload = req.body;
    console.log('Evento de TikTok recibido:', JSON.stringify(payload, null, 2));

    res.status(200).json({ status: 'success' });

    const event = payload.event;
    if (event === 'message' || event === 'direct_message') {
      const senderId = payload.data?.sender_openid;
      const text = payload.data?.message?.text;

      if (senderId && text) {
        console.log(`Mensaje de TikTok de ${senderId}: "${text}"`);
        const aiReply = await generateGranjaMundialReply(text, 'tiktok');
        console.log(`Respuesta de Granja Mundial Bot: "${aiReply}"`);
        await sendTikTokMessage(senderId, aiReply);
      }
    }
  } catch (error) {
    console.error('Error en Webhook de TikTok:', error);
    if (!res.headersSent) {
      res.status(500).send('Internal Server Error');
    }
  }
});

// ==========================================
// RUTAS DEL WEBHOOK DE FACEBOOK / MESSENGER / ADS (META)
// ==========================================

app.get('/webhook/facebook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const verifyToken = process.env.META_VERIFY_TOKEN || 'complete_meta_2026';

  if (mode === 'subscribe' && token === verifyToken) {
    console.log('Webhook de Facebook/Meta verificado correctamente.');
    return res.status(200).send(challenge);
  }
  return res.status(403).send('Forbidden');
});

app.post('/webhook/facebook', async (req, res) => {
  try {
    const body = req.body;
    res.status(200).send('EVENT_RECEIVED');

    if (body.object === 'page' && Array.isArray(body.entry)) {
      for (const entry of body.entry) {
        const messagingEvents = entry.messaging || [];
        for (const event of messagingEvents) {
          const senderId = event.sender?.id;
          const text = event.message?.text;
          if (senderId && text) {
            console.log(`Mensaje de Facebook/Messenger de ${senderId}: "${text}"`);
            const aiReply = await generateGranjaMundialReply(text, 'facebook');
            await sendFacebookMessage(senderId, aiReply);
          }
        }
      }
    }
  } catch (error) {
    console.error('Error en Webhook de Facebook/Meta:', error);
  }
});

async function sendFacebookMessage(recipientId, text) {
  const pageAccessToken = process.env.META_PAGE_ACCESS_TOKEN;
  if (!pageAccessToken) {
    console.warn('META_PAGE_ACCESS_TOKEN no configurado. Respuesta simulada a Facebook:', { recipientId, text });
    return;
  }

  try {
    await fetch(`https://graph.facebook.com/v20.0/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: { id: recipientId },
        message: { text },
      }),
    });
  } catch (err) {
    console.error('Error al enviar mensaje a Facebook Messenger:', err);
  }
}

// Iniciar el servidor
app.listen(PORT, () => {
  console.log(`Servidor Webhook de TikTok corriendo en http://localhost:${PORT}`);
});

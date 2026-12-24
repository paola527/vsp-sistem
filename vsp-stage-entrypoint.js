// Stage kill switch before any provider module loads.
process.env.VSP_KIMI_CREATIVE='false';
const express = require('express');
const path = require('path');
const { Pool } = require('pg');
const { attachUnifiedStage } = require('./vsp-stage-unified-wiring');

function createStageApp() {
  const app = express();
  const pool = process.env.DATABASE_URL
    ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
    : null;
  // Stripe signatures require the exact raw bytes, before any JSON parser.
  require('./comunity/stripe-test').mountWebhook(app, pool);
  require('./comunity/stage-meta-webhook').mountMetaWebhook(app, { whatsappDispatch: body=>require('./comunity/stage-publication-engine').recordWhatsappEvents(pool,body), dispatch: require('./comunity/stage-agent-dispatch').createDispatcher({ pool, generate: require('./vsp-stage-unified-wiring').simulateWithGemini }) });
  app.use(express.json({ limit: '15mb' }));

  attachUnifiedStage({
    app,
    pool,
    bridgeBaseUrl: process.env.PAOLA_BRIDGE_URL || '',
    bridgeToken: process.env.PAOLA_BRIDGE_TOKEN || '',
    geminiApiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ''
  });

  // Minimal STAGE diagnostic; never return credentials, database names or tenant data.
  app.get(['/health','/status','/api/status'], async (_req,res)=>{
    const result=await require('./comunity/stage-health').stageHealth(pool);
    return res.set('Cache-Control','no-store').status(result.ok?200:503).json(result);
  });

  // Explicit allowlist: expose only the STAGE adapter, not repository files.
  app.get('/vsp-comunity-reorganization-stage.js', (_req, res) => {
    res.set('Cache-Control','no-store');
    res.set('X-Content-Type-Options','nosniff');
    res.type('application/javascript');
    res.sendFile(path.join(__dirname,'vsp-comunity-reorganization-stage.js'));
  });

  app.get('/terms.html', (_req,res) => res.set('X-Content-Type-Options','nosniff').type('html').send("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Terms of Service | Comunity VSP</title><body style=\"font:18px/1.6 system-ui;max-width:760px;margin:40px auto;padding:20px;color:#1f4f3b\"><h1>Terms of Service</h1><h2>Comunity VSP — STAGE</h2><p>Comunity VSP provides a web dashboard for connecting authorized social media accounts. This STAGE service is for testing; availability and features may change. Only connect accounts you are authorized to manage and comply with applicable platform terms and laws. Do not use the service to access other users' accounts, send spam or distribute unlawful content. You may revoke permissions through the relevant social platform. Contact the service administrator through your existing account support channel for assistance. These testing terms are subject to operator review before production use.</p><p>December 11, 2026</p></body></html>"));
  app.get('/privacy.html', (_req,res) => res.set('X-Content-Type-Options','nosniff').type('html').send("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Privacy Policy | Comunity VSP</title><body style=\"font:18px/1.6 system-ui;max-width:760px;margin:40px auto;padding:20px;color:#1f4f3b\"><h1>Privacy Policy</h1><h2>Comunity VSP — STAGE</h2><p>Comunity VSP uses account and business identifiers and connection credentials to manage authorized social media connections. For TikTok Login Kit, the integration requests basic profile information, including the account identifier and display name, to identify the connected account. Authorization tokens are used to maintain authorized connections. The service uses hosting and database infrastructure to process information. Do not submit information you are not authorized to share. To revoke TikTok access, use TikTok account settings; for access, correction or deletion requests contact the service administrator through your existing account support channel. Retention periods and operator contact details require confirmation before production use. This notice describes the STAGE testing service.</p><section id='meta' lang='es'><h2>Facebook y el Creador de presencia digital</h2><p>Con tu autorización consultamos la identidad de Facebook, los permisos y las páginas disponibles. Mostramos las páginas de cada negocio y comprobamos la lectura de suscripciones a webhooks. Conectar Facebook no crea una página. El formulario asistido conserva el borrador en la pestaña. Tú completas la operación en Facebook.</p><p>Render guarda cifradas las credenciales de página para las conexiones del negocio. Si aceptas usar el creador, guarda también el acceso de usuario cifrado, limitado al negocio y a la sesión, durante un máximo de 24 horas o hasta su vencimiento anterior. Floot gestiona la membresía, el inventario de identificadores y nombres, las carpetas y los cupos. Una creación automática requiere aprobación especial y confirmación de esa página. En ese caso se envían a Meta el nombre, la descripción, la categoría y las imágenes elegidas. Las imágenes se ofrecen mediante enlaces de diez minutos. El registro de la solicitud conserva huellas de control, estado, fechas y, si se crea, el identificador de página para evitar duplicados.</p><h3 id='eliminacion'>Retiro de acceso y eliminación</h3><p>En Redes, abre el Creador de presencia digital y pulsa Retirar acceso local para borrar la autorización del creador de esa sesión. Para revocar el acceso de la app en Facebook, adminístralo también en la configuración de Facebook. Para solicitar copia, corrección o eliminación de datos guardados del negocio, contacta al administrador del servicio por tu canal de soporte habitual, identifica el negocio y la página y pide confirmación. Nunca envíes contraseñas ni tokens. Retirar el acceso local no elimina ninguna página de Facebook.</p></section><p>December 12, 2026</p></body></html>"));

  // TikTok URL-prefix verification: expose only the supplied public signature.
  app.get('/tiktok1OSAu6MVOd4cOBApIRwA9dUfSkLjnCKj.txt', (_req,res) => res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).type('text/plain').send('tiktok-developers-site-verification=1OSAu6MVOd4cOBApIRwA9dUfSkLjnCKj'));

  // TikTok Sandbox URL-prefix verification; keep Production signature intact.
  app.get('/tiktokmHTiJPai0h0rBdTs3Spfv4pFSudm8Xb9.txt', (_req,res) => res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).type('text/plain').send('tiktok-developers-site-verification=mHTiJPai0h0rBdTs3Spfv4pFSudm8Xb9'));

  // Independent commercial landing. Only its own assets; reuse public CP16 globe and identity.
  const landingRoot=path.join(__dirname,'comunity','landing');
  app.get(['/landing','/landing/:file'],(req,res)=>{
    const file=req.params.file||'index.html';
    if(!['index.html','landing.css','landing.mjs','guest.mjs','visual.html','visual.css','visual.mjs'].includes(file))return res.sendStatus(404);
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; frame-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://7c2372a9-fa43-4713-bfa5-b514c19285ee.sandbox.floot.app https://floot.com"});
    if(file.endsWith('.mjs'))res.type('application/javascript');
    // Previous design link now opens the same functional landing, preserving the URL and fragment.
    return res.sendFile(file==='visual.html'?'index.html':file,{root:landingRoot});
  });

  // CP-UI-16 is opt-in. Preserve the frozen entry point, including existing callbacks.
  app.get('/cp-ui-16/prices.mjs',(_req,res)=>res
    .set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
    .type('application/javascript').sendFile(path.join(__dirname,'comunity','cp16','prices.mjs')));
  const cpRoot=path.join(__dirname,'comunity','cp16');
  app.get(['/cp-ui-16','/cp-ui-16/:file'],(req,res)=>{
    const file=req.params.file||'index.html';
    if(!['index.html','main.css','estudio.css','pautar.css','montserrat.woff2','OFL.txt',
         'connections.mjs','design.mjs','design.css','flyer.mjs','session.mjs','ui.mjs','views.mjs','main.mjs','globe.mjs','vectors.mjs','estudio.mjs','pautar.mjs','campaign.mjs','campaign-pack.mjs','campaign.css','redes.mjs','redes.css'].includes(file))
      return res.sendStatus(404);
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://7c2372a9-fa43-4713-bfa5-b514c19285ee.sandbox.floot.app https://floot.com"});
    if(file.endsWith('.mjs'))res.type('application/javascript');
    return res.sendFile(file,{root:cpRoot});
  });

  // Serve only the existing public interface; never expose the repository root.
  app.get(['/', '/index.html'], (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(__dirname, 'index.html'));
  });

  return app;
}

// Temporary STAGE inventory: read-only transaction, aggregate counts only.
async function logStageInventory() {
  if (!process.env.DATABASE_URL) return console.log('[STAGE-INVENTORY] no database configured');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 5000, max: 1 });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '5s'");
    const { rows } = await client.query("SELECT table_schema, table_name FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema') AND table_schema NOT LIKE 'pg_%' ORDER BY 1,2");
    const quote = s => '"' + String(s).replace(/"/g, '""') + '"';
    console.log('[STAGE-INVENTORY] tables=' + rows.length);
    for (const t of rows) {
      await client.query('SAVEPOINT inventory_count');
      try {
        const result = await client.query('SELECT count(*)::text AS total FROM ' + quote(t.table_schema) + '.' + quote(t.table_name));
        console.log('[STAGE-INVENTORY] ' + JSON.stringify({ schema: t.table_schema, table: t.table_name, rows: result.rows[0].total }));
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT inventory_count');
        console.log('[STAGE-INVENTORY] ' + JSON.stringify({ schema: t.table_schema, table: t.table_name, countError: err.code || 'unknown' }));
      }
      await client.query('RELEASE SAVEPOINT inventory_count');
    }
    const cols = await client.query("SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') AND table_name ~* '(tenant|user|credential|membership|business|account|session)' ORDER BY 1,2,ordinal_position");
    console.log('[STAGE-INVENTORY] columns=' + JSON.stringify(cols.rows));
    await client.query('ROLLBACK');
    console.log('[STAGE-INVENTORY] complete');
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.log('[STAGE-INVENTORY] failed code=' + (err.code || 'unknown'));
  } finally {
    if (client) client.release();
    await pool.end().catch(() => {});
  }
}

// Opt-in diagnostic only: never mounted as an HTTP endpoint; fixtures live in a random isolated schema.
function runCalendarProbe() {
  if(process.env.VSP_STAGE_CALENDAR_PROBE!=='espn-20261210-b2'||process.env.RENDER_SERVICE_ID!=='srv-dc9a6qk9v7es739nugag')return;
  const {execFile}=require('node:child_process');
  console.log('[ESPN-B2] START');
  execFile(process.execPath,['--test',path.join(__dirname,'comunity/stage-calendar-postgres.ci.js')],{env:{DATABASE_URL:process.env.DATABASE_URL||'',NODE_ENV:'test',RENDER_SERVICE_ID:process.env.RENDER_SERVICE_ID,VSP_STAGE_CALENDAR_PROBE:process.env.VSP_STAGE_CALENDAR_PROBE},maxBuffer:1024*1024},(error,stdout)=>{
    const passed=!error&&stdout.includes('40 concurrent HTTP requests, exactly one insert, 39 replays')&&stdout.includes('CALENDAR_PROBE_SCHEMA_CLEAN');
    console.log('[ESPN-B2] '+(passed?'PASS 40 requests; 1 insert; 39 replays; conflict 409; isolated tenant 403; injected failure 503; safe retry; persistence after pool/server recreation; schema removed':'FAIL; review diagnostic result; cleanup not certified'));
  });
}

// Read model metadata only. Never submit content, credentials to logs or paid test jobs.
async function checkCreativeModels(app){
  const statuses=app.locals.creativeModelStatus=Object.create(null);
  const model=process.env.VSP_GEMINI_IMAGE_MODEL||'gemini-2.5-flash-image';
  const key=process.env.GEMINI_API_KEY||process.env.GOOGLE_API_KEY;
  const kimi=process.env.VSP_KIMI_CREATIVE==='true'&&process.env.MOONSHOT_API_KEY;
  const {availability,textModel}=require('./comunity/campaign-planner');
  const readBalance=async()=>{
    statuses.balance=await require('./comunity/kimi').checkBalance();
    statuses.balanceAt=Date.now();
    console.info('[VSP-ENGINES]',JSON.stringify(availability(statuses)),'Kimi balance',statuses.balance);
  };
  const readSeedance=async()=>{
    statuses.seedance=await require('./comunity/byteplus').checkAccess();
    console.info('[GF-MODEL] seedance',statuses.seedance);
  };
  await Promise.all([readBalance(),readSeedance()]);
  setInterval(readBalance,300000).unref();
  for(const [provider,url,headers] of [
    ['gemini','https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model),key&&{'x-goog-api-key':key}],
    ['planning','https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(textModel(process.env)),key&&{'x-goog-api-key':key}],
    ['kimi','https://api.moonshot.ai/v1/models',kimi&&{Authorization:'Bearer '+kimi}]
  ]){
    if(!headers){statuses[provider]='missing';continue;}
    try{
      const r=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(9000)});
      const data=r.ok?await r.json():null;
      const available=provider==='planning'?r.ok:provider!=='kimi'?data?.supportedGenerationMethods?.includes('generateContent'):data?.data?.some(m=>m.id===(process.env.KIMI_MODEL?.trim()||'kimi-k3.1-pro'));
      statuses[provider]=available===true?'available':'unconfirmed';
      console.info('[GF-MODEL]',provider,r.status,available===true?'available':'unconfirmed');
    }catch{statuses[provider]='unreachable';console.info('[GF-MODEL]',provider,'unreachable')}
  }
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const app = createStageApp();
  app.listen(port, () => {
    app.locals.startCampaignWorker?.();
    console.log(`STAGE listening on ${port}`);
    if(app.locals.vspQaPool)require('./comunity/render-creative-check').start(app.locals.vspQaPool)
      .catch(e=>console.error('[V10-RENDER] failed',e.code||'STORAGE_NOT_READY'));
    void checkCreativeModels(app); void logStageInventory(); void app.locals.initializePresence(); runCalendarProbe();
  });
}

module.exports = { createStageApp };


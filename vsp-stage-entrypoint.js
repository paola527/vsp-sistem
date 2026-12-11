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
  require('./comunity/stage-meta-webhook').mountMetaWebhook(app, { dispatch: require('./comunity/stage-agent-dispatch').createDispatcher({ pool, generate: require('./vsp-stage-unified-wiring').simulateWithGemini }) });
  app.use(express.json({ limit: '15mb' }));

  attachUnifiedStage({
    app,
    pool,
    bridgeBaseUrl: process.env.PAOLA_BRIDGE_URL || '',
    bridgeToken: process.env.PAOLA_BRIDGE_TOKEN || '',
    geminiApiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ''
  });

  // Minimal STAGE diagnostic; never return credentials, database names or tenant data.
  app.get(['/status','/api/status'], async (_req,res)=>{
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

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const app = createStageApp();
  app.listen(port, () => { console.log(`STAGE listening on ${port}`); void logStageInventory(); runCalendarProbe(); });
}

module.exports = { createStageApp };

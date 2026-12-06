const express = require('express');
const path = require('path');
const { Pool } = require('pg');
const { attachUnifiedStage } = require('./vsp-stage-unified-wiring');

function createStageApp() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  const pool = process.env.DATABASE_URL
    ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
    : null;

  attachUnifiedStage({
    app,
    pool,
    bridgeBaseUrl: process.env.PAOLA_BRIDGE_URL || '',
    bridgeToken: process.env.PAOLA_BRIDGE_TOKEN || '',
    geminiApiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ''
  });

  // Serve only the existing public interface; never expose the repository root.
  app.get(['/', '/index.html'], (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(__dirname, 'index.html'));
  });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const app = createStageApp();
  app.listen(port, () => console.log(`STAGE listening on ${port}`));
}

module.exports = { createStageApp };

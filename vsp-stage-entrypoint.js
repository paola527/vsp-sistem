const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { Pool } = require('pg');
const { createComunityStageRouter } = require('./vsp-comunity-stage-router');
const { createGeminiAgentStageRouter } = require('./vsp-gemini-agent-stage');
const { createStageAuthAndBridgeGuard } = require('./vsp-stage-security-bridge');

function renderMp4Clip({ prompt, aspectRatio, outFile }) {
  return new Promise((resolve, reject) => {
    const dims = aspectRatio === '9:16'
      ? '720:1280'
      : aspectRatio === '4:5'
        ? '1080:1350'
        : '1080:1080';
    const safeText = String(prompt || 'VSP SISTEM').replace(/[':\\]/g, '').slice(0, 60);
    const args = [
      '-y',
      '-f', 'lavfi',
      '-i', `color=c=0x234c46:s=${dims.replace(':', 'x')}:d=5:r=24`,
      '-vf', `drawtext=text='${safeText}':fontcolor=white:fontsize=36:x=(w-text_w)/2:y=(h-text_h)/2`,
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      outFile
    ];
    execFile('ffmpeg', args, { timeout: 25000 }, (err) => {
      if (err) return reject(err);
      if (!fs.existsSync(outFile) || fs.statSync(outFile).size === 0) {
        return reject(new Error('El archivo MP4 generado está vacío.'));
      }
      return resolve(outFile);
    });
  });
}

function createStageApp() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  const pool = process.env.DATABASE_URL
    ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
    : null;

  const guards = createStageAuthAndBridgeGuard({
    pool,
    bridgeBaseUrl: process.env.PAOLA_BRIDGE_URL || '',
    bridgeToken: process.env.PAOLA_BRIDGE_TOKEN || ''
  });

  const apiRouter = express.Router();
  guards.attachGuards(apiRouter);

  apiRouter.post('/tenants/:tenantId/creative/animate-5s', async (req, res) => {
    const { prompt = '', aspectRatio = '1:1', fbPageId = '' } = req.body || {};
    if (!String(prompt).trim()) {
      return res.status(400).json({ ok: false, error: 'Falta prompt para generar el video de 5 segundos.' });
    }
    const tmpFile = path.join(os.tmpdir(), `vsp_5s_${Date.now()}.mp4`);
    try {
      await renderMp4Clip({ prompt, aspectRatio, outFile: tmpFile });
      const buf = fs.readFileSync(tmpFile);
      fs.unlink(tmpFile, () => {});
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', 'inline; filename="vsp-animacion-5s.mp4"');
      res.setHeader('X-VSP-Bridge-Page', String(fbPageId || ''));
      return res.status(200).send(buf);
    } catch (err) {
      fs.unlink(tmpFile, () => {});
      return res.status(501).json({
        ok: false,
        error: 'No se pudo generar el archivo MP4 en STAGE: verifica que ffmpeg esté instalado en el contenedor Render.',
        detail: err.message
      });
    }
  });

  apiRouter.use(createComunityStageRouter({
    pool,
    bridgeBaseUrl: process.env.PAOLA_BRIDGE_URL || '',
    bridgeToken: process.env.PAOLA_BRIDGE_TOKEN || ''
  }));

  apiRouter.use(createGeminiAgentStageRouter({
    pool,
    geminiApiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ''
  }));

  app.use('/api/comunity', apiRouter);
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const app = createStageApp();
  app.listen(port, () => console.log(`STAGE listening on ${port}`));
}

module.exports = { createStageApp };

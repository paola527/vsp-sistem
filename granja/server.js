'use strict';

// Entry point exclusivo de Granja Mundial; no importa el servidor VSP heredado.
// Conserva la autoridad de sesión, los nombres de variables y las tablas existentes.
const express = require('express');
const path = require('node:path');
const { createGranjaMundialModule, PREFIX } = require('../granja-mundial-module');

function createFarmApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req,res,next)=>{
    res.set('X-Content-Type-Options','nosniff');
    res.set('Referrer-Policy','no-referrer');
    res.set('X-Frame-Options','DENY');
    res.set('Cache-Control','no-store');
    next();
  });
  const router = createGranjaMundialModule(options).router;
  app.use(PREFIX, router);
  app.get('/health', router);
  app.get(['/', '/comunity-bot-farm.html'], (_req,res)=>res.redirect(302,'/granja-mundial.html'));
  app.get('/granja-mundial.html', (_req,res)=>res.sendFile(path.resolve(__dirname,'../granja-mundial.html')));
  // Nunca carga el programador viejo, sus credenciales, ni los webhooks sin firma.
  app.use(['/api/publish','/api/bot-farm','/api/meta'], (_req,res)=>res.status(410).json({ok:false,error:'RUTA_LEGADA_DESHABILITADA'}));
  app.use((_req,res)=>res.status(404).json({ok:false,error:'RUTA_NO_ENCONTRADA'}));
  return app;
}

if (require.main === module) {
  const port=Number(process.env.PORT || 4000);
  createFarmApp().listen(port,'0.0.0.0',()=>console.log('Granja Mundial escuchando en puerto '+port));
}
module.exports={createFarmApp};

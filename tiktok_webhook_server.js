/**
 * Servidor Node.js / Express para el Webhook de TikTok conectado con Gemini (Granja Mundial Bot)
 *
 * Requisitos previos:
 * npm install express dotenv @google/genai
 *
 * Variables de entorno (.env):
 * PORT=3000
 * GEMINI_API_KEY=tu_api_key_de_gemini
 * TIKTOK_ACCESS_TOKEN=tu_access_token_de_tiktok
 * TIKTOK_CLIENT_SECRET=tu_client_secret_de_tiktok (opcional, para validar firmas)
 * YOUTUBE_CLIENT_ID=tu_client_id_de_google
 * YOUTUBE_CLIENT_SECRET=tu_client_secret_de_google
 */

const express = require('express');
const crypto = require('crypto');
const { GoogleGenAI } = require('@google/genai');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware para parsear JSON y guardar el body crudo (necesario para validar firmas HMAC)
app.use(
  express.json({
    verify: (req, res, buf) => {
      req.rawBody = buf.toString();
    },
  })
);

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
 * 1. Genera una respuesta inteligente usando Gemini para el bot de Granja Mundial.
 */
async function generateGranjaMundialReply(userMessage) {
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: userMessage,
      config: {
        systemInstruction:
          'Eres el asistente virtual oficial de Granja Mundial. Responde de forma amigable, concisa y útil a los mensajes de los clientes en TikTok. Mantén tus respuestas breves (máximo 2-3 oraciones) para que sean fáciles de leer en un chat móvil.',
        temperature: 0.7,
      },
    });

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
        const aiReply = await generateGranjaMundialReply(text);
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
// RUTAS OAUTH DE YOUTUBE (PARA PUBLICAR VIDEOS Y GESTIONAR CANAL)
// ==========================================

app.get('/auth/youtube', (req, res) => {
  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const redirectUri = 'https://granja-mundial.onrender.com/auth/youtube/callback';

  if (!clientId) {
    return res
      .status(500)
      .send('Error: YOUTUBE_CLIENT_ID no está configurado en Render.');
  }

  const scopes = [
    'https://www.googleapis.com/auth/youtube.upload',
    'https://www.googleapis.com/auth/youtube.force-ssl',
  ].join(' ');

  const authUrl =
    'https://accounts.google.com/o/oauth2/v2/auth' +
    `?client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    '&response_type=code' +
    `&scope=${encodeURIComponent(scopes)}` +
    '&access_type=offline' +
    '&prompt=consent';

  res.redirect(authUrl);
});

app.get('/auth/youtube/callback', async (req, res) => {
  const code = req.query.code;
  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
  const redirectUri = 'https://granja-mundial.onrender.com/auth/youtube/callback';

  if (!code) {
    return res.status(400).send('Error: No se recibió el código de autorización.');
  }

  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const data = await tokenResponse.json();

    if (!tokenResponse.ok) {
      return res
        .status(400)
        .send(`<pre>Error al obtener token:\n${JSON.stringify(data, null, 2)}</pre>`);
    }

    res.status(200).send(`
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>YouTube Conectado</title>
        <style>
          body { font-family: system-ui, sans-serif; max-width: 720px; margin: 40px auto; padding: 20px; background: #0f172a; color: #f1f5f9; }
          pre { background: #1e293b; padding: 14px; border-radius: 10px; overflow-x: auto; color: #34d399; white-space: pre-wrap; word-break: break-all; }
        </style>
      </head>
      <body>
        <h2>✅ ¡YouTube conectado correctamente!</h2>
        <p>Copia tu <strong>refresh_token</strong> y guárdalo en Render (y en tu otra app) como variable <code>YOUTUBE_REFRESH_TOKEN</code>:</p>
        <pre>${data.refresh_token || 'No se recibió refresh_token (revoca el acceso previo e intenta de nuevo).'}</pre>
      </body>
      </html>
    `);
  } catch (error) {
    console.error('Error en callback de YouTube:', error);
    res.status(500).send('Error interno al conectar con YouTube.');
  }
});

// Iniciar el servidor
app.listen(PORT, () => {
  console.log(`Servidor Webhook de TikTok corriendo en http://localhost:${PORT}`);
});

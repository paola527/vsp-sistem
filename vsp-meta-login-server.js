// ... existing code ...
const META_REDIRECT_URI = String(
  process.env.META_REDIRECT_URI || `http://localhost:${PORT}/api/meta/callback`
).trim();
const META_VERIFY_TOKEN = String(process.env.META_VERIFY_TOKEN || 'vsp_granja_2026').trim();
const GRAPH_VERSION = String(process.env.META_GRAPH_VERSION || 'v22.0').trim();
// ... existing code ...
    return res.status(500).send(`Error al completar Meta Login: ${err.message}`);
  }
});

// Verificación del Webhook de Meta (GET)
app.get('/api/meta/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === META_VERIFY_TOKEN) {
    console.log('✅ Webhook de Meta verificado correctamente');
    return res.status(200).send(challenge);
  }
  console.warn('❌ Verificación de Webhook rechazada. Token recibido:', token);
  return res.sendStatus(403);
});

// Recepción de mensajes de Meta Messenger (POST)
app.post('/api/meta/webhook', (req, res) => {
  const body = req.body;
  if (body && body.object === 'page') {
    (body.entry || []).forEach(entry => {
      const events = entry.messaging || [];
      events.forEach(event => {
        if (event?.message?.text) {
          console.log(
            `📩 Mensaje entrante | Page: ${entry.id} | Sender: ${event.sender?.id} | Texto: ${event.message.text}`
          );
        }
      });
    });
    return res.status(200).send('EVENT_RECEIVED');
  }
  return res.sendStatus(404);
});

app.post('/api/publish/now', async (req, res) => {
// ... existing code ...

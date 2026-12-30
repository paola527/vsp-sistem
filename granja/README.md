# Granja Mundial — vinculación de cuentas (GB01–GB10, fase de identidad)

Única autoridad montada: `granja-mundial-module.js` en `vsp-meta-login-server.js`, bajo
`/api/granja-mundial`, y panel existente `granja-mundial.html`. El módulo de
demostración anterior no alimenta la nueva granja. Sus ejemplos no son registros reales
ni se importan como si fueran cuentas autorizadas. Se conserva el sistema VSP y su rama.

## Configuración de Render

- Servicio: granja-mundial; rama: granja-mundial; origen público:
  https://granja-mundial.onrender.com
- `DATABASE_URL`: PostgreSQL existente; crea tablas aisladas `vsp_granja_*_v1` al primer uso autenticado.
- `GRANJA_ENCRYPTION_KEY`: 32 bytes aleatorios codificados en 64 caracteres hexadecimales,
  exclusivamente en Render. No regenerar después de enlazar cuentas sin migración de cifrado.
- `GRANJA_ADMIN_KEY`: clave privada de acceso de administrador (mínimo 16 caracteres).
  Si no existe, usa `SUPER_ADMIN_KEY` ya configurada, siempre que no sea la antigua clave de demostración.
  El acceso es exclusivamente para un administrador autorizado; **no es todavía un sistema de
  usuarios finales con roles por negocio**. La sesión selecciona un único identificador
  de negocio y caduca en 30 minutos o por reinicio. No comparte cookies con VSP SISTEM.
- Facebook e Instagram: `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_VERSION` opcional
  (usa la versión del servidor legado por defecto). Registrar callbacks oficiales:
  - https://granja-mundial.onrender.com/api/granja-mundial/oauth/facebook/callback
  - https://granja-mundial.onrender.com/api/granja-mundial/oauth/instagram/callback
  - Facebook: pages_show_list, pages_read_engagement; Instagram profesional vinculado a Página:
    además instagram_basic. No se pide acceso de publicidad ni publicación en esta fase.
- WhatsApp Business: token autorizado del usuario del sistema y WABA ID en formulario privado
  (no en el chat); permite configuración de app separada con `WHATSAPP_APP_ID` y
  `WHATSAPP_APP_SECRET` o `VSP_WHATSAPP_APP_ID`/SECRET. Se comprueban app, permisos,
  WABA y teléfono de negocio; no se envían mensajes ni se habilita webhook.
- YouTube: `YOUTUBE_CLIENT_ID` y `YOUTUBE_CLIENT_SECRET` (acepta prefijos VSP_ existentes).
  Habilitar YouTube Data API y registrar
  https://granja-mundial.onrender.com/api/granja-mundial/oauth/youtube/callback (OAuth web).
  Ámbito de solo lectura; listado de canales propios.
- TikTok: `TIKTOK_CLIENT_ID` y `TIKTOK_CLIENT_SECRET` (acepta VSP_), Login Kit,
  `user.info.basic`, callback
  https://granja-mundial.onrender.com/api/granja-mundial/oauth/tiktok/callback.
- Telegram: token privado de BotFather, validado con getMe; identidad del bot no implica
  permisos de administrador en un canal.
- Gemini: borrador interno opcional, sólo si `GRANJA_GEMINI_PREVIEW_ENABLED=true`,
  `GEMINI_API_KEY` y `GEMINI_TEXT_MODEL` se configuran expresamente. Deshabilitado por
  defecto: no genera consumo ni respuestas simuladas. El handoff de prueba es una regla local.

Ninguna clave debe guardarse en código, navegador o logs. La sesión HttpOnly vincula el negocio,
el state OAuth se consume una sola vez, la cuenta debe escogerse de la lista autorizada, el
token se cifra con AES-GCM asociado a negocio/plataforma/cuenta y un identificador externo
no se puede reasignar a otro negocio sin procedimiento autorizado. Una verificación fallida
no se presenta como conectado. Las credenciales expiradas requieren renovar/reautorizar.

## Alcance de ejecución

Los bots son persistentes; el modo “habilitado” significa disponible para comprobar el vínculo,
no ejecución programada ni autorización para enviar mensajes. “Verificar enlace” ejecuta
una consulta de identidad y no incrementa el contador de misiones. Guardar una URL, un nombre
de página o un estado activo no prueba que una cuenta esté vinculada.
Clonar, editar, pausar y eliminar requieren permiso de administrador.
La configuración local de límites no crea suscripciones, ni realiza cargos; no presume un
plan comercial para ningún negocio. No se instala el webhook inseguro del módulo previo ni
se activa ninguna publicación o envío automático. Falta construir el ejecutor de misiones,
cola, webhooks firmados y aprobación humana de acciones externas en una fase posterior.

## Verificación

`npm run test:granja`: unitarias de adaptadores, state OAuth, permisos, cifrado y regresión.
Para incluir integración HTTP con PostgreSQL local (PGlite) en una máquina de pruebas:
`npm install --no-save --ignore-scripts @electric-sql/pglite` y volver a ejecutar.
PGlite no se instala como dependencia de producción. El smoke móvil reproducible usa Chromium local empaquetado y Playwright: instalar en entorno de prueba `npm install --no-save --ignore-scripts @electric-sql/pglite playwright @sparticuz/chromium` y ejecutar `node granja/ui-smoke.cjs`. Las plataformas usan respuestas
controladas de prueba; no se afirma que cuentas reales hayan otorgado permisos.
`npm run test:comunity`: pruebas del módulo existente sin modificar su autoridad.

# Granja Mundial — vinculación de cuentas (GB01–GB10, fase de identidad)

Candidato de aislamiento: `granja/server.js` monta exclusivamente `granja-mundial-module.js`, bajo
`/api/granja-mundial`, y panel existente `granja-mundial.html`. El módulo de
demostración anterior no alimenta la nueva granja. Sus ejemplos no son registros reales
ni se importan como si fueran cuentas autorizadas. Se conserva el sistema VSP y su rama.

## Configuración de Render

- Servicio: granja-mundial; rama: granja-mundial; origen público:
  https://granja-mundial.onrender.com
- Arranque candidato: `node granja/server.js`. No modificar VSP STAGE. Antes de cambiar el arranque: inventario de consumidores del legado, copia restaurable de datos, comprobación de acceso, commit de recuperación y validación posterior. Las rutas heredadas de Granja devolverán 410/404; el servidor antiguo queda conservado en Git.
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
no ejecución programada ni autorización para enviar mensajes. La ausencia temporal de respuesta marca el enlace como no confirmado sin pausar la configuración del bot; una revocación confirmada o desconexión sí lo pausa. “Verificar enlace” ejecuta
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

## Archivos del bot y calendario de acciones (candidato de integración)
- Paso 7 y botones individuales de foto, documento (PDF/TXT), nota de voz y video;
  se seleccionan archivos existentes. No hay grabación de voz ni extracción automática de contenido.
- Carga privada junto con el alta/edición del bot: validación de tamaño y firma básica de formato,
  transacción atómica, cifrado AES-256-GCM con la clave actual y AAD separado, descarga como
  adjunto sin ejecución o previsualización, y retiro explícito. 5 por guardado, 8 MiB por archivo,
  12 MiB por guardado, 10 archivos por bot; presupuestos 50 MiB por negocio y 200 MiB global.
  El presupuesto de archivos no estima el espacio ocupado por otras tablas.
- Calendario mensual, día y hora de America/Merida; indicación de acción, bot y cuenta
  cuya identidad fue verificada. Panel individual de publicación: texto, archivos del propio bot,
  programación de borrador y acciones del bot. Calendario general consolida todos los bots de
  la sesión. La cuenta de destino procede de la base, nunca del texto del navegador.
- Una acción programada se considera pendiente al llegar su fecha/hora; puede reprogramarse,
  cancelarse o registrarse como hecha manualmente. No se realizan publicaciones, mensajes,
  cargos ni tareas externas al vencer el plazo. La ejecución real requerirá un ejecutor y
  permisos/controles específicos; no se incrementan contadores ficticios.
- Nueva persistencia aditiva: vsp_granja_files_v1 y vsp_granja_calendar_v1; no se modifica
  la estructura de las tablas existentes. Un archivo usado en una acción aún programada
  no puede retirarse sin cancelar o reprogramar el uso. Al eliminar explícitamente un bot,
  sus adjuntos se eliminan y acciones pendientes se cancelan conservando historial.
- El acceso no aparece automáticamente, pero la sesión sigue siendo necesaria para acceder a
  datos privados. No hay cambios en la autoridad de login ni en variables de entorno.
- Pruebas: node --test granja/*.test.js comunity/*.test.js; node granja/ui-smoke.cjs.
  PGlite y proveedores de prueba no equivalen a validación con cuentas reales o Render productivo.

## Add página: calendario multipágina
- En el calendario general y el panel individual se conserva el bot y página iniciales, y se puede añadir hasta 19 páginas adicionales con bots cuya cuenta está verificada, del mismo negocio.
- Un solo formulario fija la acción, fecha, hora de Mérida, instrucciones y archivos del bot inicial. Cada destino tiene un registro de calendario con el mismo identificador de grupo; reprogramación y registro manual son individuales.
- La inserción del grupo es atómica: si falla una página ninguna se guarda. Se rechaza repetir una cuenta de plataforma aunque existan varios bots para ella. El reintento del mismo envío conserva los identificadores de las acciones mediante requestId.
- Los adjuntos se referencian, no se copian. Retirar un archivo aún usado por cualquier destino se rechaza; eliminar el bot dueño del archivo cancela las acciones pendientes que lo referencian.
- Migración aditiva de la tabla de calendario del candidato: batch_id, batch_size, batch_hash e índice único por negocio/grupo/bot. No se cambian credenciales ni se realizan envíos externos.

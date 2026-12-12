# Comunity VSP · expediente para revisión de Meta

**12 de diciembre de 2026 · Entorno de pruebas.** Preparación técnica. Falta acreditar el uso con una cuenta autorizada en la grabación final. El administrador de la aplicación conserva la decisión de presentar la solicitud.

[Abrir el creador](https://vsp-sistem-bridge-stage.onrender.com/?red=creador#cv-accounts) · [Privacidad y eliminación](https://vsp-sistem-bridge-stage.onrender.com/privacy.html#meta) · [Condiciones](https://vsp-sistem-bridge-stage.onrender.com/terms.html)

## Material de apoyo

| Evidencia | Qué demuestra |
| --- | --- |
| [Pantalla de escritorio](formulario.png) y [vista móvil](movil.png) | Campos, vista previa, alternativa asistida y separación entre acceso y creación. |
| [Recorrido local con subtítulos en inglés](recorrido-local.mp4) | Interfaz real con sesión y datos ficticios. Se detiene antes de Facebook Login. El estado de los permisos sigue sin comprobar. |
| [Prueba funcional](../../comunity/stage-creator-postgres.ci.js) | PostgreSQL y servicio HTTP locales, código de cupos de Floot y proveedor simulado. Prueba consentimiento, idempotencia, asociación y revocación. |

Estas capturas no contienen tokens, cuentas personales ni datos de clientes. No deben presentarse como demostración de las concesiones reales de Meta. Grabar el flujo final por permiso con Facebook operativo.

## Texto en inglés para los campos de revisión

### App purpose

Comunity VSP lets an authorized business administrator discover Facebook Pages, choose which ones to manage in a specific business workspace, and prepare a new Page. The assisted workflow sends the person to Facebook to finish the setup. Direct creation is disabled unless Meta separately authorizes the application and the authenticated account holder confirms the exact Page details.

### pages_show_list

We use this permission to retrieve Pages available to the signed-in person through the accounts edge. The person can compare the returned names with the current draft to avoid creating a duplicate, then choose eligible Pages to manage in the selected business. The server verifies Page credentials and business membership. No arbitrary Page ID or access token can be pasted into the creator.

### pages_manage_metadata

We use this permission with a Page access token to read webhook subscription availability on an eligible Page. The creator displays whether the permission is usable for this check. Reading the subscription list does not change subscriptions or publish content. When separately approved by Meta, the creator also requires this permission and pages_show_list on the User access token for a confirmed Page creation request.

### Reviewer navigation

1. Use the test access provided privately by the app administrator. Open the creator link, sign in to Comunity VSP, select the assigned business, then open **Redes → Creador de presencia digital**. Use an account with the owner or admin role in that business.
2. In **Creación desde Comunity VSP**, read the data notice. Tick the opt-in box, select **Autorizar con Facebook**, and finish the Facebook consent screen with a permitted test account. This route requests the two Page permissions only. The general network connection has its own set of permissions.
3. Choose **Comprobar permisos**. The interface reports requested, granted and usable separately. For the list permission, compare the returned Pages under **Páginas de Facebook** with the Pages authorized in Facebook. Select one available review Page within the business allowance and press **Administrar páginas seleccionadas**. Verify its business folder. Keep the test resource isolated.
4. For metadata, use a Page where the authorizing person can manage, create content or moderate. Show the status after a successful read of the Page subscription edge. An empty list can be a valid read. Do not claim that this proves the app is subscribed or has permission to create Pages.
5. Show **Retirar acceso local** and recheck. To withdraw the actual app permissions, use the Facebook account settings. Do not submit a real Page creation request.

## Plan de grabación final

| Toma | Acción visible | Subtítulo sugerido |
| --- | --- | --- |
| Acceso | Desde la URL de revisión hasta un negocio de demostración ya autorizado. Ocultar el ingreso de la contraseña. | Select the business you are authorized to manage. |
| Consentimiento | Mostrar la finalidad, el aviso y el diálogo oficial completo de Facebook. | The account holder chooses which Pages the app may access. |
| Lista | Mostrar las páginas devueltas, seleccionar una de prueba y mostrar su carpeta en el negocio correcto. | Only Pages returned by Facebook are available for selection. |
| Metadatos | Pulsar Comprobar permisos y capturar el resultado real de la lectura de suscripciones. | The app verifies that it can read this Page’s webhook subscriptions. |
| Retiro | Retirar el acceso local y volver a comprobar el resultado. | Local creator access is removed for this session. |

Usar subtítulos en inglés, tamaño legible y las rutas que verá el revisor. Si falta un permiso o falla el servicio, registrar la causa y completar la toma después. Evitar grabar sesiones, cookies, tokens, códigos OAuth o registros de red. Si la revisión pide otras funciones, incluir únicamente aquellas cuyo uso pueda demostrarse.

## Tratamiento de datos y operación

| Datos | Uso y acceso | Vigencia y eliminación |
| --- | --- | --- |
| Identidad, negocio y autorización del creador | Render cifra el token y la identidad con AES-256-GCM. Los vincula a negocio y huella de sesión. Verifica aplicación, tipo de token, titular, estado y vencimientos antes de actuar. | Hasta el menor vencimiento de acceso, con máximo local de 24 horas. Retiro local y cierre de sesión eliminan la concesión. Las credenciales de página se administran por separado. |
| Páginas y credenciales | Los identificadores, nombres, perfiles, carpetas y límites se administran en Floot. Las credenciales de página quedan cifradas en Render por negocio y página. | Mientras la conexión se conserve. La política final de retención y la vía de eliminación integral necesitan confirmación del responsable. |
| Nombre, descripción, categoría y arte | El borrador asistido reside en la pestaña. El titular copia o descarga los recursos para Facebook. Al preparar una creación directa se valida el contenido en el servidor. Solo al confirmarla se envía a Meta. | La confirmación dura cinco minutos. Los enlaces aleatorios de imágenes se invalidan a los diez minutos. Los archivos temporales quedan cifrados y se purgan durante la operación de STAGE. |
| Trazabilidad | Se guardan negocio, huellas de sesión, solicitante, nombre y contenido, hora, estado e ID devuelto. Permiten detectar reintentos, evitar duplicados y conciliar resultados. | Conservar según la política aprobada por el operador. Las huellas son datos seudonimizados. No afirmar anonimización ni un plazo no implantado. |

El administrador debe verificar el responsable legal, el canal de soporte y eliminación, los plazos de retención y las respuestas sobre proveedores, transferencias y tratamiento de datos. Validar el acceso individual del revisor a través de un canal privado. Mantener las credenciales fuera del repositorio, del video y de la bitácora. Las opciones de publicación, acceso avanzado, verificación empresarial y verificación como proveedor tecnológico dependen del panel administrativo y del tipo de aplicación.

## Límites de activación

El acceso especial para crear páginas es independiente de la revisión de permisos. Antes de activar la función directa, el administrador debe conservar constancia de la autorización de Meta para el identificador exacto de la app. El servidor de STAGE exige coincidencia de VSP_META_CREATION_APPROVED_APP_ID y referencia administrativa en VSP_META_CREATION_APPROVAL_REF. Esos dos campos registran la decisión administrativa y no sustituyen la decisión de Meta. Ningún campo del navegador cambia el estado de autorización. Ante rechazo, resultado incierto o falta de consentimiento, no repetir la creación automáticamente.

## Referencias oficiales consultadas

- [User Accounts y restricciones de creación](https://developers.facebook.com/docs/graph-api/reference/user/accounts/)
- [Categorías y api_enum](https://developers.facebook.com/docs/graph-api/reference/page-category/)
- [Permisos del usuario](https://developers.facebook.com/docs/graph-api/reference/user/permissions/) y [depuración de tokens](https://developers.facebook.com/docs/graph-api/reference/debug_token/)
- [Suscripciones de página](https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/)
- [Versiones de Graph API](https://developers.facebook.com/docs/graph-api/changelog/versions)
- [Grabaciones](https://developers.facebook.com/docs/app-review/submission-guide/screen-recordings/) y [errores de presentación](https://developers.facebook.com/docs/app-review/submission-guide/common-mistakes/)
- [Preguntas sobre datos](https://developers.facebook.com/docs/resp-plat-initiatives/individual-processes/data-handling-questions/tutorial) y [proveedores tecnológicos](https://developers.facebook.com/docs/development/release/tech-providers)

## Evidencia operativa recuperada — 12 de diciembre de 2026, 17:42 Mérida

- [Commit desplegado](https://github.com/paola527/vsp-sistem/commit/c8cfc5b355a36b3f47891d0f8c0944f6d68ae081); Render deploy `dep-dcetenl6e07s73apgnv0`, live.
- Registro CP-META de 23:42:55 UTC: 6 credenciales de página, 6 vinculadas, 6 identidades comprobadas, 6 con pages_show_list, 6 con pages_manage_metadata, 6 lecturas de suscripciones; 0 denegadas, inválidas o sin confirmar.
- El mismo registro informa 0 concesiones activas del creador, 0 verificadas, 0 lecturas de lista con token de usuario y aprobación especial no configurada. No extrapolar los permisos de página a un consentimiento de usuario ni a creación real.
- [CI del commit](https://github.com/paola527/vsp-sistem/actions/runs/49039732119): 108 pruebas de aplicación, 4 PostgreSQL y 8 DOM aprobadas. Floot: 12 archivos de pruebas aprobados nuevamente y typecheck limpio.

### Pendientes de presentación y activación

El mecanismo OAuth y su vinculación al negocio ya están integrados. Se requiere consentimiento interactivo del titular para generar una concesión real. La evidencia agregada anterior completa el anexo operativo, pero no sustituye la grabación de consentimiento. La política final de retención y eliminación integral sigue pendiente de aprobación del responsable; no declarar plazos no implantados. La presentación y la activación de creación directa siguen condicionadas a la autoridad administrativa y a la autorización expresa de Meta. No activar variables de aprobación sin constancia.

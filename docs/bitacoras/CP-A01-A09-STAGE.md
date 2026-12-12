# Creador de presencia digital · CP-A01 a CP-A09

**Corte técnico del 12 de diciembre de 2026, Mérida.** El código y el expediente corresponden al mismo árbol de Git. Las comprobaciones externas se registran por separado para evitar atribuir una respuesta de Meta a una prueba con datos ficticios.

## Origen y alcance

- GitHub confirmó que `paola527/vsp-sistem`, rama `vsp-copia-mejorada`, coincidía con [cf823f1](https://github.com/paola527/vsp-sistem/commit/cf823f1d41d1f18df3a08d9b83274b58a24efe6f). La comparación dio cero commits de diferencia y la consulta de cambios pendientes dirigidos a la rama no mostró solicitudes de integración abiertas.
- Render, My Workspace, servicio [vsp-sistem-bridge-stage](https://dashboard.render.com/web/srv-dc9a6qk9v7es739nugag). Despliegue inicial `dep-dcet36mtlv9c73bkfcq0` en estado live sobre ese mismo commit. Despliegue automático desactivado.
- Floot, rama aislada `7c2372a9-fa43-4713-bfa5-b514c19285ee`. Revisión inicial `1797097051402`. Revisión comprobada `1797117315777`. Puntos de restauración de código `b0b2cf07-4862-48fd-bb22-a2060a265abf` y `b2fd7d63-370f-419b-be88-63119280b9d5`. La tabla de reservas es aditiva. No publicar ni mezclar esta rama con el proyecto principal como parte de esta operación.
- Inventario inicial de STAGE de seis credenciales de página. Floot registra seis páginas distintas, seis descubrimientos y un perfil. El único cupo personalizado configurado en la base aislada es seis. Se conserva ese dato histórico. Los nuevos ajustes de planes solo permiten 1, 2, 3, 5, 8 o ilimitado explícito.
- Las trece acciones históricas se preservan mediante continuidad de la rama y regresiones. No se halló un catálogo independiente que permita volver a contar esas trece acciones una por una. Ninguna suma puntos en este corte.

## Evidencias por acción

| Acción | Implementación y prueba | Alcance |
| --- | --- | --- |
| CP-A01 | El consentimiento del creador solicita pages_show_list. Se cotejan debug_token, me/permissions y me/accounts. | Las credenciales de página y el token de usuario se contabilizan por separado. |
| CP-A02 | Se coteja pages_manage_metadata. La lectura de subscribed_apps prueba uso para ese recurso. | No se modifican suscripciones. Concesión, lectura y creación son estados diferentes. |
| CP-A03 | Vínculo de negocio y sesión, AES-256-GCM, comprobación de aplicación, tipo, titular y ambos vencimientos. Pruebas de estado OAuth consumido, credencial trasladada, caducidad, revocación y datos alterados. | Las pruebas del titular usan credenciales ficticias. No se lee ningún token en el navegador. |
| CP-A04 | [Expediente y material de revisión](../meta-review/README.md). | Pendiente la toma de los permisos con Facebook real y la presentación administrativa. |
| CP-A05 | Adaptador oficial de cuentas y categorías. Confirmación cifrada de cinco minutos para el contenido exacto. Operación única por nombre normalizado y negocio o titular. | El proveedor de la prueba es simulado. La operación real exige autorización especial y consentimiento por página. |
| CP-A06 | Formulario integrado en Redes con galería, estudio y alternativa asistida. Acceso desde Floot. | Capturas reales de interfaz local en Chromium con datos de prueba. |
| CP-A07 | Las 107 pruebas originales pasaron antes del cambio. Se reprodujo un 503 de rutas autenticadas interceptadas por el middleware y una carrera de inicialización en PostgreSQL. | Tras corregir ambas causas pasaron 108 pruebas de aplicación, 4 de PostgreSQL y 8 de interfaz. Tres repeticiones adicionales del conjunto del creador no suman pruebas. Floot aprobó 12 archivos de pruebas y el control de tipos. |
| CP-A08 | El procedimiento contrasta el commit de GitHub con el registro de Render y el SHA-256 de index.html servido. | Consultar el registro de despliegue para el identificador live. Una prueba local no demuestra el despliegue. |
| CP-A09 | Bloqueo transaccional, reserva de diez minutos, validación de propietario o administrador, alta conjunta de carpeta, página y vínculo de Instagram. | 24 peticiones por cupo finito, lote ilimitado de 105 en dos envíos, conflicto entre negocios, reintento y reversión al fallar una carpeta. |

## Reproducción en entorno aislado

El flujo usa las variables y la base efímera del [proceso de pruebas](../../.github/workflows/comunity-ci.yml). No ejecutarlo sobre una base operativa. Se probaron Node 24 y PostgreSQL 16. El servidor local anterior al despliegue respondió 200 en salud y estado, 401 sin sesión en los dos inventarios y 403 al consultar el webhook sin validación.

```sh
npm install --ignore-scripts --no-audit --no-fund
npm run migrate:comunity
npm run migrate:comunity
npm run test:comunity
npm install --no-save --package-lock=false --ignore-scripts --no-audit --no-fund jsdom@26.1.0 kysely@0.28.8
node --test comunity/stage-creator-postgres.ci.js
node --test comunity/stage-ui-dom.ci.js comunity/stage-creator-ui.ci.js
```

La copia de las dos funciones de Floot usada para probar PostgreSQL corresponde a las huellas SHA-256 de la lectura posterior, excluyendo el salto final de Git.

- comunityManagePages.tsx · `ba7f2490abe3c911607d707bfbb8158dc95e0ad058c938ad1c357cfe6304c42c`
- comunityPageCapacity.tsx · `d3bf9af20835556ddc17f409959c5eeda8806a9211a66bf1417686244e4d7ddf`
- stage-auth_POST.ts de Floot · `55784e844d6113c4569b1b09ee487f2c82964b55cc5890df5d4be3121bf5603a`

## Seguimiento y recuperación

La consulta externa de PostgreSQL fue denegada por la lista de red vacía. Se mantuvo el cierre de red. El arranque de STAGE consulta internamente las credenciales disponibles y deja únicamente totales en el evento CP-META. El registro distingue los permisos observados en credenciales de página del listado efectuado con token de usuario. No guarda en el evento ningún token, identidad, URL de consulta o contenido de una página.

Ante una respuesta incierta de creación, conservar el registro y sincronizar con Meta. Si se obtuvo ID pero falló la vinculación, volver a sincronizar y seleccionar la página existente. La activación verificada actualiza el registro pendiente del mismo negocio y página. No recrear el recurso. Ante una regresión de despliegue, restaurar el commit de origen en el servicio de STAGE y conservar los registros de idempotencia. Las altas remotas requieren conciliación separada.

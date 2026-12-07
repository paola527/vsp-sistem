# CP-003 — Plan de ejecución protegido (ESPN)

Fecha de consulta: 2026-12-07 10:03 UTC. Rama autorizada: `vsp-copia-mejorada` (sin MAIN, GitHub Pages ni publicación actual).

## Base declarada y límites de certificación
- **Dato aportado por el propietario:** CP-003, 33 de 35 componentes con construcción total o parcial (94.29%). Este indicador es una **línea base declarada**, no una certificación G9 ni una medición recalculada de funcionalidades aprobadas.
- **Referencia técnica leída en GitHub:** `67c32c0fd9e405745eae9d172a83a97bd4a67792`, último commit comprobado de la rama al comenzar esta intervención.
- **Render STAGE leído:** servicio `srv-dc9a6qk9v7es739nugag`; rama `vsp-copia-mejorada`; último deploy `dep-dcb6ntivcj2c73c948f0` LIVE para ese commit; autoDeploy desactivado. Ningún despliegue nuevo autorizado por esta orden.
- **Floot:** proyecto de trabajo `Comunity VSP — Integración aislada` (rama), pero las operaciones de lectura/escritura medidas por el límite diario fueron rechazadas. La herramienta informa agotadas las 1,000 acciones del periodo; reinicio 2026-12-07 14:00 UTC. No sustituir con cambios en MAIN ni aparentar operaciones Floot.
- **Protección:** no alterar usuarios, contraseñas, membresías, datos existentes, secretos, producción o el checkpoint declarado. Sin Codex.

## Responsables según orden del propietario
GitHub: backend, APIs, archivos, integración y checkpoints. Floot: frontend, botones, interfaz y enlace backend. verdalett-code: auditoría causal, corrección probada y regresión. Constructor Experto Floot: arquitectura/compatibilidad. Render: entorno STAGE. Template Creator: maquetación; su conector crea plantillas instalables, no sustituye la integración frontend. ChatGPT: coordinación y llamadas a conectores disponibles; no acreditar autonomía no demostrada.

## Matriz de requisitos y hallazgos comprobados
| Módulo | Alcance solicitado | Evidencia existente en rama | Estado de cumplimiento |
|---|---|---|---|
| M34 Tienda | catálogo, precios, planes, contratación | `index.html` muestra sección Tienda sin checkout | PARCIAL/NO DEMOSTRADO |
| M35 Stripe TEST | checkout, suscripciones, webhooks | `package.json` sin dependencia Stripe; módulo legado declara `payments:false` | PENDIENTE |
| Meta | OAuth y permisos | rutas STAGE y variables Meta configuradas por nombre | VALIDACIÓN REAL PENDIENTE |
| Instagram | vinculación y persistencia | panel e inventario Meta/Instagram en interfaz | VALIDACIÓN REAL PENDIENTE |
| Animación | proveedor | `vsp-gemini-agent-stage.js` devuelve `ready_preview` y resumen, no archivo de video | PENDIENTE PROVEEDOR |
| Calendario | programación y persistencia | `index.html` usa `localStorage` para campañas | PENDIENTE PERSISTENCIA SERVIDOR |
| Galería | guardar y recuperar | interfaz y API de creaciones existentes | PARCIAL, pruebas reales pendientes |
| Agentes IA | circuito ejecutor | simulación/configuración presentes; legado indica respuestas automáticas deshabilitadas | PENDIENTE EJECUCIÓN REAL |
| Publicidad | Meta PAUSED | interfaz y endpoint STAGE; contrato legado simula ID sin confirmación de Meta | PENDIENTE PRUEBA REAL DE META |
| Súper Admin | planes, cupos, créditos | interfaz y rutas de ajuste existentes | PARCIAL, pruebas de roles pendientes |
| Seguridad | aislamiento y regresión | pruebas con fixtures y controles de roles; no sustituye sesiones auténticas | PENDIENTE PRUEBA INTEGRAL |
| Interfaz | botones unidos a backend | panel extenso con acciones y adaptador de reorganización | PARCIAL |

## Orden causal y evidencias de esta intervención
1. Recuperación: inspección de GitHub, lectura de archivos existentes y rama; lectura de configuración/despliegue STAGE; identificación rama Floot.
2. Construcción/integración de funcionalidades: **sin escritura funcional realizada** en esta intervención; Floot rechazó herramientas por cuota y no se modifican productores protegidos a ciegas.
3. Regresión: existe suite `npm run test:comunity` configurada, pero no fue ejecutada en esta intervención. Los mocks no prueban proveedores reales.
4. Protección: registro documental en rama aislada, sin despliegue, sin cambiar MAIN ni servicios.
5. Checkpoint nuevo: **NO EMITIDO**; este registro no implica cumplimiento ni modifica la referencia CP-003.

**Siguiente transición:** verificar coincidencia entre archivos de Floot y GitHub cuando la cuota permita lectura; trabajar con respaldos y revisión CAS; completar M34/M35 y el resto por dependencias; validar integración, permisos y persistencia reales antes de cualquier nuevo checkpoint o despliegue.

VERDAD SOBRE VERDAD. AMARILLO NO ES ENTREGA.

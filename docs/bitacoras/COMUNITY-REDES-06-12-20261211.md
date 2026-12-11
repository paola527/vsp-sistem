# Comunity VSP STAGE — acciones 06–12 — 2026-12-11

- Base: 1aa5571d5ed7ba58ec4c495badbdb14dbf81d87a.
- Registro común: cffbaa24958f1c970a63111e6482d273a907cb41, CI 48747528849, 41/41 pruebas (incluidas integración y DOM), Render dep-dcdrg559fdbs73alfr9g live.
- Vigencia Meta: 31fbac2642fc9c706f7dcee3bebd3addb6f801ff, CI 48748007908, 43/43, Render dep-dcdrhk56e07s73a54hr0 live.
- HTTP real: raíz 200, auth-bridge-health 200, network-registry y verify sin sesión 401 no-store.
- /status y /api/status: 404 porque el entrypoint activo no registra esas rutas. Se incorpora diagnóstico mínimo con SELECT 1 y 503 ante fallo. Pendiente CI y despliegue de esta corrección.
- Render PostgreSQL: consulta externa rechazada por lista IP vacía. No se modificó la red ni se expusieron credenciales.
- Pendiente: sesión real existente, aislamiento autenticado, vigencia/alcance real de permisos, persistencia de cuentas y diez proveedores no implementados. No se declara entrega total.
- Sin Codex, BBB ni usuarios nuevos.

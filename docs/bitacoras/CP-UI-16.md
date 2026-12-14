# COMUNITY VSP® · CP-UI-16 · STAGE

Rama vsp-copia-mejorada. Se preserva la entrada / y se añade /cp-ui-16. Sin cambios en main, sin campañas, envíos o cobros.
Los cortes de Git son puntos de restauración. Para revertir, aplicar la inversa del cambio específico en la rama de STAGE y comprobar las pruebas antes del despliegue. En Floot, restaurar exclusivamente la rama aislada, sin tocar datos de usuarios.

## E1 · UI01–09 · 13 de diciembre de 2026 en Mérida

Base Git f452b89ff0e245f8f181172b1ccdadc097b2b3e0. Render dep-dcetenl6e07s73apgnv0 en c8cfc5b, diferencia exclusivamente documental. Floot 1797139132798, respaldo fc0a139e-4f95-4114-8b9a-e99ea968e957.
GitHub y Floot · UI01 inventario y respaldo. Antes de intervenir, 108 pruebas Node, 8 DOM y 10 suites de Floot aprobadas. El GET de la ruta nueva devolvía 404.
Floot y ChatGPT · UI02–07 en comunity/cp16 y floot-comunity/pages/cp-ui-16.tsx. Interfaz visual con registro explícito en la misma pantalla y negocio activo vacío hasta confirmar. UI08 se probó con Chromium en anchos 320, 390, 768 y 1440, con estados de datos controlados. UI09 pendiente de comprobación pública y equipos reales.
Regresión local de E1 con todas las pruebas .test.js más stage-ui-dom y stage-creator-ui, 119 aprobadas. Dos pruebas adicionales del creador con PostgreSQL 16.16. Tipos de Floot limpios. En este primer corte el formulario no transmite datos. El acceso operativo corresponde a E2.
Progreso acreditado conservador al preparar el corte: E1 7/9 · E2 0/11 · E3 0/13 · E4 0/9 · General 7/42.

E1 · Restauración 9fabc20, Floot ab9cdaa4-cb00-4c42-9089-7157ff9a7e80. Render dep-dcfni6a9lscs739ia6p0 live. 13 archivos coincidieron byte a byte, /status 200, ambos puentes 200. Página de Floot leída y marco presente. UI09 pendiente de validación final.

## E2 · UI10–20 · 13 de diciembre de 2026 en Mérida

Floot cc5190ea-7e20-459d-80f2-2cfe9e8b5b7f. Se creó comunity_channel_businesses vacía con FK de marca e inquilino antes de ampliar managePages. Comparación del código contra GitHub coincidente salvo salto final. Tipos y 10 suites aprobados. Ningún plan reasignado.
UI10–11. Chromium con API controlada completó solicitud, confirmación de ocho dígitos, registro, acceso, selección de negocio, navegación por las cuatro operaciones, desenlace y salida. Sin alta real ni envío de correo.
UI12–20. Se conservan 12 adaptadores. Cinco se muestran y verifican. Facebook e Instagram de la misma página comparten un cupo. Desenlace Meta local a CP16. El plan ausente bloquea la selección. PostgreSQL 16.16 pasó 3 pruebas de selección, reserva y creador, incluyendo carreras, límites y aislamiento. 122 pruebas de Node y DOM aprobadas. Pendientes OAuth real, correo y recorrido autenticado sin dobles.
Corte E2 · E1 7/9 · E2 1/11 (UI19, autoridad y selección en base aislada) · E3 0/13 · E4 0/9 · General 8/42.

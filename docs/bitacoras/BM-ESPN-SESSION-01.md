# BM-ESPN-SESSION-01 — bitácora causal y recuperación
**Canal:** ESPN  
**Rama exclusiva:** `vsp-copia-mejorada`  
**Revisión funcional desplegada:** `9bd8b42367d51dfa04b029747d419966af6d79bf`  
**Despliegue Render STAGE:** `dep-dcanb2e7bikc73d3k0o0` (LIVE confirmado anteriormente)  
**Fecha de consolidación:** 2026-12-06 UTC  
**Referencia de avance conservada:** 37.5%; **meta condicional:** 50%. Sin matriz de pesos verificable no se asigna porcentaje nuevo.

## Restricciones
No modificar main, GitHub Pages, versión pública, usuarios, contraseñas, membresías o registros existentes. No exponer sesiones ni JWT. No repetir BT-26, BT-27A, BT-28 o BT-29. No redeploy por documentación.

## Ejecuciones y evidencias
- **GitHub:** la rama estaba en el SHA `9bd8b42367d51dfa04b029747d419966af6d79bf` al iniciar la persistencia documental. Commit correctivo previo modificó `index.html` y `vsp-stage-unified-wiring.js`; el LIVE sigue sirviendo ese commit hasta un nuevo deploy (no solicitado).
- **Floot:** realizó anteriormente pruebas HTTP negativas de JWT/cookie en STAGE. En esta intervención intentó ejecutar una inspección de navegador Floot; el job devolvió error `hosted browser went away mid-execution`; **ninguna validación Safari del usuario pudo atribuirse a ese intento**. Consultó guía `test-accounts` sin crear cuentas y consultó logs de servidor (sin solicitudes registradas en el proyecto de preview durante la última hora) y buzón de pruebas (mensajes anteriores, no sesión actual). No se usaron códigos de restablecimiento antiguos.
- **Render:** lectura de `vsp_auth_stage` de 2026-12-06 14:45–15:12 UTC: 6 eventos `session_transfer` 401 `SESSION_MISSING_OR_INVALID_FORMAT`; 8 eventos `session_transfer` 200 `TOKEN_FORMAT_ACCEPTED`; 8 eventos `jwt_verification` 401 `UPSTREAM_SESSION_REJECTED`. Son mayoritariamente fixtures inválidas; **no hay ningún `jwt_verification` 200 en el intervalo revisado**, y el registro no identifica por sí solo al usuario. Una sesión real positiva queda **NO DEMOSTRADA**.
- **Verdalett-code:** se consultaron SKILL y OAM-01 para límites de autoridad; **no se ejecutó un ciclo autónomo del agente**, ni se considera acreditado G9.
- **Coordinación GPT:** transmitió llamadas explícitas a herramientas y documentó resultados; ninguna edición de código ni base de datos; reconoce que herramientas Floot son mediadas por GPT.

## BT y criterio de cierre real
| BT | Resultado |
| --- | --- |
| BT-26 / BT-28 / BT-29 | Corregidos y desplegados en revisión funcional `9bd8b42367d51dfa04b029747d419966af6d79bf` (histórico validado). |
| BT-27A | Negativos ya verificados; no reejecutados en esta intervención. |
| BT-27B | **PENDIENTE**. POST `/api/comunity/login` con credenciales auténticas existentes debe devolver 200, emitir cookie `vsp_stage_session` HttpOnly/Secure/SameSite=Lax/Path=/api/comunity y originar `jwt_verification` 200. |
| BT-30 | **PENDIENTE**. Inicio auténtico en Safari con apertura visible del workspace. |
| BT-31 | **PENDIENTE**. Usuario 3: GET `/api/comunity/tenants/{3,4,5}/brands` debe responder 200. |
| BT-32 | **PENDIENTE**. Usuario 3: GET `/api/comunity/tenants/{1,2}/brands` debe responder 403. |
| BT-33 | **PENDIENTE**. Usuario 1: negocio 2 HTTP 200, negocio 1 HTTP 403. |
| BT-34 | **PENDIENTE**. Usuario 2: negocio 1 HTTP 200, negocio 2 HTTP 403. |
| BT-25 / VD-06 | **PARCIAL**. Se demostró transporte para formatos sintéticos, no causa raíz de una sesión legítima. |
| BT-35 | **PENDIENTE**. Requiere pruebas positivas reales y regresión integral. |

## Interrupciones individuales
| Identificador | Qué quedó inconcluso | Recuperación |
| --- | --- | --- |
| Anteriores a INT-01 | La agrupación histórica no permite inventariar cierres independientes de GPT. | **NO DEMOSTRADO** |
| INT-01 | Regresión positiva de BT-27 no ejecutada. | **PARCIAL** |
| INT-02 | Evidencia de persistencia del commit correctivo. | **RECUPERADA** |
| INT-03 | Terminó primera respuesta sin esperar Render LIVE. | **RECUPERADA**, despliegue confirmado LIVE después. |
| INT-04 | Causa raíz definitiva JWT `VD-06/BT-25`. | **PARCIAL** |
| INT-05 | Emisión/aceptación real de cookie JWT, no solo negativos. | **PARCIAL** |
| INT-06 | Safari BT-30–32 y aislamiento cruzado BT-33–34 sin ejecutar. | **PENDIENTE** |

## Siguiente transición autorizada
Ejecutar login **de usuario existente por el flujo oficial**, sin inventar ni recopilar credenciales; observar solo resultados y atributos de cookie (no valor). Con sesión real verificar HTTP 200 para negocios propios y HTTP 403 para ajenos, después aislar usuarios 1 y 2 en ambas direcciones. Si hay fallo, determinar primera divergencia y corregir únicamente en STAGE/esta rama con aprobación y nueva regresión. Calcular el porcentaje solo con la matriz integral ponderada y evidencias documentadas.

## Protección y autoría
Entrada/orden: propietario, canal ESPN. Autoridad normativa: verdalett-code (solo consultada, no ejecución independiente). Ejecutor real de pruebas: conector Floot/Render. Persiste esta bitácora: conector GitHub invocado por GPT. Ninguna lectura prueba aceptación del JWT ni Safari. **VERDAD SOBRE VERDAD. AMARILLO NO ES ENTREGA.**

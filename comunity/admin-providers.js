'use strict';
const {randomBytes}=require('node:crypto');
const route='/api/comunity/super-admin/proveedores';
const allowed=s=>s?.source==='comunity'&&s.role==='super_admin'&&s.roleAuthority==='floot';
const sections=[
 ['Conectar el proyecto de pago',[
  ['Google AI Studio · Proyectos','Identifica el proyecto de Gemini que tiene la facturación activa.','Ver proyectos','https://aistudio.google.com/projects'],
  ['Gemini · Claves','Comprueba a qué proyecto pertenece la clave que utilizas en VSP.','Ver claves','https://aistudio.google.com/apikey'],
  ['Groq · Claves','Verifica la organización que recibió la recarga.','Ver claves','https://console.groq.com/keys'],
  ['Render · Conexión de VSP','En Environment, revisa GEMINI_API_KEY o GROQ_API_KEY. Una recarga en la misma cuenta de facturación no requiere cambiar la clave.','Abrir servicio','https://dashboard.render.com/web/srv-dc9a6qk9v7es739nugag/env']
 ]],
 ['Generación y créditos',[
  ['Gemini API','Imágenes y video de VSP. Comprueba el proyecto antes de recargar.','Facturación','https://aistudio.google.com/billing'],
  ['Google AI Studio','Consumo del proyecto de la API.','Ver consumo','https://aistudio.google.com/usage'],
  ['Google One','Créditos de IA para Flow según tu plan. Saldo separado de la API.','Ver créditos','https://one.google.com/ai/activity'],
  ['Google Flow','Consulta el saldo desde tu perfil de Google.','Abrir Flow','https://flow.google.com/'],
  ['Google AI','Compara las suscripciones de Google One.','Ver planes','https://one.google.com/about/google-ai-plans/'],
  ['Groq','Facturación del procesamiento de textos y prompts.','Facturación','https://console.groq.com/settings/billing/manage'],
  ['Groq · Uso','Revisa el consumo de tu organización.','Ver consumo','https://console.groq.com/settings/organization/usage'],
  ['Remotion','Licencias para renderizar videos.','Ver licencias','https://www.remotion.dev/pricing']
 ]],
 ['Servicios y comunicación',[
  ['Render','Servicios web y bases de datos del espacio de trabajo.','Facturación','https://dashboard.render.com/billing'],
  ['Floot','Planes del servicio existente.','Ver planes','https://floot.com/pricing'],
  ['Brevo','Correo y planes de envío.','Ver plan','https://app.brevo.com/billing'],
  ['Meta','Pagos de publicidad de Facebook e Instagram.','Ver pagos','https://business.facebook.com/billing_hub'],
  ['WhatsApp Business','Selecciona la cuenta comercial para revisar sus pagos.','Administrar','https://business.facebook.com/wa/manage/']
 ]],
 ['Cobros a clientes',[
  ['Stripe','Revisa pagos recibidos. Comprueba si estás en prueba o en producción.','Ver cobros','https://dashboard.stripe.com/payments']
 ]]
];
function page(nonce,statuses={},audit,seedance){
 const balance=({positive:'Saldo API disponible',empty:'Sin saldo API utilizable',denied:'Acceso al saldo denegado',disabled:'Desactivado'})[statuses.balance]||'Saldo API sin confirmar';
 const store=require('./fruta/credits');
 const state=id=>({available:'Acceso al modelo confirmado',missing:'Sin clave configurada',unreachable:'Proveedor sin respuesta',unconfirmed:'Acceso al modelo sin confirmar'})[statuses[id]]||'Verificación pendiente';
 const cards=sections.map(([heading,rows],index)=>`<section${index===1?' id="compras"':''}><h2>${heading}</h2><div class="grid">${rows.map(([name,detail,action,url])=>`
 <article><small>${new URL(url).hostname}</small><h3>${name}</h3><p>${detail}</p><div class="actions">
 <a href="${url}" target="_blank" rel="noopener noreferrer" aria-label="${action} · ${name}">${action} ↗</a>
 <button type="button" aria-label="Copiar enlace · ${name}">Copiar</button></div></article>`).join('')}</div></section>`).join('');
 return `<!doctype html><html lang="es-MX"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Compras y proveedores · Súper Admin VSP</title>
 <style nonce="${nonce}">
 *{box-sizing:border-box}body{margin:0;background:#f4f7f4;color:#172f27;font:16px/1.45 system-ui,sans-serif}
 header{background:#1f4f3b;color:white}header div,main{max-width:1080px;margin:auto;padding:22px}
 header div,.actions{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
 header a{color:white}h1{font-size:clamp(26px,4vw,36px);margin:6px 0}h2{font-size:20px;margin:28px 0 12px}
 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,298px),1fr));gap:14px}
 article{display:flex;flex-direction:column;padding:18px;border:1px solid #d9e3dc;border-radius:16px;background:white}
 h3{font-size:21px;margin:6px 0 0}small{color:#38634e}p{margin:5px 0 18px;color:#455e54}
 .actions{margin-top:auto}button,.actions a{font:600 15px/1.3 system-ui;padding:12px 15px;border:0;border-radius:10px;cursor:pointer;text-decoration:none;min-height:44px}
 button{background:#edf4ee;color:#1f4f3b}.actions a{background:#1f4f3b;color:white}
 input{width:100%;font-size:16px;padding:10px;margin-top:10px}output{display:block;position:sticky;bottom:12px;width:fit-content;margin:12px auto;background:#193c2d;color:white;border-radius:12px;padding:12px}output:empty{display:none}
 </style>
 <header><div><strong>COMUNITY VSP® · Súper Admin</strong><a href="/cp-ui-16">Carátula 2</a></div></header>
 <main id="enlazar"><h1>Compras y proveedores</h1>
 <article><h3>Enlazar créditos</h3><small>Acceso comprobado al arrancar el servidor</small>
 <p>Gemini · ${state('gemini')}<br>Kimi · ${balance}</p>
 ${statuses.kimi?'<p><a href="https://platform.kimi.ai/console/api-keys" target="_blank" rel="noopener noreferrer">Revisar organización y claves de Moonshot</a></p>':''}
 ${seedance?'<p><a href="'+route+'/seedance" target="_blank" rel="noopener noreferrer">Ver flyer animado de 5 segundos</a></p>':''}
 <strong>¿Dónde recargaste?</strong>
 <p>Para Gemini API o Kimi, verifica que VSP utilice una clave del proyecto u organización que pagaste. Si es otra, enlázala en Render y comprueba el acceso después del despliegue. Guarda la clave solo en Render.</p>
 <p>Para Google One o Flow, revisa el saldo en Google One. VSP no transfiere ese saldo a Gemini API. La conexión al modelo no acredita un pago ni suma créditos a tus clientes.</p>
 <h3>Frutanovelas · Gemini Omni</h3>
 <p>${audit?.ready?'<a href="'+route+'/escena" target="_blank" rel="noopener noreferrer">Ver prueba de 3 segundos</a>':'Video pendiente de validación'} · ${Number.isSafeInteger(audit?.tokens)?audit.tokens+' tokens informados por Google':'Consumo sin confirmar'}. Consulta el importe en Facturación.</p>
 <h3>Venta de créditos · ${store.shopReady()?'Configurada':'Desactivada'}</h3>
 <p>Simula un paquete de 10 escenas de 3 segundos. El cálculo no cambia precios ni activa cobros. Incluye en el costo los gastos de producción y los impuestos aplicables.</p>
 <div class="grid" id="simulator">
 <label>Costo por escena en MXN<input type="number" min="0.01" step="0.01" inputmode="decimal"></label>
 <label>Margen deseado (%)<input type="number" min="0.01" step="0.01" inputmode="decimal"></label>
 <label>Comisión variable (%)<input type="number" min="0" step="0.01" inputmode="decimal"></label>
 <label>Comisión fija por paquete en MXN<input type="number" min="0" step="0.01" inputmode="decimal"></label>
 </div><p role="status" id="price">Completa los cuatro campos para estimar el precio de venta.</p>
 <a href="#compras">Ir a compras y saldos ↓</a></article>
 <p>Abre el proveedor en otra pestaña. Si tu sesión sigue abierta en este navegador, podrás usarla. Verifica la cuenta y el importe antes de pagar. Abrir un enlace no genera cargos.</p>
 ${cards}<output role="status"></output></main>
 <script nonce="${nonce}">
 const quote=${store.quote.toString()};
 const inputs=[...document.querySelectorAll('#simulator input')];
 document.querySelector('#simulator').oninput=()=>{
  const values=inputs.map(i=>i.value&&i.validity.valid?String(Math.round(i.valueAsNumber*100)):'');
  const result=quote(values);
  const net=result?(result.cents*(1-values[2]/10000)-10*values[0]-Number(values[3]))/100:0;
  document.querySelector('#price').textContent=result?'Precio por 10 créditos $'+(result.cents/100).toFixed(2)+' MXN · Utilidad estimada $'+net.toFixed(2)+' MXN':'Revisa los cuatro datos, el margen y las comisiones. Precio mínimo del paquete $10 MXN.';
 };
 const statusBox=document.querySelector('output');let timer;
 for(const b of document.querySelectorAll('button'))b.onclick=async()=>{
  const card=b.closest('article'),url=card.querySelector('a').href;
  clearTimeout(timer);
  try{await navigator.clipboard.writeText(url);statusBox.textContent='Enlace copiado · '+card.querySelector('h3').textContent}
  catch{
   const input=card.querySelector('input')||document.createElement('input');
   input.readOnly=true;input.value=url;input.setAttribute('aria-label','Enlace del proveedor');card.append(input);input.focus();input.select();
   statusBox.textContent='Mantén pulsado el enlace y elige Copiar';
  }
  timer=setTimeout(()=>statusBox.textContent='',3200);
 };
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 </script></html>`;
}
function mount({app,authenticate,strictAdmin}){
 const {id}=require('./fruta/omni');
 const seedId=require('./seedance-check').id;
 app.get(route+'/seedance',authenticate,strictAdmin,async(req,res)=>{
  if(!allowed(req.vspSession))return res.sendStatus(403);
  const row=await app.locals.vspQaPool?.query('SELECT video FROM vsp_sc04_checks WHERE id=$1',[seedId]).catch(()=>null);
  if(!row?.rows[0]?.video)return res.sendStatus(404);
  return res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
   'Content-Disposition':'inline; filename="VSP-Seedance-5s.mp4"'}).type('video/mp4').send(row.rows[0].video);
 });
 app.get(route+'/escena',authenticate,strictAdmin,async(req,res)=>{
  if(!allowed(req.vspSession))return res.sendStatus(403);
  const row=await app.locals.vspQaPool?.query('SELECT video FROM vsp_omni_audit WHERE id=$1',[id]).catch(()=>null);
  if(!row?.rows[0]?.video)return res.sendStatus(404);
  return res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}).type('video/mp4').send(Buffer.from(row.rows[0].video));
 });
 app.get(route,authenticate,strictAdmin,async(req,res)=>{
  if(!allowed(req.vspSession))return res.sendStatus(403);
  const nonce=randomBytes(18).toString('base64');
  res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
   'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});
  const audit=await app.locals.vspQaPool?.query('SELECT tokens,video IS NOT NULL AS ready FROM vsp_omni_audit WHERE id=$1',[id]).catch(()=>null);
  const receipt=await app.locals.vspQaPool?.query('SELECT video IS NOT NULL AS ready FROM vsp_sc04_checks WHERE id=$1',[seedId]).catch(()=>null);
  return res.type('html').send(page(nonce,app.locals.creativeModelStatus,audit?.rows[0],receipt?.rows[0]?.ready));
 });
}
module.exports={mount,allowed,route};

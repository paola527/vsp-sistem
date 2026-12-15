import {bindDesign,toolsRow,kitFields,formatFor,stopVoice,animate} from '/cp-ui-16/flyer.mjs';
import {request} from '/cp-ui-16/session.mjs';
const $=id=>document.getElementById(id),root=$('guest-studio'),idea=$('guest-idea'),status=$('guest-status'),form=$('guest-brief'),state={};
let items=[],current=null,remaining=0,busy=false,editing=false,claimed=false,attempt=null,colorChanged=false;
const messages={INVALID_BRAND_STYLE:'Revisa el logo, el color y el estilo.',INVALID_PHOTO:'No se pudo usar la foto. Elige un JPG o PNG compatible.',GUEST_QUOTA_EXHAUSTED:'Ya utilizaste tus tres generaciones. Guarda tus diseños.',GUEST_DAILY_LIMIT:'Se alcanzó el límite de prueba de hoy. Tus diseños se conservan.',IMAGE_GENERATION_FAILED:'El motor no entregó una imagen. No se descontó una generación.',GENERATION_IN_PROGRESS:'Hay una generación en curso. Actualiza la página para recuperar el resultado.',GUEST_CLAIM_RETRY:'Tus diseños siguen guardados temporalmente. Intenta confirmar de nuevo.',RETRY_NEW_REQUEST:'La generación anterior falló. Intenta de nuevo.'};
async function api(path='',body){
 const r=await fetch('/api/comunity/landing-creative'+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(125000)});
 const d=await r.json().catch(()=>null);
 if(!r.ok||!d?.ok)throw Object.assign(Error(messages[d?.code]||'No se pudo completar. Tus diseños anteriores se conservan.'),{code:d?.code,status:r.status});
 return d;
}
function sync(){
 $('guest-balance').textContent=claimed?'Diseños transferidos a tu galería.':remaining+' de 3 generaciones gratuitas disponibles';
 $('guest-preview').hidden=!current||claimed;
 form.hidden=claimed||!!current&&!editing;
 $('guest-generate').disabled=busy||state.working||remaining<1||claimed;
 for(const id of ['guest-edit','guest-regenerate','guest-new'])$(id).disabled=busy||remaining<1||claimed;
 for(const id of ['guest-animate','guest-save','guest-pieces','guest-claim'])$(id).disabled=busy||claimed;
 $('guest-generate').textContent=editing?'Aplicar cambio':'Generar flyer';
 $('guest-account').inert=busy;
 $('guest-cancel').hidden=!editing;
 $('guest-refresh').disabled=busy||claimed;
 form.inert=busy;
 $('guest-options').inert=busy||!!state.working;
 $('guest-options').hidden=claimed;
 $('guest-pieces').disabled=busy||claimed||!!state.working;
 $('guest-gallery').hidden=!claimed;
}
function select(item){current=item;editing=false;$('guest-motion').replaceChildren();if(item){$('guest-art').src=item.imageUrl;$('guest-pieces').value=item.id;idea.value=item.idea.split('\nCTA: ')[0].split('\nColor: ')[0].split('\nTono: ')[0];$('guest-ratio').value=item.aspectRatio;$('guest-cta').value='';$('guest-tone').value='';colorChanged=false}sync()}
function apply(d,selected){items=d.pieces;remaining=d.remaining;claimed=d.claimed;$('guest-pieces').replaceChildren(...items.map((x,i)=>new Option('Diseño '+(i+1),x.id)));select(items.find(x=>x.id===selected)||items.at(-1)||null);if(claimed)$('guest-account').hidden=true}
async function run(fn){if(busy||state.working)return;busy=true;sync();try{await fn()}catch(e){status.textContent=e.message}finally{busy=false;sync()}}
$('guest-tools').innerHTML=toolsRow;
$('guest-kit').innerHTML=kitFields;
const designApi={saveStyle:kit=>api('/style',kit)};
function wireDesign(){bindDesign(root,{state,input:idea,api:designApi,live:()=>!claimed,note:m=>status.textContent=m,lock:()=>sync()})}
$('guest-color').oninput=()=>colorChanged=true;
$('guest-refresh').onclick=()=>run(async()=>{const d=await api();state.kit=d.kit;state.kitDraft=undefined;wireDesign();apply(d,current?.id)});
$('guest-cancel').onclick=()=>{stopVoice(state);select(current);status.textContent=''};
function flyerIdea(){return [idea.value.trim(),$('guest-cta').value&&'CTA: '+$('guest-cta').value,colorChanged&&'Color: '+$('guest-color').value,$('guest-tone').value&&'Tono: '+$('guest-tone').value].filter(Boolean).join('\n')}
function generate(regenerate=false){return run(async()=>{
 if(remaining<1||state.working)return;
 const parent=editing||regenerate?current:null;
 const text=(regenerate?current?.idea:idea.value.trim()?flyerIdea():'')?.trim();
 if(!text){status.textContent='Escribe tu idea.';idea.focus();return}
 stopVoice(state);const aspectRatio=formatFor(text,[],$('guest-ratio').value);
 const signature=JSON.stringify([text,aspectRatio,parent?.id,state.photo,state.kit]);
 if(attempt?.signature!==signature)attempt={signature,requestId:crypto.randomUUID()};
 status.textContent='Creando tu imagen…';
 try{const id=attempt.requestId;const d=await api('/generate',{idea:text,aspectRatio,parentId:parent?.id,photo:state.photo,requestId:id});attempt=null;apply(d,id);status.textContent='Tu imagen está lista.'}
 catch(e){if(e.code==='RETRY_NEW_REQUEST'||e.code==='IMAGE_GENERATION_FAILED')attempt=null;throw e}
 })}
form.onsubmit=e=>{e.preventDefault();void generate()};
$('guest-edit').onclick=()=>{editing=true;idea.value='';sync();idea.focus();status.textContent='Describe el cambio que deseas.'};
$('guest-regenerate').onclick=()=>void generate(true);
$('guest-new').onclick=()=>{stopVoice(state);select(null);idea.value='';$('guest-cta').value='';$('guest-tone').value='';colorChanged=false;root.querySelector('[data-remove-photo]').click();sync();idea.focus()};
$('guest-pieces').onchange=e=>select(items.find(x=>x.id===e.target.value));
$('guest-animate').onclick=()=>run(async()=>{await animate(current.imageUrl,$('guest-motion'));await api('/motion',{id:current.id});current.motion='reveal';status.textContent='Animación local de 5 segundos lista. Guarda para conservar el efecto.'});
async function destinations(preferred){
 const d=await request('tenants');
 const list=d.tenants.filter(t=>['owner','admin'].includes(t.role)).flatMap(t=>(t.brands||[]).map(b=>({tenantId:String(t.id),brandId:String(b.id),name:t.name+' · '+b.name})));
 const candidates=preferred?list.filter(t=>t.tenantId===String(preferred)):list;
 if(!candidates.length)throw Error('No se encontró una marca autorizada. Tus diseños se conservan.');
 $('guest-destination').replaceChildren(...candidates.map(x=>new Option(x.name,JSON.stringify({tenantId:x.tenantId,brandId:x.brandId}))));
 $('guest-destination-label').hidden=false;$('guest-claim').hidden=false;$('guest-register').hidden=true;$('guest-login-toggle').hidden=true;$('guest-login').hidden=true;
 if(candidates.length===1)await claim();
 else status.textContent='Selecciona la galería donde guardar tus diseños.';
}
async function claim(){const d=await api('/claim',JSON.parse($('guest-destination').value));if(!d.claimed)throw Error('Transferencia no confirmada.');claimed=true;remaining=0;current=null;$('guest-account').hidden=true;status.textContent='Tus diseños ya están guardados en tu galería personal.';sync()}
$('guest-save').onclick=()=>run(async()=>{
 $('guest-account').hidden=false;
 try{await destinations()}catch(e){if(e.status!==401)throw e;$('guest-register').hidden=false;status.textContent='Regístrate aquí para guardar todos tus diseños.'}
 $('guest-account').scrollIntoView({block:'nearest'});
});
$('guest-login-toggle').onclick=()=>{$('guest-login').hidden=false;$('guest-register').hidden=true};
$('guest-register').onsubmit=e=>{e.preventDefault();const el=e.currentTarget,f=new FormData(el);void run(async()=>{const d=await request('register','POST',{name:f.get('name').trim(),email:f.get('email').trim(),password:f.get('password')});el.reset();await destinations(d.tenantId)})};
$('guest-login').onsubmit=e=>{e.preventDefault();const f=new FormData(e.currentTarget);void run(async()=>{await request('login','POST',{email:f.get('email').trim(),password:f.get('password')});await destinations()})};
$('guest-claim').onclick=()=>run(claim);
void run(async()=>{const d=await api();state.kit=d.kit;wireDesign();apply(d)});

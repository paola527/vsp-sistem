// Shared by both studio surfaces. Nothing here assigns a plan or a business.
// Brand-only accounts reuse the existing brand endpoint. Never synthesize a social account.
export function singleBrand(s){
 const tenant=s.tenant;
 if(s.active||!Array.isArray(s.registry)||!['owner','admin'].includes(tenant?.role)||
    tenant.brands?.length!==1||!tenant.brands[0]?.id)return null;
 if(s.limit&&s.options?.some(v=>v.managed&&v.brandId))return null;
 return tenant.brands[0];
}
// Keep the existing persisted idea envelope backward compatible; the UI only shows the idea.
export const visualStyles=Object.freeze(['','Fotografía hiperrealista','Elegante y minimalista','Publicitario moderno','Ilustración artística','Caricatura','Lifestyle cinematográfico','Lifestyle natural HD','Publicidad Vintage Retro','Publicidad minimalista premium']);
const styleMarker='\nEstilo visual solicitado: ';
export function splitStyledIdea(value){
 let idea=String(value??''),visualStyle='',found=false;
 for(;;){
  const at=idea.lastIndexOf(styleMarker);
  if(at<0)break;
  const candidate=idea.slice(at+styleMarker.length).trim();
  if(!candidate||!visualStyles.includes(candidate))break;
  if(!found){visualStyle=candidate;found=true;}
  idea=idea.slice(0,at);
 }
 return {idea,visualStyle};
}
export function styledIdea(value,visualStyle=''){
 const {idea}=splitStyledIdea(value);
 return idea+(visualStyle&&visualStyles.includes(visualStyle)?styleMarker+visualStyle:'');
}
export function formatFor(idea='',channels=[],override=''){
 if(['4:5','1:1','16:9','9:16'].includes(override))return override;
 const s=idea.toLowerCase(), explicit=s.match(/\b(4:5|1:1|16:9|9:16)\b/);
 if(explicit)return explicit[1];
 if(/\b(historia[s]?|stories|story|reels?|shorts?|tiktok|vertical|estado de whatsapp)\b/.test(s))return '9:16';
 if(/\b(horizontal|youtube|portada|panorámic[oa])\b/.test(s))return '16:9';
 if(/\b(cuadrad[oa]|square)\b/.test(s))return '1:1';
 if(/\b(instagram|facebook|feed)\b/.test(s))return '4:5';
 const platforms=[...new Set(channels)];
 if(platforms.length===1&&platforms[0]==='youtube')return '16:9';
 if(platforms.length===1&&platforms[0]==='tiktok')return '9:16';
 return platforms.length&&platforms.every(p=>['instagram','facebook'].includes(p))?'4:5':'1:1';
}
function svg(path){
 return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>';
}
export const toolsRow=`<div class="idea-tools">
 <input type="file" accept="image/*" hidden data-photo>
 <button type="button" data-pick aria-label="Adjuntar foto o imagen de referencia">${svg('<path d="M21.44 11.05l-9.19 9.19a5.5 5.5 0 0 1-7.78-7.78l10.6-10.6a3.5 3.5 0 0 1 4.95 4.95L9.4 17.42a1.5 1.5 0 0 1-2.12-2.12l9.19-9.19"/>')}Adjuntar</button>
 <button type="button" data-voice>${svg('<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5M9 22h6"/>')}Dictar</button>
 <button type="button" hidden data-remove-photo aria-label="Quitar foto"><img alt="Foto adjunta"> ×</button>
 </div>`;
export const kitFields=`<fieldset class="brand-kit">
 <legend>Identidad del negocio</legend>
 <label>Logo<input type="file" accept="image/*" data-logo></label>
 <button type="button" data-clear-logo hidden><img alt="Logo"> Quitar logo</button>
 <label>Color principal<input type="color" data-tint></label>
 <label class="auto-color"><input type="checkbox" data-auto-color> Color automático</label>
 <label>Estilo habitual<input data-style maxlength="160" placeholder="Ej. cálido, con luz natural"></label>
 <button type="button" data-save-style>Guardar identidad</button>
 </fieldset>`;
export const flyerPresets=['Publicitario moderno','Fotografía hiperrealista','Elegante y minimalista','Ilustración artística','Caricatura','Publicidad Vintage Retro'];
export async function resize(file,logo){
 if(!file?.size||file.size>20000000||!/^image\/(png|jpeg|webp|heic|heif|avif)$/i.test(file.type))
  throw Error('Elige una foto de hasta 20 MB en un formato compatible con tu dispositivo.');
 const img=new Image(),src=URL.createObjectURL(file);
 try{
  img.src=src;await img.decode();
  const c=document.createElement('canvas'),ratio=Math.min(1,(logo?480:1600)/Math.max(img.naturalWidth,img.naturalHeight));
  c.width=Math.max(1,Math.round(img.naturalWidth*ratio));c.height=Math.max(1,Math.round(img.naturalHeight*ratio));
  const g=c.getContext('2d',{willReadFrequently:logo});
  if(!logo){g.fillStyle='white';g.fillRect(0,0,c.width,c.height)}
  g.drawImage(img,0,0,c.width,c.height);
  let color='';
  if(logo){
   const data=g.getImageData(0,0,c.width,c.height).data,bins=new Map();
   let max=0;
   for(let i=0;i<data.length;i+=16){
    const rgb=[data[i],data[i+1],data[i+2]];
    if(data[i+3]<190||Math.min(...rgb)>227||Math.max(...rgb)<32)continue;
    const key=rgb.map(v=>v>>4).join(','),count=(bins.get(key)||0)+1;
    bins.set(key,count);
    if(count>max){max=count;color='#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('')}
   }
  }
  const url=c.toDataURL(logo?'image/png':'image/jpeg',.85);
  if(!url.startsWith('data:image/')||url.length>(logo?1100000:3000000))throw Error();
  return {url,color};
 }catch{throw Error('No se pudo leer la imagen. Intenta con un JPG o PNG más pequeño.')}
 finally{URL.revokeObjectURL(src)}
}
export function bindDesign(root,{state,input,api,live,note,lock}){
 const el=name=>root.querySelector('[data-'+name+']'),photo=el('photo'),mic=el('voice'),kit=el('save-style');
 const current=()=>live()&&root.isConnected;
 const run=async work=>{
  if(!current()||state.working)return;
  state.working=true;lock(true);
  try{await work()}catch(e){if(current())note(e.message)}
  finally{state.working=false;if(current())lock(false)}
 };
 if(photo&&input){
  const display=()=>{
   const clear=el('remove-photo');
   clear.hidden=!state.photo;
   if(state.photo)clear.querySelector('img').src=state.photo;
   else clear.querySelector('img').removeAttribute('src');
  };
  display();
  el('pick').onclick=()=>photo.click();
  el('remove-photo').onclick=()=>{state.photo=undefined;display()};
  photo.onchange=()=>{
   const file=photo.files[0];photo.value='';
   if(file)void run(async()=>{
    const prepared=await resize(file,false);
    if(current()){state.photo=prepared.url;display();note('Foto lista. Se usará en la imagen.')}
   });
  };
  mic.onclick=()=>{
   const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
   if(!Speech){input.focus();note('Usa el micrófono del teclado para dictar tu idea.');return}
   if(state.recognition){state.recognition.stop();return}
   const recognition=new Speech();
   recognition.lang='es-MX';recognition.interimResults=false;
   const done=()=>{if(state.recognition===recognition){state.recognition=null;mic.removeAttribute('aria-pressed');mic.innerHTML=original}};
   const original=mic.innerHTML;
   recognition.onresult=e=>{
    if(!current()||!input.isConnected||input.disabled||state.recognition!==recognition)return;
    input.value=(input.value+' '+e.results[0][0].transcript).trim().slice(0,input.maxLength);
    input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();
   };
   recognition.onerror=()=>{if(current()&&state.recognition===recognition)note('No se pudo dictar. Permite el micrófono o usa el del teclado.');done()};
   recognition.onend=done;
   try{state.recognition=recognition;recognition.start();mic.textContent='Detener';mic.setAttribute('aria-pressed','true')}
   catch{done();note('Usa el micrófono de tu teclado para dictar.')}
  };
 }
 if(!kit)return;
 const field=kit.closest('fieldset'),auto=el('auto-color'),tint=el('tint'),style=el('style'),clear=el('clear-logo');
 field.hidden=!api;
 const draft=state.kitDraft??={logo:state.kit?.logo||'',color:state.kit?.color||'',style:state.kit?.style||''};
 const draw=()=>{
  clear.hidden=!draft.logo;
  if(draft.logo)clear.querySelector('img').src=draft.logo;
  else clear.querySelector('img').removeAttribute('src');
  tint.value=draft.color||'#176d67';auto.checked=!draft.color;style.value=draft.style;
 };
 draw();
 clear.onclick=()=>{draft.logo='';draw()};
 auto.onchange=()=>draft.color=auto.checked?'':tint.value;
 tint.oninput=()=>{draft.color=tint.value;auto.checked=false};
 style.oninput=()=>draft.style=style.value;
 el('logo').onchange=e=>{
  const file=e.target.files[0];e.target.value='';
  if(file)void run(async()=>{
   const {url,color}=await resize(file,true);
   if(current()){draft.logo=url;draft.color||=color;draw();note('Revisa y guarda la identidad para aplicarla.')}
  });
 };
 kit.onclick=()=>run(async()=>{
  const data=await api.saveStyle(draft);
  if(current()){state.kit=data.kit;Object.assign(draft,data.kit);draw();note('Identidad guardada para los próximos diseños.')}
 });
}
export function stopVoice(state){
 const voice=state?.recognition;
 if(voice){state.recognition=null;voice.abort()}
}
export async function shareImage(url,note){
 const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(url);
 if(!match){note('Abre la imagen guardada para compartirla.');return}
 const name='flyer-vsp.'+match[1].slice(6);
 try{
  if(navigator.share){
   const bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));
   const files=[new File([bytes],name,{type:match[1]})];
   if(navigator.canShare?.({files})){
    note('Elige WhatsApp y confirma el destinatario en tu dispositivo.');
    await navigator.share({files});return;
   }
  }
 }catch(e){if(e.name==='AbortError'){note('Se canceló el envío.');return}}
 const a=document.createElement('a');a.href=url;a.download=name;a.click();
 note('Adjunta el archivo descargado en WhatsApp. Este navegador no permite compartir la imagen directamente.');
}

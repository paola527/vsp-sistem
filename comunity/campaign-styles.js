'use strict';
const sharp=require('sharp');
const {createHash}=require('node:crypto');
const {generateWithPlan}=require('./stage-flyers');

const directions=[
 'Portada. Composición diagonal dinámica, contrapicado y bloques de color, oferta en primer plano.',
 'Detalle. Acercamiento fotográfico lateral a la textura del producto, luz rasante y fondo desenfocado.',
 'Vista cenital en una escena despejada, sujeto desplazado al tercio inferior y tipografía fina.',
 'Escena panorámica reinterpretada con pinceladas, perspectiva dibujada a mano y siluetas en capas.',
 'Nueva escena cómica. Personifica el producto en acción mediante líneas expresivas y formas exageradas.',
 'Cierre. Cartel impreso de época, perspectiva frontal, trama de puntos y marcos ornamentales.'
];
function reject(code){throw Object.assign(Error(code),{code})}
const retries=[
 'Recrea desde cero, con foco a la izquierda, silueta asimétrica, luz lateral y espacio negativo a la derecha.',
 'La miniatura solo identifica el producto. Redibuja desde otro ángulo con planos de profundidad separados, protagonista a la derecha y contraluz suave. No reproduzcas la composición de referencia.',
 'Recompón en triángulo con primer plano amplio, luz difusa y fondo arquitectónico.'
];
async function stylePrompts(plan,attemptVariant=0){
 if(!Number.isSafeInteger(attemptVariant)||attemptVariant<0)reject('INVALID_STYLE_INPUT');
 const variation=attemptVariant?' '+retries[(attemptVariant-1)%retries.length]:'';
 const {flyerPresets,styledIdea,splitStyledIdea}=await import('./cp16/design.mjs');
 if(typeof plan?.flyer!=='string'||!plan.flyer.trim()||flyerPresets.length!==6)reject('INVALID_STYLE_PLAN');
 const brief=splitStyledIdea(plan.flyer).idea.trim();
 return flyerPresets.map((name,index)=>{
  let idea=styledIdea(brief+'\nUsa el original solo como referencia del producto. Respeta marca, oferta, precio, texto y paleta aprobados. Sin datos nuevos. Cambia la escena completa, el ángulo y la iluminación. Evita pegar la foto o el flyer en otro fondo. '+directions[index]+variation,name);
  // Never truncate the approved brief (the price can be its last token).
  if(idea.length>2000&&variation)idea=styledIdea(brief+'\nConserva marca, oferta, precio, texto y paleta. Sin datos nuevos. No copies la foto. '+directions[index]+variation,name);
  if(idea.length>2000)reject('STYLE_PROMPT_TOO_LONG');
  return {name,idea};
 });
}
function decode(url){
 if(typeof url!=='string'||url.length>12000100||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url))reject('INVALID_STYLE_IMAGE');
 return sharp(Buffer.from(url.slice(url.indexOf(',')+1),'base64'),{limitInputPixels:18000000,failOn:'error'}).rotate().flatten({background:'#fff'});
}
async function normalize(url){
 const bytes=await decode(url).resize(1080,1350,{fit:'contain',background:'#fff'}).jpeg({quality:94}).toBuffer();
 return 'data:image/jpeg;base64,'+bytes.toString('base64');
}
// Compare aligned product regions, not file hashes. A scaled down original
// placed on a new background can occur anywhere inside the second image.
const W=64,H=80;
async function grid(url){
 return decode(url).resize(W,H,{fit:'fill'}).greyscale().raw().toBuffer();
}
// Independent shape check. The signed Laplacian removes smooth gradients,
// so two unrelated subjects against the same backdrop cannot pass on tone alone.
function edgeAgreement(a,b,width,height){
 let aa=0,bb=0,ab=0;
 for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
  const i=y*width+x;
  const u=4*a[i]-a[i-1]-a[i+1]-a[i-width]-a[i+width];
  const v=4*b[i]-b[i-1]-b[i+1]-b[i-width]-b[i+width];
  aa+=u*u;bb+=v*v;ab+=u*v;
 }
 return aa&&bb?ab/Math.sqrt(aa*bb):0;
}
function contains(frame,target){
 const region=new Uint8Array(144),reference=new Uint8Array(144);
 for(let i=0;i<12;i++)for(let j=0;j<12;j++)
  reference[12*i+j]=target[(18+4*i)*W+Math.floor(W*(.17+j*.06))];
 for(let width=W;width>=16;width-=2){
  const height=Math.round(width*H/W);
  // Probe the central region so a new headline or footer cannot hide a copy.
  const rows=[],cols=[];
  for(let i=0;i<12;i++){
   rows.push(Math.floor(height*(.225+i*.05))*W);
   cols.push(Math.floor(width*(.17+i*.06)));
  }
  for(let y=0;y<=H-height;y+=2)for(let x=0;x<=W-width;x+=2){
   let sum=0,sum2=0,product=0,a=0,b=0,delta=0;
   for(let i=0;i<12;i++){
    const base=y*W+x+rows[i];
    for(let j=0;j<12;j++){
     const f=frame[base+cols[j]],t=reference[12*i+j];
     region[12*i+j]=f;
     sum+=f;sum2+=t;product+=f*t;a+=f*f;b+=t*t;delta+=Math.abs(f-t);
    }
   }
   const v=a*144-sum*sum,w=b*144-sum2*sum2;
   if(v<=144*144*100||w<=144*144*100)continue;
   const tone=(product*144-sum*sum2)/Math.sqrt(v*w);
   if(delta>=144*5&&tone<=(width===W?.945:.915))continue;
   const edges=edgeAgreement(region,reference,12,12);
   if(edges>=.72)return Math.round(100*Math.min(1,(tone+edges)/2));
  }
 }
 return 0;
}
function match(a,b){
 if(a.equals(b))return 100;
 let delta=0;
 for(let i=0;i<a.length;i++)delta+=Math.abs(a[i]-b[i]);
 if(delta<a.length*3&&edgeAgreement(a,b,W,H)>=.8)return Math.round(100*(1-delta/(255*a.length)));
 return contains(a,b)||contains(b,a);
}
async function visuallySimilar(url,other){
 return match(await grid(url),await grid(other))>0;
}
async function assertDistinct(url,previous,keys=[]){
 const candidate=await grid(url);
 for(const [i,saved] of previous.entries()){
  const score=match(candidate,await grid(saved));
  if(score)throw Object.assign(Error('STYLE_DUPLICATE'),{code:'STYLE_DUPLICATE',match:keys[i]||(i?'card'+i:'original'),score});
 }
}
function checked(result){
 if(result?.status!==200||!result.data?.ok)reject(result?.data?.code||'STYLE_STORAGE_UNCONFIRMED');
 return result.data;
}
// Only the scoped worker may supply consent, original, previous and requestId.
// The existing flyer store owns leases, quotas and idempotent approvals.
async function generateStyle({store,geminiRouter,scope,requestId,plan,index,original,previous,previousKeys,attemptVariant=0,approved}){
 if(approved!==true)reject('STYLE_APPROVAL_REQUIRED');
 if(!Number.isInteger(index)||index<0||index>=6||!Array.isArray(previous)||previous.length>5||
    !scope?.businessKey||!scope.tenantId||!scope.brandId||typeof requestId!=='string'||!requestId)reject('INVALID_STYLE_INPUT');
 if(previousKeys!==undefined&&(!Array.isArray(previousKeys)||previousKeys.length!==previous.length||
    !previousKeys.every(k=>/^card[1-6]$/.test(k))))reject('INVALID_STYLE_INPUT');
 const keys=['original',...(previousKeys||[])];
 const {name,idea}=(await stylePrompts(plan,attemptVariant))[index];
 const {tenantId,brandId,businessKey}=scope,owner={tenantId,brandId,businessKey};
 // Repeated layout rejection: retain a small product reference, not a full-resolution poster.
 const photo=attemptVariant>=2?'data:image/jpeg;base64,'+(await decode(original)
  .resize(256,320,{fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toBuffer()).toString('base64'):
  await normalize(original);
 const input={...owner,requestId,idea,aspectRatio:'4:5',mode:'style_transform',regenerate:false,
  photoHash:createHash('sha256').update(original).digest('hex')};
 // Persist the actual delivery resolution, not just a resized browser preview.
 let normalized;
 const adapter=async payload=>{
  if(payload.operation==='flyer_commit'){
   // A rejected duplicate must not surface in Borradores or be saved later as a paid flyer.
   try{
    normalized=await normalize(payload.imageUrl);
    await assertDistinct(normalized,[original,...previous],keys);
   }catch(error){
    const {imageUrl,...lease}=payload;
    await store({...lease,operation:'flyer_release'});
    throw error;
   }
   return store({...payload,imageUrl:normalized});
  }
  return store(payload);
 };
 let paymentRequired=false;
 const provider={generateFlyerImage:async payload=>{
  try{return await geminiRouter.generateFlyerImage(payload)}
  catch(e){paymentRequired=e?.message==='IMAGE_PROVIDER_HTTP_402';throw e}
 }};
 const response=await generateWithPlan(adapter,provider,input,photo);
 if(paymentRequired&&response?.data?.code==='IMAGE_GENERATION_FAILED')reject('IMAGE_PROVIDER_HTTP_402');
 const result=checked(response);
 const id=result.id,url=normalized||result.imageUrl;
 if(!id||!url)reject('STYLE_STORAGE_UNCONFIRMED');
 if(!normalized)await assertDistinct(url,[original,...previous],keys);
 if(!result.saved){
  const creation={...owner,creationId:id};
  if(!checked(await store({...creation,operation:'flyer_approve'})).approved)reject('STYLE_APPROVAL_UNCONFIRMED');
  if(!checked(await store({...creation,operation:'flyer_save',name:(name+' · '+(plan.title||'Campaña')).slice(0,140)})).saved)reject('STYLE_STORAGE_UNCONFIRMED');
 }
 return {id,url,name,type:'image',saved:true};
}
module.exports={stylePrompts,normalize,visuallySimilar,assertDistinct,generateStyle};

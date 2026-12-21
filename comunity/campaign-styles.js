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
async function stylePrompts(plan){
 const {flyerPresets,styledIdea,splitStyledIdea}=await import('./cp16/design.mjs');
 if(typeof plan?.flyer!=='string'||!plan.flyer.trim()||flyerPresets.length!==6)reject('INVALID_STYLE_PLAN');
 const brief=splitStyledIdea(plan.flyer).idea.trim();
 return flyerPresets.map((name,index)=>{
  const idea=styledIdea(brief+'\nUsa el original solo como referencia del producto. Respeta marca, oferta, precio, texto y paleta aprobados. Sin datos nuevos. Cambia la escena completa, el ángulo y la iluminación. Evita pegar la foto o el flyer en otro fondo. '+directions[index],name);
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
function contains(frame,target){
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
    const base=y*W+x+rows[i],offset=(18+4*i)*W;
    for(let j=0;j<12;j++){
     const f=frame[base+cols[j]],t=target[offset+Math.floor(W*(.17+j*.06))];
     sum+=f;sum2+=t;product+=f*t;a+=f*f;b+=t*t;delta+=Math.abs(f-t);
    }
   }
   const v=a*144-sum*sum,w=b*144-sum2*sum2;
   if(v>144*144*100&&w>144*144*100&&
     (delta<144*5||product*144-sum*sum2>Math.sqrt(v*w)*(width===W?.945:.915)))return true;
  }
 }
 return false;
}
function match(a,b){
 let delta=0;
 for(let i=0;i<a.length;i++)delta+=Math.abs(a[i]-b[i]);
 return delta<a.length*3||contains(a,b)||contains(b,a);
}
async function visuallySimilar(url,other){
 return match(await grid(url),await grid(other));
}
async function assertDistinct(url,previous){
 const candidate=await grid(url);
 for(const saved of previous)if(match(candidate,await grid(saved)))reject('STYLE_DUPLICATE');
}
function checked(result){
 if(result?.status!==200||!result.data?.ok)reject(result?.data?.code||'STYLE_STORAGE_UNCONFIRMED');
 return result.data;
}
// Only the scoped worker may supply consent, original, previous and requestId.
// The existing flyer store owns leases, quotas and idempotent approvals.
async function generateStyle({store,geminiRouter,scope,requestId,plan,index,original,previous,approved}){
 if(approved!==true)reject('STYLE_APPROVAL_REQUIRED');
 if(!Number.isInteger(index)||index<0||index>=6||!Array.isArray(previous)||previous.length>5||
    !scope?.businessKey||!scope.tenantId||!scope.brandId||typeof requestId!=='string'||!requestId)reject('INVALID_STYLE_INPUT');
 const {name,idea}=(await stylePrompts(plan))[index];
 const {tenantId,brandId,businessKey}=scope,owner={tenantId,brandId,businessKey};
 const photo=await normalize(original);
 const input={...owner,requestId,idea,aspectRatio:'4:5',mode:'style_transform',regenerate:false,
  photoHash:createHash('sha256').update(original).digest('hex')};
 // Persist the actual delivery resolution, not just a resized browser preview.
 let normalized;
 const adapter=async payload=>{
  if(payload.operation==='flyer_commit'){
   // A rejected duplicate must not surface in Borradores or be saved later as a paid flyer.
   try{
    normalized=await normalize(payload.imageUrl);
    await assertDistinct(normalized,[original,...previous]);
   }catch(error){
    const {imageUrl,...lease}=payload;
    await store({...lease,operation:'flyer_release'});
    throw error;
   }
   return store({...payload,imageUrl:normalized});
  }
  return store(payload);
 };
 const result=checked(await generateWithPlan(adapter,geminiRouter,input,photo));
 const id=result.id,url=normalized||result.imageUrl;
 if(!id||!url)reject('STYLE_STORAGE_UNCONFIRMED');
 if(!normalized)await assertDistinct(url,[original,...previous]);
 if(!result.saved){
  const creation={...owner,creationId:id};
  if(!checked(await store({...creation,operation:'flyer_approve'})).approved)reject('STYLE_APPROVAL_UNCONFIRMED');
  if(!checked(await store({...creation,operation:'flyer_save',name:(name+' · '+(plan.title||'Campaña')).slice(0,140)})).saved)reject('STYLE_STORAGE_UNCONFIRMED');
 }
 return {id,url,name,type:'image',saved:true};
}
module.exports={stylePrompts,normalize,visuallySimilar,assertDistinct,generateStyle};

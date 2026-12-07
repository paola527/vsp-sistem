'use strict';
// ESPN C01: provider adapter only; caller must enforce tenant authorization and authoritative quota reservation/settlement before invoking.
async function generateFlyer({brief,cta='',brand='',tone='Profesional',aspectRatio='1:1',logo,key,model='gemini-2.5-flash-image',performFetch=globalThis.fetch}={}) {
  const valid=(s,max)=>typeof s==='string'&&s.length<=max;
  const image=(mime,data,max)=>typeof data==='string'&&data.length<=max&&data.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(data)&&((mime==='image/png'&&data.startsWith('iVBORw0KGgo'))||(mime==='image/jpeg'&&data.startsWith('/9j/'))||(mime==='image/webp'&&data.startsWith('UklGR')));
  if(!valid(brief,300)||!brief.trim()||!valid(cta,80)||!valid(brand,160)||!valid(tone,120)||!['1:1','4:5','9:16'].includes(aspectRatio))return {status:400,code:'INVALID_CREATIVE_BRIEF'};
  if(logo&&!image(logo.mimeType,logo.data,2097152))return {status:400,code:'INVALID_LOGO'};
  if(!key||!/^gemini-[a-z0-9.-]+$/.test(model))return {status:503,code:'IMAGE_PROVIDER_NOT_CONFIGURED'};
  const parts=[{text:'Genera un flyer publicitario profesional en español. Mantén legibles los textos, respeta la marca y el logotipo suministrados y no inventes precios ni promociones. Datos del diseño: '+JSON.stringify({brief,cta,brand,tone,aspectRatio})}];
  if(logo)parts.push({inlineData:{mimeType:logo.mimeType,data:logo.data}});
  try{
    const r=await performFetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{
      method:'POST',redirect:'error',headers:{'Content-Type':'application/json','x-goog-api-key':key},signal:globalThis.AbortSignal?.timeout(60000),
      body:JSON.stringify({contents:[{role:'user',parts}],generationConfig:{responseModalities:['TEXT','IMAGE'],imageConfig:{aspectRatio}}})
    });
    if(!r.ok)return {status:r.status===429?429:502,code:'IMAGE_PROVIDER_HTTP_'+r.status};
    const d=await r.json(),candidate=d?.candidates?.[0];
    if(candidate?.finishReason!=='STOP')return {status:502,code:'IMAGE_PROVIDER_INCOMPLETE'};
    const item=candidate.content?.parts?.map(p=>p.inlineData).find(p=>p&&image(p.mimeType,p.data,12000000));
    if(!item)return {status:502,code:'IMAGE_PROVIDER_NO_IMAGE'};
    return {status:200,source:'gemini',model,aspectRatio,image:{mimeType:item.mimeType,data:item.data}};
  }catch{return {status:502,code:'IMAGE_PROVIDER_UNAVAILABLE'};}
}
module.exports={generateFlyer};

'use strict';
const {randomUUID}=require('node:crypto');

const allowedMimes=new Set(['image/png','image/jpeg','image/webp']);
const maxBytes=20*1024*1024;
const imageMagic={
  'image/png': buf=>buf.length>=8&&buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
  'image/jpeg': buf=>buf.length>=3&&buf[0]===255&&buf[1]===216&&buf[2]===255,
  'image/webp': buf=>buf.length>=12&&buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP'
};

function extractImage(data){
  const candidates=data?.candidates?.[0]?.content?.parts;
  if(!Array.isArray(candidates))return null;
  for(const part of candidates){
    const inline=part?.inlineData||part?.inline_data;
    const mime=inline?.mimeType||inline?.mime_type;
    const b64=inline?.data;
    if(!allowedMimes.has(mime)||typeof b64!=='string'||b64.length>Math.ceil(maxBytes/3)*4+8||!b64.length)continue;
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))continue;
    const bytes=Buffer.from(b64,'base64');
    if(bytes.length&&bytes.length<=maxBytes&&imageMagic[mime](bytes))
      return {mime,b64};
  }
  return null;
}
function createGeminiCreativeHandler({getKey=()=>process.env.GEMINI_API_KEY,
  getModel=()=>process.env.GEMINI_IMAGE_MODEL||'gemini-2.5-flash-image',
  fetcher=globalThis.fetch,timeoutMs=90000}={}){
  return async function generateCreative(req,res){
    const prompt=typeof req.body?.prompt==='string'?req.body.prompt.trim():'';
    if(!prompt||prompt.length>2000)
      return res.status(400).json({error:'Prompt requerido, máximo 2000 caracteres.'});
    const key=String(getKey()||'').trim();
    if(!key)return res.status(503).json({error:'El motor Gemini no está configurado en este servidor.'});
    const model=String(getModel()||'').trim();
    if(!/^gemini-[a-zA-Z0-9.-]{3,80}$/.test(model))
      return res.status(503).json({error:'El modelo Gemini configurado no es válido.'});
    try{
      const response=await fetcher('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{
        method:'POST',redirect:'error',
        headers:{'Content-Type':'application/json','x-goog-api-key':key},
        body:JSON.stringify({
          contents:[{role:'user',parts:[{text:'Genera una imagen publicitaria profesional con fotografía o ilustración de alta calidad. Representa fielmente el producto o escena del usuario, sin inventar precios, promociones ni logotipos. No sustituyas el producto por letras. Instrucción visual: '+prompt}]}],
          generationConfig:{responseModalities:['IMAGE'],imageConfig:{aspectRatio:'1:1'}}
        }),
        signal:AbortSignal.timeout(timeoutMs)
      });
      if(!response.ok){
        if(response.status===429)return res.status(429).json({error:'Google alcanzó su cuota de generación de imágenes. Revisa los límites del proyecto.'});
        return res.status(502).json({error:'Gemini rechazó la generación. Comprueba el acceso al modelo y los créditos del proyecto.',providerStatus:response.status});
      }
      const raw=await response.json();
      const image=extractImage(raw);
      if(!image)return res.status(502).json({error:'Gemini no entregó una imagen válida.'});
      return res.set('Cache-Control','no-store').json({ok:true,id:randomUUID(),imageUrl:'data:'+image.mime+';base64,'+image.b64,provider:'gemini',model});
    }catch{
      return res.status(502).json({error:'No fue posible completar la generación de Gemini.'});
    }
  };
}
module.exports={createGeminiCreativeHandler,extractImage};

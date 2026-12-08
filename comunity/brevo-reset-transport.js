'use strict';
// STAGE-only Brevo transport. The caller retains ownership of reset codes.
async function sendResetEmail({email,code}, {env=process.env, fetchImpl=globalThis.fetch}={}) {
  const key=env.VSP_RESET_MAIL_API_KEY, sender=env.BREVO_SENDER_EMAIL;
  const validEmail=v=>typeof v==='string'&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  if(!key||!validEmail(sender)) return {ok:false,code:'BREVO_NOT_CONFIGURED'};
  if(!validEmail(email)||typeof code!=='string'||!/^\d{8}$/.test(code)) return {ok:false,code:'INVALID_RESET_MAIL'};
  try {
    const r=await fetchImpl('https://api.brevo.com/v3/smtp/email',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{'api-key':key,'content-type':'application/json','accept':'application/json'},
      body:JSON.stringify({sender:{name:'Comunity VSP',email:sender},to:[{email}],
        subject:'Código de recuperación — Comunity VSP',
        textContent:'Tu código de recuperación es '+code+'. Caduca en 15 minutos. Si no lo solicitaste, ignora este correo.'})
    });
    if(!r.ok)return {ok:false,code:'BREVO_HTTP_'+r.status};
    const data=await r.json();
    return typeof data.messageId==='string'&&data.messageId.length>0
      ? {ok:true,messageId:data.messageId}:{ok:false,code:'BREVO_ACCEPTANCE_UNCONFIRMED'};
  }catch{return {ok:false,code:'BREVO_TRANSPORT_FAILED'};}
}
module.exports={sendResetEmail};

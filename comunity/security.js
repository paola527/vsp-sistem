'use strict';
const crypto = require('node:crypto');

function safeEqual(a,b){
  if(typeof a!=='string'||typeof b!=='string') return false;
  const aa=Buffer.from(a),bb=Buffer.from(b);
  return aa.length===bb.length && crypto.timingSafeEqual(aa,bb);
}

function verifyMetaSignature(rawBody, signature, secret){
  if(!Buffer.isBuffer(rawBody)||!secret||typeof secret!=='string')return false;
  if(typeof signature!=='string'||!/^sha256=[0-9a-f]{64}$/i.test(signature))return false;
  const expected='sha256='+crypto.createHmac('sha256',secret).update(rawBody).digest('hex');
  return safeEqual(signature.toLowerCase(),expected);
}

function extractMetaEvents(body){
  if(!body||!['page','instagram'].includes(body.object)||!Array.isArray(body.entry))return [];
  if(body.object==='instagram'){
    const events=[];
    for(const entry of body.entry.slice(0,100)){
      const pageId=String(entry?.id||'').trim();
      if(!/^\d{1,32}$/.test(pageId))continue;
      for(const ev of (Array.isArray(entry.messaging)?entry.messaging:[]).slice(0,100)){
        const sender=String(ev?.sender?.id||'');
        const message=String(ev?.message?.text||'').trim().slice(0,2000);
        const eventId=String(ev?.message?.mid||'');
        if(!sender||sender===pageId||!message||!eventId||ev?.message?.is_echo)continue;
        events.push({platform:'instagram',pageId,channel:'messenger',eventId,sender,message});
      }
      for(const change of (Array.isArray(entry.changes)?entry.changes:[]).slice(0,100)){
        const v=change?.value;
        const sender=String(v?.from?.id||'');
        const message=String(v?.text||'').trim().slice(0,2000);
        const eventId=String(v?.id||'');
        if(change?.field!=='comments'||!sender||sender===pageId||!message||!eventId)continue;
        events.push({platform:'instagram',pageId,channel:'comment',eventId,sender,message});
      }
    }
    return events.slice(0,500);
  }
  const events=[];
  for(const entry of body.entry.slice(0,100)){
    const pageId=String(entry?.id||'').trim();
    if(!pageId)continue;
    for(const ev of (Array.isArray(entry.messaging)?entry.messaging:[]).slice(0,100)){
      const sender=String(ev?.sender?.id||'').trim();
      const text=String(ev?.message?.text||'').trim().slice(0,4000);
      const eventId=String(ev?.message?.mid||'').trim();
      if(!sender||!text||!eventId||sender===pageId||ev?.message?.is_echo)continue;
      events.push({pageId,channel:'messenger',eventId,sender,message:text});
    }
    for(const change of (Array.isArray(entry.changes)?entry.changes:[]).slice(0,100)){
      const v=change?.value;
      const sender=String(v?.from?.id||'').trim();
      const text=String(v?.message||'').trim().slice(0,4000);
      const eventId=String(v?.comment_id||'').trim();
      if(change?.field!=='feed'||v?.verb!=='add'||v?.item!=='comment'||!text||!eventId||sender===pageId)continue;
      events.push({pageId,channel:'comment',eventId,sender,message:text});
    }
  }
  return events.slice(0,500);
}

module.exports={safeEqual,verifyMetaSignature,extractMetaEvents};

'use strict';
// PI shared dispatch primitive. Same reservation table and fingerprint as prior immediate sender.
// Scheduled callers must independently establish authorization and consent before invoking it.
const {createHash}=require('node:crypto');
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const ready=new WeakMap();
function ensure(pool){
 if(!ready.has(pool))ready.set(pool,pool.query(`CREATE TABLE IF NOT EXISTS vsp_cp16_immediate_publications(
 tenant_id text NOT NULL,brand_id text NOT NULL,business_key text NOT NULL,target text NOT NULL,
 fingerprint text NOT NULL,media_id text NOT NULL,title text NOT NULL,status text NOT NULL,
 external_id text,code text,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,brand_id,business_key,target,fingerprint))`).catch(e=>{ready.delete(pool);throw e}));
 return ready.get(pool);
}
// WhatsApp receipt metadata lives on the same tenant-scoped publication ledger.
const waReady=new WeakMap();
const waId=x=>typeof x==='string'&&/^wamid\.[A-Za-z0-9_+=/-]{1,240}$/.test(x);
const numeric=x=>typeof x==='string'&&/^[1-9]\d{0,31}$/.test(x);
async function ensureWhatsapp(pool){
 await ensure(pool);
 if(!waReady.has(pool))waReady.set(pool,pool.query("ALTER TABLE vsp_cp16_immediate_publications ADD COLUMN IF NOT EXISTS wa_phone_id text, ADD COLUMN IF NOT EXISTS wa_sent_at timestamptz, ADD COLUMN IF NOT EXISTS wa_delivered_at timestamptz, ADD COLUMN IF NOT EXISTS wa_read_at timestamptz, ADD COLUMN IF NOT EXISTS wa_failed_at timestamptz").catch(e=>{waReady.delete(pool);throw e}));
 return waReady.get(pool);
}
function whatsappEvents(body){
 const events=[];
 if(!Array.isArray(body?.entry))return events;
 for(const entry of body.entry){
  if(!numeric(entry?.id)||!Array.isArray(entry.changes))continue;
  for(const change of entry.changes){
   const value=change?.value,phoneId=value?.metadata?.phone_number_id;
   if(change?.field!=='messages'||value?.messaging_product!=='whatsapp'||!numeric(phoneId)||!Array.isArray(value.statuses))continue;
   for(const s of value.statuses){
    if(!waId(s?.id)||!['sent','delivered','read','failed'].includes(s.status)||typeof s.timestamp!=='string'||!/^\d{1,10}$/.test(s.timestamp)||Number(s.timestamp)<=0||Number(s.timestamp)>Date.now()/1000+300)continue;
    events.push({target:'whatsapp:'+entry.id,phoneId,externalId:s.id,status:s.status,at:new Date(Number(s.timestamp)*1000).toISOString()});
   }
  }
 }
 return events;
}
async function recordWhatsappEvents(pool,body){
 const events=whatsappEvents(body);
 if(!events.length)return;
 await ensureWhatsapp(pool);
 for(const e of events){
  const col='wa_'+e.status+'_at';
  // Only one previously accepted message from the exact sender can be updated.
  // Do not retain inbound messages, recipient IDs, or unmatched status payloads.
  const q=await pool.query("WITH matched AS (SELECT tenant_id,brand_id,business_key,target,fingerprint FROM vsp_cp16_immediate_publications WHERE target=$1 AND wa_phone_id=$2 AND external_id=$3 AND status='submitted') UPDATE vsp_cp16_immediate_publications p SET "+col+"=LEAST(p."+col+",$4::timestamptz) FROM matched m WHERE (SELECT count(*) FROM matched)=1 AND (p.tenant_id,p.brand_id,p.business_key,p.target,p.fingerprint)=(m.tenant_id,m.brand_id,m.business_key,m.target,m.fingerprint)",[e.target,e.phoneId,e.externalId,e.at]);
  if(!q.rowCount){
   const pending=await pool.query("SELECT 1 FROM vsp_cp16_immediate_publications WHERE target=$1 AND wa_phone_id=$2 AND status='sending' AND created_at>now()-interval '5 minutes' LIMIT 1",[e.target,e.phoneId]);
   if(pending.rows.length)throw Error('WHATSAPP_RECEIPT_PENDING');
  }
 }
}
function whatsappReceipt(row){
 if(row.status!=='submitted'||!waId(row.externalId)||!numeric(row.waPhoneId))return null;
 const events={sent:row.waSentAt,delivered:row.waDeliveredAt,read:row.waReadAt,failed:row.waFailedAt};
 const dates=Object.fromEntries(Object.entries(events).flatMap(([k,v])=>v&&Number.isFinite(new Date(v).getTime())?[[k,new Date(v).toISOString()]]:[]));
 return {status:'verified',metrics:Object.fromEntries(['sent','delivered','read'].map(k=>[k,dates[k]?1:null])),messageStatus:dates.read?'Leído':dates.delivered?'Entregado':dates.failed?'Error de envío':dates.sent?'Enviado':'Aceptado por Meta · entrega no confirmada',receiptOnly:true,checkedAt:new Date().toISOString()};
}
async function dispatch({pool,scope,b,item,target,grant,config,send}){
 await ensure(pool);
 const wa=target.startsWith('whatsapp:');
 if(wa){if(!numeric(grant?.phoneId)||grant.platform!=='whatsapp'||target!=='whatsapp:'+grant.accountId||!grant.confirmation)throw Error('WHATSAPP_AUTHORITY_UNCONFIRMED');await ensureWhatsapp(pool);}
 const fingerprint=digest([b.mediaId,digest(item.url),b.type,b.text,b.privacy,...(wa?[grant.confirmation]:[])]);
 const key=[...scope,target,fingerprint];
 const where='tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND target=$4 AND fingerprint=$5';
 const insert=wa?await pool.query("INSERT INTO vsp_cp16_immediate_publications(tenant_id,brand_id,business_key,target,fingerprint,media_id,title,status,wa_phone_id) VALUES($1,$2,$3,$4,$5,$6,$7,'sending',$8) ON CONFLICT DO NOTHING RETURNING status",[...key,b.mediaId,String(item.name||'Publicación').slice(0,140),grant.phoneId]):await pool.query("INSERT INTO vsp_cp16_immediate_publications(tenant_id,brand_id,business_key,target,fingerprint,media_id,title,status) VALUES($1,$2,$3,$4,$5,$6,$7,'sending') ON CONFLICT DO NOTHING RETURNING status",[...key,b.mediaId,String(item.name||'Publicación').slice(0,140)]);
 if(!insert.rows.length){
  const r=await pool.query('SELECT status,external_id AS "externalId",code FROM vsp_cp16_immediate_publications WHERE '+where,key);
  return {target,...r.rows[0],replayed:true};
 }
 let result;
 try{result=await send({config,grant,item,text:b.text});}catch{result={status:'uncertain',code:'PROVIDER_RESPONSE_UNCERTAIN'}}
 // Only an explicit terminal provider outcome is persisted. Acceptance is not publication.
 if(wa&&result?.status==='submitted'&&waId(result.submissionId))result={status:'submitted',externalId:result.submissionId};
 else if(!result||!['published','rejected','uncertain'].includes(result.status)||(wa&&result.status==='published'))result={status:'uncertain',code:'PROVIDER_RESPONSE_UNCERTAIN'};
 if(result.status==='published'&&(typeof result.externalId!=='string'||!result.externalId.trim()||result.externalId.length>256))result={status:'uncertain',code:'PROVIDER_ID_UNCONFIRMED'};
 if(!['published','submitted'].includes(result.status))result={status:result.status,code:typeof result.code==='string'&&/^[A-Z0-9_]{1,100}$/.test(result.code)?result.code:'PROVIDER_RESPONSE_UNCERTAIN'};
 const updated=await pool.query('UPDATE vsp_cp16_immediate_publications SET status=$6,external_id=$7,code=$8 WHERE '+where,[...key,result.status,result.externalId||null,result.code||null]);
 if(updated.rowCount===0)throw Error('RECORD_UNCONFIRMED');
 return {target,...result};
}
module.exports={ensure,dispatch,ensureWhatsapp,whatsappEvents,recordWhatsappEvents,whatsappReceipt};

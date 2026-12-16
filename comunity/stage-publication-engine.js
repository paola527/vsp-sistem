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
async function dispatch({pool,scope,b,item,target,grant,config,send}){
 await ensure(pool);
 const fingerprint=digest([b.mediaId,digest(item.url),b.type,b.text,b.privacy]);
 const key=[...scope,target,fingerprint];
 const where='tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND target=$4 AND fingerprint=$5';
 const insert=await pool.query("INSERT INTO vsp_cp16_immediate_publications(tenant_id,brand_id,business_key,target,fingerprint,media_id,title,status) VALUES($1,$2,$3,$4,$5,$6,$7,'sending') ON CONFLICT DO NOTHING RETURNING status",[...key,b.mediaId,String(item.name||'Publicación').slice(0,140)]);
 if(!insert.rows.length){
  const r=await pool.query('SELECT status,external_id AS "externalId",code FROM vsp_cp16_immediate_publications WHERE '+where,key);
  return {target,...r.rows[0],replayed:true};
 }
 let result;
 try{result=await send({config,grant,item,text:b.text});}catch{result={status:'uncertain',code:'PROVIDER_RESPONSE_UNCERTAIN'}}
 // Only an explicit terminal provider outcome is persisted. Acceptance is not publication.
 if(!result||!['published','rejected','uncertain'].includes(result.status))result={status:'uncertain',code:'PROVIDER_RESPONSE_UNCERTAIN'};
 if(result.status==='published'&&(typeof result.externalId!=='string'||!result.externalId.trim()||result.externalId.length>256))result={status:'uncertain',code:'PROVIDER_ID_UNCONFIRMED'};
 if(result.status!=='published')result={status:result.status,code:typeof result.code==='string'&&/^[A-Z0-9_]{1,100}$/.test(result.code)?result.code:'PROVIDER_RESPONSE_UNCERTAIN'};
 const updated=await pool.query('UPDATE vsp_cp16_immediate_publications SET status=$6,external_id=$7,code=$8 WHERE '+where,[...key,result.status,result.externalId||null,result.code||null]);
 if(updated.rowCount===0)throw Error('RECORD_UNCONFIRMED');
 return {target,...result};
}
module.exports={ensure,dispatch};

'use strict';
const crypto=require('node:crypto');
function createDispatcher({pool,generate,env=process.env,fetcher=globalThis.fetch}){
 return async function dispatch(events){
  const secret=env.VSP_SOCIAL_BRIDGE_SECRET||'';
  if(!pool||secret.length<32)throw Error('AGENT_AUTHORITY_UNAVAILABLE');
  const key=crypto.createHash('sha256').update('vsp-stage-meta-state-v1:'+secret).digest();
  const version=/^v\d+\.\d+$/.test(env.META_GRAPH_VERSION||'')?env.META_GRAPH_VERSION:'v22.0';
  await pool.query(`CREATE TABLE IF NOT EXISTS vsp_stage_agent_dispatch (tenant_id TEXT NOT NULL,page_id TEXT NOT NULL,channel TEXT NOT NULL,event_id TEXT NOT NULL,status TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(page_id,channel,event_id))`);
  for(const event of events){
   const platform=event.platform==='instagram'?'instagram':'facebook';
   if(!/^\d{1,32}$/.test(event.pageId)||!event.sender||!['comment','messenger'].includes(event.channel))continue;
   if(event.channel==='comment'&&!/^\d{1,32}(?:_\d{1,32})?$/.test(event.eventId))continue;
   if(event.channel==='messenger'&&!/^\d{1,32}$/.test(event.sender))continue;
   const response=await fetcher('https://7c2372a9-fa43-4713-bfa5-b514c19285ee.sandbox.floot.app/_api/comunity/stage-auth',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json','x-vsp-stage-secret':secret},body:JSON.stringify({operation:'webhook_agent_resolve',pageId:event.pageId,channel:event.channel,platform})});
   if(response.status===404)continue;
   if(!response.ok)throw Error('AGENT_LOOKUP_FAILED');
   const {agent}=await response.json();
   if(!agent||!/^\d{1,32}$/.test(agent.fb_page_id)|| (platform==='facebook'&&agent.fb_page_id!==event.pageId)||!/^\d{1,19}$/.test(agent.tenant_id)||!Number.isInteger(agent.daily_reply_limit)||agent.daily_reply_limit<1||agent.daily_reply_limit>1000)continue;
   const credentials=await pool.query('SELECT credential_encrypted FROM vsp_stage_meta_page_credentials WHERE tenant_id=$1 AND fb_page_id=$2',[agent.tenant_id,agent.fb_page_id]);
   if(credentials.rows.length!==1)continue;
   const [iv,tag,ciphertext]=credentials.rows[0].credential_encrypted.split('.');
   const decipher=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url'));
   decipher.setAuthTag(Buffer.from(tag,'base64url'));
   const credential=JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext,'base64url')),decipher.final()]).toString('utf8'));
   if(credential.tenantId!==agent.tenant_id||credential.pageId!==agent.fb_page_id||!credential.pageToken)continue;
   const client=await pool.connect();let reserved=false;
   try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[agent.tenant_id+':'+agent.fb_page_id]);
    const count=await client.query("SELECT count(*)::int AS n FROM vsp_stage_agent_dispatch WHERE tenant_id=$1 AND page_id=$2 AND created_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'",[agent.tenant_id,agent.fb_page_id]);
    if(count.rows[0].n<agent.daily_reply_limit){
     const insert=await client.query("INSERT INTO vsp_stage_agent_dispatch(tenant_id,page_id,channel,event_id,status) VALUES($1,$2,$3,$4,'reserved') ON CONFLICT DO NOTHING RETURNING event_id",[agent.tenant_id,agent.fb_page_id,(platform==='instagram'?'instagram:':'')+event.channel,event.eventId]);
     reserved=insert.rowCount===1;
    }
    await client.query('COMMIT');
   }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
   if(!reserved)continue;
   let status='failed';
   try{
    const result=await generate({config:agent,message:event.message,key:env.GEMINI_API_KEY||env.GOOGLE_API_KEY,model:env.VSP_GEMINI_AGENT_MODEL||'gemini-2.5-flash',performFetch:fetcher});
    if(result.status===200){
     const isComment=event.channel==='comment';
     const path=isComment?event.eventId+(platform==='instagram'?'/replies':'/comments'):event.pageId+'/messages';
     const body=isComment?{message:result.response.slice(0,1000)}:{recipient:{id:event.sender},...(platform==='facebook'?{messaging_type:'RESPONSE'}:{}),message:{text:result.response.slice(0,1000)}};
     const sent=await fetcher('https://graph.facebook.com/'+version+'/'+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+credential.pageToken,'Content-Type':'application/json'},body:JSON.stringify(body)});
     if(sent.ok){const receipt=await sent.json();if(isComment?receipt.id:receipt.message_id)status='sent';}
    }
   }catch{status='uncertain';}
   await pool.query('UPDATE vsp_stage_agent_dispatch SET status=$1 WHERE tenant_id=$2 AND page_id=$3 AND channel=$4 AND event_id=$5',[status,agent.tenant_id,agent.fb_page_id,(platform==='instagram'?'instagram:':'')+event.channel,event.eventId]);
  }
 };
}
module.exports={createDispatcher};

'use strict';
const {randomUUID}=require('node:crypto');
const {ensure:creativeSchema}=require('./render-subscriptions');

// One durable, strictly ordered queue per campaign. No session, token, prompt or media in the queue.
const schema=`CREATE TABLE IF NOT EXISTS vsp_cp16_pack_jobs(
 tenant_id text NOT NULL, brand_id text NOT NULL, business_key text NOT NULL, id uuid NOT NULL,
 flyer_id bigint NOT NULL REFERENCES vsp_cp16_media(id),
 state text NOT NULL CHECK(state IN ('queued','running','failed','uncertain','done')),
 rev integer NOT NULL DEFAULT 1, pending text[] NOT NULL, paid text[] NOT NULL,
 requests jsonb NOT NULL, completed jsonb NOT NULL DEFAULT '{}', context jsonb NOT NULL DEFAULT '{}',
 attempts integer NOT NULL DEFAULT 0, lease uuid, due timestamptz NOT NULL DEFAULT now(), error text,
 PRIMARY KEY (tenant_id,brand_id,business_key,id),
 FOREIGN KEY (tenant_id,brand_id,business_key,id) REFERENCES vsp_cp16_campaigns(tenant_id,brand_id,business_key,id),
 CHECK ((state='running')=(lease IS NOT NULL)), CHECK ((state='done')=(cardinality(pending)=0))
);
REVOKE ALL ON vsp_cp16_pack_jobs FROM PUBLIC;
CREATE INDEX IF NOT EXISTS vsp_cp16_pack_due ON vsp_cp16_pack_jobs(due) WHERE state IN ('queued','running');`;
const prepared=new WeakMap(),running=new WeakMap();
async function ensure(pool){
 await creativeSchema(pool);
 if(!prepared.has(pool)){
  const promise=(async()=>{
   const db=await pool.connect();
   try{
    await db.query('BEGIN');
    await db.query("SELECT pg_advisory_xact_lock(hashtext('vsp_cp16_pack_schema'))");
    await db.query(schema);
    await db.query('COMMIT');
   }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e}
   finally{db.release()}
  })().catch(e=>{prepared.delete(pool);throw e});
  prepared.set(pool,promise);
 }
 return prepared.get(pool);
}
const scope='tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND id=$4';
const validSlot=/^(?:card[1-6]|feed|square|display|landscape|story2?|end|vertical|wide|animated|reel|horizontal)$/;
const cols='state,rev,pending,error,flyer_id::text AS "flyerId",completed,context,requests,paid';
const dependencies={
 feed:['card1'],square:['card2'],landscape:['card3'],display:['card4'],story:['card5'],story2:['card6'],end:['card1'],
 vertical:['card1','card2','card3','card4','card5','card6'],wide:['card6','card3','card1'],animated:['story']
};
function schedule(row){
 const issues=row.context.issues||{},waiting={},ready=[];
 for(const slot of row.pending){
  const missing=(dependencies[slot]||[]).filter(k=>!row.completed[k]);
  if(missing.length)waiting[slot]=missing;
  else if(!issues[slot])ready.push(slot);
 }
 return {issues,waiting,ready};
}
function show(row){
 if(!row)return null;
 const {issues,waiting}=schedule(row);
 return {state:row.state,rev:row.rev,pending:row.pending,slot:row.pending[0]||null,error:row.error,
  flyerId:row.flyerId,completed:row.completed,issues,waiting};
}
// Only a new campaign has blanket consent. Never transfer legacy consent to queued paid work.
function upgrade(row){
 if(row.context.queueVersion===2)return;
 const issues={},head=row.pending[0];
 for(const slot of row.pending)if(row.paid.includes(slot))issues[slot]={code:'APPROVAL_REQUIRED'};
 if(['uncertain','failed'].includes(row.state))issues[head]={code:row.error||'PAYMENT_UNCONFIRMED'};
 Object.assign(row.context,{queueVersion:2,issues,variants:{}});
}
// Called under the campaign job row lock, including after a provider response. A late append
// must survive the transition. The active lease is checked before taking that lock.
async function advance(db,key,row){
 const {ready,issues}=schedule(row);
 // Move only the next runnable slot. Preserve the original order as dependencies resolve.
 const blocked=row.pending.filter(s=>issues[s]);
 const next=ready[0]||blocked[0];
 const pending=next?[next,...row.pending.filter(s=>s!==next)]:row.pending;
 const state=!pending.length?'done':ready.length?'queued':blocked.some(s=>issues[s]&&row.paid.includes(s))?'uncertain':'failed';
 const error=ready.length||!pending.length?null:issues[next]?.code||'SOURCE_REQUIRED';
 return show((await db.query(`UPDATE vsp_cp16_pack_jobs SET pending=$5,context=$6,requests=$7,completed=$8,
  state=$9,error=$10,paid=$11,attempts=0,lease=NULL,due=now(),rev=rev+1 WHERE `+scope+' RETURNING '+cols,
  [...key,pending,row.context,row.requests,row.completed,state,error,row.paid])).rows[0]);
}
async function resumeFree(db,args,id){
 const key=[...args,id];
 const row=(await db.query('SELECT '+cols+' FROM vsp_cp16_pack_jobs WHERE '+scope+' FOR UPDATE',key)).rows[0];
 if(!row||row.state!=='uncertain'||row.error!=='STYLE_DUPLICATE'||row.context.queueVersion===2)return show(row);
 upgrade(row);
 return advance(db,key,row);
}
async function status(db,args,id){
 return show((await db.query('SELECT '+cols+' FROM vsp_cp16_pack_jobs WHERE '+scope,[...args,id])).rows[0]);
}
// Caller has verified role and budget, derives slots and context itself, holds withTenant's transaction.
async function enqueue(db,args,id,{approved,flyerId,slots,paid=[],context={},replace,rev}={}){
 if(approved!==true||typeof flyerId!=='string'||!/^\d{1,18}$/.test(flyerId)||
  !Array.isArray(slots)||!slots.length||new Set(slots).size!==slots.length||
  !slots.every(s=>typeof s==='string'&&validSlot.test(s))||!Array.isArray(paid)||paid.some(s=>!slots.includes(s))||
  !slots.every(s=>!s.startsWith('card')||paid.includes(s))||
  !context||typeof context!=='object'||Array.isArray(context)||JSON.stringify(context).length>4096)return null;
 const key=[...args,id];
 const source=await db.query(`SELECT 1 FROM vsp_cp16_campaigns c JOIN vsp_cp16_media m
  USING(tenant_id,brand_id,business_key) WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3
  AND c.id=$4 AND m.id=$5 AND m.request_id=c.flyer_request AND m.kind='flyer' AND m.saved_at IS NOT NULL AND NOT m.replaced`,[...key,flyerId]);
 if(!source.rows.length)return null;
 const old=(await db.query('SELECT '+cols+' FROM vsp_cp16_pack_jobs WHERE '+scope+' FOR UPDATE',key)).rows[0];
 if(old&&old.flyerId!==flyerId)return null;
 const requests=old?.requests||{},completed=old?.completed||{},pending=old?.pending||[];
 if(replace&&old?.state==='uncertain'){
  upgrade(old);
  const code=old.context.issues[replace]?.code;
  if(!['STYLE_DUPLICATE','APPROVAL_REQUIRED','IMAGE_PROVIDER_HTTP_402'].includes(code)||old.rev!==rev||!pending.includes(replace)||
     slots.length!==1||slots[0]!==replace||!old.paid.includes(replace)||paid.length!==1||paid[0]!==replace)return null;
  const prior=await db.query(`SELECT 1 FROM vsp_cp16_media WHERE tenant_id=$1 AND brand_id=$2
   AND business_key=$3 AND request_id=$4 AND saved_at IS NOT NULL`,[...args,requests[replace]]);
  if(prior.rows.length)return null;
  if(code==='STYLE_DUPLICATE'){
   requests[replace]=randomUUID();
   old.context.variants[replace]=(old.context.variants[replace]||0)+1;
  }
  delete old.context.issues[replace];
  return advance(db,key,old);
 }
 if(replace){
  if(!old||old.rev!==rev||old.state!=='done'||!slots.includes(replace)||!completed[replace]||
     paid.some(s=>s!==replace))return null;
  upgrade(old);
  old.context.variants[replace]=(old.context.variants[replace]||0)+1;
  for(const s of slots){delete completed[s];delete requests[s]}
 }
 const extra=slots.filter(s=>!requests[s]);
 if(!extra.length)return show(old);
 const bills=new Set(old?.paid||[]);
 for(const slot of extra){
  requests[slot]=randomUUID();
  if(paid.includes(slot))bills.add(slot);
  pending.push(slot);
 }
 if(!old){
  const result=await db.query(`INSERT INTO vsp_cp16_pack_jobs
   (tenant_id,brand_id,business_key,id,flyer_id,state,pending,paid,requests,context)
   VALUES($1,$2,$3,$4,$5,'queued',$6,$7,$8,$9) RETURNING `+cols,
   [...key,flyerId,pending,[...bills],requests,{...context,queueVersion:2,issues:{},variants:{}}]);
  return show(result.rows[0]);
 }
 if(old.state==='done'||(old.state==='uncertain'&&old.context.queueVersion===2)){
  old.paid=[...bills];
  return advance(db,key,old);
 }
 // A late Omni result can append two exports without revoking a running lease.
 return show((await db.query(`UPDATE vsp_cp16_pack_jobs SET pending=$5,paid=$6,requests=$7,completed=$8,
  rev=rev+1
  WHERE `+scope+' RETURNING '+cols,[...key,pending,[...bills],requests,completed])).rows[0]);
}
async function retry(db,args,id){
 const key=[...args,id];
 const row=(await db.query('SELECT '+cols+' FROM vsp_cp16_pack_jobs WHERE '+scope+' FOR UPDATE',key)).rows[0];
 if(!row||!['failed','uncertain'].includes(row.state))return show(row);
 if(row.context.queueVersion!==2&&row.error==='STYLE_DUPLICATE')return show(row);
 upgrade(row);
 let changed=false;
 for(const [slot,issue] of Object.entries(row.context.issues)){
  if(['STYLE_DUPLICATE','APPROVAL_REQUIRED','IMAGE_PROVIDER_HTTP_402'].includes(issue.code))continue;
  // Unconfirmed paid calls only look for previously saved media, even after a restart.
  if(row.paid.includes(slot))(row.context.reconcile??={})[slot]=true;
  delete row.context.issues[slot];
  changed=true;
 }
 return changed?advance(db,key,row):show(row);
}
const lease="now()+interval '180 seconds'";
const claim=`WITH next AS (
 SELECT tenant_id,brand_id,business_key,id,state='running' AS expired FROM vsp_cp16_pack_jobs
 WHERE state IN ('queued','running') AND due<=now() ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED)
 UPDATE vsp_cp16_pack_jobs j SET state='running',lease=$1,due=${lease},attempts=attempts+1
 FROM next n WHERE (j.tenant_id,j.brand_id,j.business_key,j.id)=(n.tenant_id,n.brand_id,n.business_key,n.id)
 RETURNING j.*,n.expired`;
async function runOne(pool,execute){
 const token=randomUUID();
 const job=(await pool.query(claim,[token])).rows[0];
 if(!job)return false;
 const {tenant_id,brand_id,business_key,id,completed,context}=job;
 const args=[tenant_id,brand_id,business_key],key=[...args,id,token];
 const slot=job.pending[0],paid=job.paid.includes(slot),requestId=job.requests[slot];
 const locked=scope+" AND lease=$5 AND state='running'";
 const pulse=setInterval(()=>pool.query('UPDATE vsp_cp16_pack_jobs SET due='+lease+' WHERE '+locked,key).catch(()=>{}),30000);
 pulse.unref();
 const saved=async()=> (await pool.query(`SELECT id::text FROM vsp_cp16_media WHERE tenant_id=$1 AND brand_id=$2
  AND business_key=$3 AND request_id=$4 AND saved_at IS NOT NULL AND NOT replaced`,[...args,requestId])).rows[0]?.id;
 try{
  let mediaId=await saved(),err;
  if(!mediaId){
   if(paid&&(job.expired||job.error==='RECONCILE'||context.reconcile?.[slot]||context.queueVersion!==2))err=Error('PAYMENT_UNCONFIRMED');
   else try{
    const result=await execute({args,id,completed,slot,paid,context,requestId,attemptVariant:context.variants?.[slot]||0,flyerId:String(job.flyer_id)});
    mediaId=await saved();
    if(!mediaId||mediaId!==result?.mediaId){mediaId=null;err=Error('MEDIA_UNCONFIRMED')}
   }catch(e){err=e;mediaId=await saved()}
  }
  const code=/^[A-Z][A-Z0-9_]{1,48}$/.test(err?.message)?err.message:'PACK_TASK_FAILED';
  if(!mediaId&&(!paid||(code!=='STYLE_DUPLICATE'&&err?.retryable===true))&&job.attempts<3){
   await pool.query(`UPDATE vsp_cp16_pack_jobs SET state='queued',lease=NULL,error=$6,
    due=now()+interval '3 seconds'*least(20,attempts*attempts) WHERE `+locked,[...key,code]);
   return true;
  }
  const db=await pool.connect();
  try{
   await db.query('BEGIN');
   const row=(await db.query('SELECT '+cols+' FROM vsp_cp16_pack_jobs WHERE '+locked+' FOR UPDATE',key)).rows[0];
   if(row){
    upgrade(row);
    if(mediaId){
     row.completed[slot]=mediaId;
     row.pending.shift();
     delete row.context.issues[slot];
     if(row.context.reconcile)delete row.context.reconcile[slot];
    }else{
     const issue={code};
     if(code==='STYLE_DUPLICATE'){
      if(typeof err.match==='string'&&/^(original|card[1-6])$/.test(err.match))issue.match=err.match;
      if(Number.isFinite(err.score))issue.score=err.score;
     }
     row.context.issues[slot]=issue;
     console.warn('[campaign-worker]',slot,'blocked',code);
    }
    await advance(db,[...args,id],row);
   }
   await db.query('COMMIT');
  }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e}
  finally{db.release()}
  return true;
 }finally{clearInterval(pulse)}
}
function start(pool,execute){
 if(running.has(pool))return running.get(pool);
 let timer,stopped=false;
 const stop=()=>{stopped=true;clearTimeout(timer);running.delete(pool)};
 running.set(pool,stop);
 async function tick(){
  let next=5000;
  try{await ensure(pool);if(!stopped&&await runOne(pool,execute))next=100}
  catch{console.warn('[campaign-worker] storage unavailable');next=15000}
  if(!stopped){timer=setTimeout(tick,next);timer.unref()}
 }
 void tick();
 return stop;
}
module.exports={ensure,enqueue,status,retry,resumeFree,runOne,start};

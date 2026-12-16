'use strict';
const crypto=require('node:crypto');
const {sessionKey}=require('./stage-meta-presence');
const {Problem,check,ID,unavailable,inspectCreator,categories,accounts,specialAccess,pageAccess}=require('./stage-meta-checks');
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
const nameKey=s=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
const random=()=>crypto.randomBytes(32).toString('hex');
const hashPattern=/^[a-f0-9]{64}$/;
const maxMedia=1572864;
function image(value){
  if(value===''||value==null)return '';
  check(typeof value==='string'&&value.length<=2097200,400,'INVALID_IMAGE');
  const parts=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  check(parts,400,'INVALID_IMAGE');
  const buf=Buffer.from(parts[2],'base64');
  const valid={png:buf.subarray(0,8).toString('hex')==='89504e470d0a1a0a',
    jpeg:buf.subarray(0,3).toString('hex')==='ffd8ff',
    webp:buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP'};
  check(valid[parts[1]]&&buf.length<=maxMedia&&buf.toString('base64')===parts[2],400,'INVALID_IMAGE');
  return value;
}
function draftOf(body){
  const {brandId,name,category,about,logo,cover}=body||{};
  check(typeof brandId==='string'&&/^[1-9]\d{0,18}$/.test(brandId)&&
    typeof name==='string'&&name.trim()&&name.length<=75&&!/[\x00-\x1f\x7f]/.test(name)&&
    typeof category==='string'&&/^[A-Za-z0-9_]{1,128}$/.test(category)&&
    typeof about==='string'&&about.trim()&&about.length<=255&&!about.includes('\x00'),400,'INVALID_PAGE_DRAFT');
  return {brandId,name:name.trim(),category,about:about.trim(),logo:image(logo),cover:image(cover)};
}
// pg sends this batch without parameters in one implicit transaction. Serialize
// cold starts across workers as IF NOT EXISTS alone can race in pg_type.
const initialized=new WeakMap();
function ensureStore(pool){
  if(initialized.has(pool))return initialized.get(pool);
  const setup=pool.query(`SELECT pg_advisory_xact_lock(hashtext('vsp_stage_meta_presence_schema'));
  CREATE TABLE IF NOT EXISTS vsp_stage_meta_presence_grants (
    tenant_id TEXT NOT NULL, session_hash TEXT NOT NULL, credential_encrypted TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL, PRIMARY KEY(tenant_id,session_hash));
  CREATE TABLE IF NOT EXISTS vsp_stage_meta_page_credentials (
    tenant_id TEXT NOT NULL, fb_page_id TEXT NOT NULL, credential_encrypted TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,fb_page_id));
  CREATE TABLE IF NOT EXISTS vsp_stage_page_requests (
    request_hash text PRIMARY KEY, tenant_id text NOT NULL, session_hash text NOT NULL,
    owner_hash text NOT NULL, name_hash text NOT NULL, payload_hash text NOT NULL,
    status text NOT NULL, page_id text, consent_at timestamptz NOT NULL DEFAULT NOW(),
    updated_at timestamptz NOT NULL DEFAULT NOW());
  CREATE UNIQUE INDEX IF NOT EXISTS vsp_stage_active_page_name
    ON vsp_stage_page_requests(tenant_id,name_hash) WHERE status NOT IN ('REJECTED','NOT_SENT');
  CREATE UNIQUE INDEX IF NOT EXISTS vsp_stage_owner_page_name
    ON vsp_stage_page_requests(owner_hash,name_hash) WHERE status NOT IN ('REJECTED','NOT_SENT');
  CREATE TABLE IF NOT EXISTS vsp_stage_page_media (
    key_hash text PRIMARY KEY, media_encrypted text NOT NULL, expires_at timestamptz NOT NULL)`).catch(error=>{initialized.delete(pool);throw error;});
  initialized.set(pool,setup);
  return setup;
}
async function addMedia(pool,seal,origin,media){
  if(!media)return undefined;
  const key=random(),hash=digest(key);
  await pool.query("INSERT INTO vsp_stage_page_media(key_hash,media_encrypted,expires_at) VALUES($1,$2,NOW()+INTERVAL '10 minutes')",
    [hash,seal({hash,media})]);
  return origin+'/api/meta/presence-media/'+key;
}
function mountMedia(app,pool,unseal){
  app.get('/api/meta/presence-media/:key',async(req,res)=>{
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; sandbox"});
    const key=req.params.key.replace(/\.jpg$/,'');
    if(!hashPattern.test(key))return res.sendStatus(404);
    try{
      const hash=digest(key);
      const result=await pool().query('SELECT media_encrypted FROM vsp_stage_page_media WHERE key_hash=$1 AND expires_at>NOW()',[hash]);
      if(!result.rows.length)return res.sendStatus(404);
      const data=unseal(result.rows[0].media_encrypted);
      if(data.hash!==hash||!image(data.media))return res.sendStatus(404);
      const [type,content]=data.media.split(';base64,');
      return res.type(type.slice(5)).send(Buffer.from(content,'base64'));
    }catch{return res.sendStatus(404);}
  });
}
async function postPage(config,g,draft,picture,cover){
  check(specialAccess(config)&&ID.test(g.ownerId),403,'META_CREATION_AUTHORITY_UNVERIFIED');
  const body=new URLSearchParams({category_enum:draft.category,name:draft.name,about:draft.about});
  if(picture)body.set('picture',picture);
  if(cover)body.set('cover_photo',JSON.stringify({url:cover}));
  const url='https://graph.facebook.com/'+config.version+'/'+g.ownerId+'/accounts';
  const response=await (config.request||fetch)(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{Authorization:'Bearer '+g.token,'Content-Type':'application/x-www-form-urlencoded'},body:body.toString()});
  const data=await response.json();
  if(response.status>=400&&response.status<500&&[10,100,152,190,194,200,283].includes(data?.error?.code))
    throw new Problem(409,'META_CREATION_REJECTED');
  check(response.ok&&!data.error&&typeof data.id==='string'&&ID.test(data.id),502,'META_CREATION_UNCERTAIN');
  return data.id;
}
function capacity(inventory,increment=1){
  check(inventory.canManagePages===true,403,'MANAGE_ROLE_REQUIRED');
  check(Array.isArray(inventory.pages)&&Number.isInteger(inventory.selectedCount)&&inventory.selectedCount>=0,502,'INVENTORY_UNAVAILABLE');
  if(inventory.unlimitedPages===true&&inventory.planPageLimit===null)return;
  check(Number.isInteger(inventory.planPageLimit),409,'PAGE_LIMIT_NOT_CONFIGURED');
  check(inventory.selectedCount+increment<=inventory.planPageLimit,409,'PLAN_PAGE_LIMIT');
}
async function verifyPageSelection({ids,inventory,pool,tenantId,unseal,config}){
  const additions=ids.filter(id=>!inventory.pages?.some(p=>p.fb_page_id===id&&p.selected));
  if(!additions.length)return;
  check(additions.every(id=>inventory.pages?.some(p=>p.fb_page_id===id)),403,'PAGE_NOT_IN_META_INVENTORY');
  check(inventory.planPageLimit!=null||inventory.unlimitedPages===true,409,'PAGE_LIMIT_NOT_CONFIGURED');
  capacity(inventory,additions.length);
  const rows=await pool.query('SELECT fb_page_id,credential_encrypted FROM vsp_stage_meta_page_credentials WHERE tenant_id=$1 AND fb_page_id=ANY($2::text[])',[tenantId,additions]);
  const records=new Map(rows.rows.map(r=>[r.fb_page_id,r.credential_encrypted]));
  let cursor=0;
  await Promise.all(Array.from({length:Math.min(4,additions.length)},async()=>{
    while(cursor<additions.length){
      const id=additions[cursor++];
      check(records.has(id),403,'PAGE_RECONNECT_REQUIRED');
      const g=unseal(records.get(id));
      check(g.pageId===id&&g.tenantId===tenantId,403,'PAGE_CREDENTIAL_MISMATCH');
      await pageAccess(config,g);
    }
  }));
}
function mountCreator({app,base,authenticate,access,parse,stageFail,call,seal,unseal,origin,config,ready,store,savePages,hasBrand}){
  const root=base+'/meta-presence/';
  mountMedia(app,()=>app.locals.vspQaPool,unseal);
  function route(name,handler){
    app[name==='readiness'?'get':'post'](root+name,authenticate,access,async(req,res)=>{
      res.set('Cache-Control','no-store');
      try{
        const p=parse(req);
        check(p?.source==='comunity',403,'QA_META_DISABLED');
        check(!req.headers.origin||req.headers.origin===origin,403,'ORIGIN_DENIED');
        if(req.method==='POST')check(req.is('application/json'),400,'JSON_REQUIRED');
        const tenantId=String(req.params.tenantId),sessionHash=sessionKey(p.session);
        const bridge=async(operation,extra={})=>{
          const r=await call('comunity',{operation,tenantId,session:p.session,...extra});
          check(r.status===200&&r.data?.ok===true,[400,401,403,409].includes(r.status)?r.status:502,
            ['PLAN_PAGE_LIMIT','PAGE_LIMIT_NOT_CONFIGURED','MANAGE_ROLE_REQUIRED','META_OWNER_NOT_VERIFIED','PAGE_LINKED_TO_OTHER_TENANT','BRAND_CONFLICT'].includes(r.data?.code)?r.data.code:'FLOOT_OPERATION_UNCONFIRMED');
          return r.data;
        };
        const payload=await handler({req,tenantId,sessionHash,bridge,cfg:config()});
        return res.json({ok:true,...payload});
      }catch(e){
        return e instanceof Problem?stageFail(res,e.status,'meta_presence',e.code):stageFail(res,503,'meta_presence','PRESENCE_UNAVAILABLE');
      }
    });
  }
  async function load({tenantId,sessionHash,cfg}){
    const empty=code=>({status:{code,canCreate:false,permissions:unavailable()}});
    if(!ready())return empty('META_OAUTH_NOT_CONFIGURED');
    const pool=await store();
    const q=await pool.query('SELECT credential_encrypted,expires_at FROM vsp_stage_meta_presence_grants WHERE tenant_id=$1 AND session_hash=$2 AND expires_at>NOW()',[tenantId,sessionHash]);
    if(q.rows.length!==1)return empty('CREATOR_CONSENT_REQUIRED');
    const g=unseal(q.rows[0].credential_encrypted);
    check(g.tenantId===tenantId&&g.sessionHash===sessionHash,403,'GRANT_BINDING_INVALID');
    const info=await inspectCreator(cfg,g);
    if(['GRANT_INVALID','GRANT_EXPIRED_OR_UNKNOWN','TOKEN_EXPIRED_OR_REVOKED'].includes(info.status.code))
      await pool.query('DELETE FROM vsp_stage_meta_presence_grants WHERE tenant_id=$1 AND session_hash=$2 AND credential_encrypted=$3',[tenantId,sessionHash,q.rows[0].credential_encrypted]);
    if(info.status.expiresAt)info.status.expiresAt=Math.min(info.status.expiresAt,Math.floor(q.rows[0].expires_at.getTime()/1000));
    if(!g.ownerName||!g.brandId||!g.grantId){
      info.status.canCreate=false;info.status.code='CREATOR_CONSENT_REQUIRED';
    }
    return {...info,pool,g,encrypted:q.rows[0].credential_encrypted};
  }
  route('readiness',async ctx=>{
    const {status}=await load(ctx);
    if(status.canCreate){
      try{capacity(await ctx.bridge('meta_inventory'));}
      catch(e){status.canCreate=false;status.code=e.code||'INVENTORY_UNAVAILABLE';}
    }
    return status;
  });
  route('revoke',async({tenantId,sessionHash})=>{
    const pool=await store();
    await pool.query('DELETE FROM vsp_stage_meta_presence_grants WHERE tenant_id=$1 AND session_hash=$2',[tenantId,sessionHash]);
    return {localGrantRemoved:true};
  });
  async function permitted(ctx){
    const result=await load(ctx);
    check(result.status.canCreate,403,result.status.code);
    check(hasBrand(ctx.req,result.g.brandId),403,'BRAND_NOT_AUTHORIZED');
    return result;
  }
  route('categories',async ctx=>{
    const {g}=await permitted(ctx);
    return {categories:await categories(ctx.cfg,g.token)};
  });
  function binding(ctx,g,draft){
    return {kind:'create-facebook-page-v1',tenantId:ctx.tenantId,sessionHash:ctx.sessionHash,grantId:g.grantId,
      ownerId:g.ownerId,appId:ctx.cfg.appId,payload:digest(JSON.stringify(draft))};
  }
  function checkName(draft,pages,inventory){
    const name=nameKey(draft.name);
    check(!pages.some(p=>nameKey(p.name)===name)&&!inventory.pages.some(p=>nameKey(p.page_name)===name),409,'PAGE_ALREADY_EXISTS');
  }
  route('prepare',async ctx=>{
    const draft=draftOf(ctx.req.body);
    const {g,pages}=await permitted(ctx);
    check(g.brandId===draft.brandId,403,'BRAND_NOT_AUTHORIZED');
    const inventory=await ctx.bridge('meta_inventory');
    capacity(inventory);checkName(draft,pages,inventory);
    check((await categories(ctx.cfg,g.token)).some(x=>x.apiName===draft.category),400,'INVALID_CATEGORY');
    return {confirmation:seal({...binding(ctx,g,draft),id:random(),expires:Date.now()+300000}),ownerName:g.ownerName};
  });
  route('create',async ctx=>{
    const {req,tenantId,sessionHash,bridge,cfg}=ctx;
    const body=req.body;
    check(body?.consent===true&&typeof body.confirmation==='string'&&body.confirmation.length<=4096,400,'SPECIFIC_CONSENT_REQUIRED');
    const draft=draftOf(body);
    let ticket;
    try{ticket=unseal(body.confirmation);}catch{throw new Problem(403,'CONFIRMATION_INVALID');}
    const {pool,g,pages,encrypted}=await permitted(ctx);
    const expected=binding(ctx,g,draft);
    check(ticket&&Object.keys(expected).every(k=>expected[k]===ticket[k])&&hashPattern.test(ticket.id)&&g.brandId===draft.brandId,403,'CONFIRMATION_MISMATCH');
    const key=digest(ticket.id);
    await ensureStore(pool);
    async function replay(){
      const old=await pool.query('SELECT status,page_id FROM vsp_stage_page_requests WHERE request_hash=$1 AND tenant_id=$2 AND session_hash=$3 AND payload_hash=$4',[key,tenantId,sessionHash,expected.payload]);
      if(!old.rows.length)return null;
      const row=old.rows[0];
      if(row.page_id)return {pageId:row.page_id,linked:row.status==='LINKED',code:row.status,replayed:true};
      throw new Problem(409,row.status==='REJECTED'?'META_CREATION_REJECTED':row.status==='NOT_SENT'?'NOT_SENT':'RECONCILIATION_REQUIRED');
    }
    const previous=await replay();
    if(previous)return previous;
    check(Number.isSafeInteger(ticket.expires)&&ticket.expires>Date.now(),409,'CONFIRMATION_EXPIRED');
    const inventory=await bridge('meta_inventory');
    capacity(inventory);checkName(draft,pages,inventory);
    const insert=await pool.query(`INSERT INTO vsp_stage_page_requests
      (request_hash,tenant_id,session_hash,owner_hash,name_hash,payload_hash,status)
      VALUES($1,$2,$3,$4,$5,$6,'RESERVING') ON CONFLICT DO NOTHING RETURNING request_hash`,
      [key,tenantId,sessionHash,digest(g.ownerId),digest(nameKey(draft.name)),expected.payload]);
    if(!insert.rows.length){
      const prior=await replay();if(prior)return prior;
      throw new Problem(409,'DUPLICATE_PAGE_REQUEST');
    }
    const set=(state,id=null)=>pool.query('UPDATE vsp_stage_page_requests SET status=$2,page_id=$3,updated_at=NOW() WHERE request_hash=$1',[key,state,id]);
    const hold={reservation:key,brandId:g.brandId,ownerId:g.ownerId};
    let pageId,sent=false;
    try{
      const reservation=await bridge('meta_reserve',hold);
      check(reservation.reserved===true,409,'RESERVATION_UNCONFIRMED');
      const logo=await addMedia(pool,seal,origin,draft.logo);
      const cover=await addMedia(pool,seal,origin,draft.cover);
      const live=await pool.query('SELECT 1 FROM vsp_stage_meta_presence_grants WHERE tenant_id=$1 AND session_hash=$2 AND credential_encrypted=$3 AND expires_at>NOW()',
        [tenantId,sessionHash,encrypted]);
      check(live.rows.length===1&&ticket.expires>Date.now(),403,'CONFIRMATION_EXPIRED');
      await set('SENDING');
      sent=true;
      pageId=await postPage(cfg,g,draft,logo,cover);
      await set('CREATED_PENDING_LINK',pageId);
      const page=(await accounts(cfg,g.token)).find(p=>p.id===pageId);
      check(page?.access_token&&nameKey(page.name)===nameKey(draft.name),409,'DISCOVERY_PENDING');
      await pageAccess(cfg,{pageId,pageToken:page.access_token});
      await bridge('meta_import',{brandId:g.brandId,metaOwner:{id:g.ownerId,name:g.ownerName},pages:[{id:pageId,name:page.name}],instagram:[]});
      await savePages(tenantId,new Map([[pageId,page.access_token]]));
      const linked=await bridge('meta_select',{...hold,selectedPageIds:[pageId]});
      check(linked.pages?.some(p=>p.fb_page_id===pageId&&p.selected===true),409,'LINK_UNCONFIRMED');
      await set('LINKED',pageId);
      return {pageId,linked:true,code:'LINKED'};
    }catch(e){
      if(pageId)return {pageId,linked:false,code:'CREATED_PENDING_LINK'};
      const rejected=e instanceof Problem&&e.code==='META_CREATION_REJECTED';
      await set(!sent?'NOT_SENT':rejected?'REJECTED':'UNCERTAIN');
      if(!sent||rejected)throw e;
      throw new Problem(502,'META_CREATION_UNCERTAIN');
    }finally{
      await bridge('meta_release',hold).catch(()=>{}); // Expiry also frees abandoned holds.
    }
  });
}
module.exports={mountCreator,verifyPageSelection,draftOf,ensureStore,addMedia};

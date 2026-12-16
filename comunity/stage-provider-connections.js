'use strict';
const crypto=require('node:crypto');
const {parseTarget,matchTarget}=require('./stage-account-target');
const providers=Object.freeze({youtube:require('./stage-youtube-adapter'),google:require('./stage-google-business-adapter'),...require('./stage-profile-adapters'),threads:require('./stage-threads-adapter'),telegram:require('./stage-telegram-adapter'),whatsapp:require('./stage-whatsapp-adapter')});
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
// Bind TikTok authorization to the same configuration without storing raw credentials.
const tiktokConfigBinding=c=>crypto.createHmac('sha256',c.clientSecret).update(JSON.stringify(['tiktok-oauth-v1',c.clientId,providers.tiktok.callback])).digest('hex');
const origin='https://vsp-sistem-bridge-stage.onrender.com';
const validProvider=p=>Object.hasOwn(providers,p);
function normalize(accounts){
 if(!Array.isArray(accounts)||!accounts.length)throw Error('NO_AUTHORIZED_ACCOUNTS');
 const unique=new Map();
 for(const a of accounts){if(typeof a.accountId!=='string'||!a.accountId||a.accountId.length>256||typeof a.name!=='string'||!a.name.trim())throw Error('INVALID_ACCOUNT');unique.set(a.accountId,{accountId:a.accountId,name:a.name.slice(0,512)});}
 return [...unique.values()];
}
async function ensure(pool){
 if(!pool)throw Error('DB_UNAVAILABLE');
 await pool.query("CREATE TABLE IF NOT EXISTS vsp_stage_network_grants (tenant_id TEXT NOT NULL, platform TEXT NOT NULL, grant_id UUID NOT NULL, credential_encrypted TEXT NOT NULL, PRIMARY KEY(tenant_id,platform,grant_id))");
 await pool.query("CREATE TABLE IF NOT EXISTS vsp_stage_network_accounts (tenant_id TEXT NOT NULL, platform TEXT NOT NULL, account_id TEXT NOT NULL, account_name TEXT NOT NULL, grant_id UUID NOT NULL, PRIMARY KEY(tenant_id,platform,account_id), FOREIGN KEY(tenant_id,platform,grant_id) REFERENCES vsp_stage_network_grants(tenant_id,platform,grant_id))");
}
function credential(tenantId,platform,grantId,t,previous){
 return {kind:'network-grant-v1',tenantId,platform,grantId,accessToken:t.accessToken,refreshToken:t.refreshToken||previous?.refreshToken||null,expiresAt:['telegram','whatsapp'].includes(platform)&&t.expiresIn===null?null:Date.now()+t.expiresIn*1000,permissions:t.permissions||previous?.permissions||null};
}
async function save(pool,seal,tenantId,platform,t,accounts){
 const rows=normalize(accounts),grantId=crypto.randomUUID();
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[JSON.stringify([tenantId,platform])]);
  await c.query('INSERT INTO vsp_stage_network_grants(tenant_id,platform,grant_id,credential_encrypted) VALUES($1,$2,$3,$4)',[tenantId,platform,grantId,seal(credential(tenantId,platform,grantId,t))]);
  for(const a of rows)await c.query('INSERT INTO vsp_stage_network_accounts(tenant_id,platform,account_id,account_name,grant_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(tenant_id,platform,account_id) DO UPDATE SET account_name=EXCLUDED.account_name,grant_id=EXCLUDED.grant_id',[tenantId,platform,a.accountId,a.name,grantId]);
  await c.query('DELETE FROM vsp_stage_network_grants g WHERE g.tenant_id=$1 AND g.platform=$2 AND NOT EXISTS(SELECT 1 FROM vsp_stage_network_accounts a WHERE a.tenant_id=g.tenant_id AND a.platform=g.platform AND a.grant_id=g.grant_id)',[tenantId,platform]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
}
// Local unlink: does not revoke a provider-wide token shared by other accounts.
async function unlinkAccount(pool,tenantId,platform,accountId){
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[JSON.stringify([tenantId,platform])]);
  const removed=await c.query('DELETE FROM vsp_stage_network_accounts WHERE tenant_id=$1 AND platform=$2 AND account_id=$3 RETURNING grant_id',[tenantId,platform,accountId]);
  if(removed.rowCount===1)await c.query('DELETE FROM vsp_stage_network_grants g WHERE g.tenant_id=$1 AND g.platform=$2 AND g.grant_id=$3 AND NOT EXISTS(SELECT 1 FROM vsp_stage_network_accounts a WHERE a.tenant_id=g.tenant_id AND a.platform=g.platform AND a.grant_id=g.grant_id)',[tenantId,platform,removed.rows[0].grant_id]);
  await c.query('COMMIT');
  return removed.rowCount===1;
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
function bound(ctx,tenantId,platform,grantId){
 return ctx?.kind==='network-grant-v1'&&ctx.tenantId===tenantId&&ctx.platform===platform&&ctx.grantId===grantId&&typeof ctx.accessToken==='string'&&ctx.accessToken&&(platform==='telegram'?ctx.expiresAt===null:platform==='whatsapp'?(ctx.expiresAt===null||Number.isFinite(ctx.expiresAt)):Number.isFinite(ctx.expiresAt));
}
function classify(e){
 const m=String(e?.message||'');
 if(/_(GRANT_INVALID|TOKEN_INVALID)$/.test(m))return 'expired_or_revoked';
 if(/_(SCOPE_MISSING|PERMISSION_OR_QUOTA)$/.test(m))return 'unconfirmed';
 return 'unconfirmed';
}
async function verifyGrant({pool,seal,unseal,tenantId,platform,grantId,raw,adapter,config}){
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  // Serialize refresh and reconnect for this tenant/provider; rotating tokens never race.
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[JSON.stringify([tenantId,platform])]);
  const q=await c.query('SELECT credential_encrypted FROM vsp_stage_network_grants WHERE tenant_id=$1 AND platform=$2 AND grant_id=$3 FOR UPDATE',[tenantId,platform,grantId]);
  if(q.rows.length!==1){await c.query('COMMIT');return {validity:'unconfirmed'};}
  let ctx=unseal(q.rows[0].credential_encrypted);
  if(!bound(ctx,tenantId,platform,grantId)){await c.query('COMMIT');return {validity:'credential_mismatch'};}
  if((adapter.requiresUnexpiredToken||adapter.nonExpiring)&&ctx.expiresAt!==null&&ctx.expiresAt<=Date.now()){await c.query('COMMIT');return {validity:'expired_or_revoked'};}
  if(!ctx.refreshToken&&ctx.expiresAt!==null&&ctx.expiresAt<=Date.now()){await c.query('COMMIT');return {validity:'expired_or_revoked'};}
  if(!adapter.nonExpiring&&ctx.refreshToken&&ctx.expiresAt<=Date.now()+(adapter.refreshBeforeMs||60000)){
   const t=await adapter.refresh(config,ctx.refreshToken);
   ctx=credential(tenantId,platform,grantId,t,ctx);
   await c.query('UPDATE vsp_stage_network_grants SET credential_encrypted=$4 WHERE tenant_id=$1 AND platform=$2 AND grant_id=$3',[tenantId,platform,grantId,seal(ctx)]);
  }
  // Commit a rotated refresh token before discovery, even if the provider is temporarily unavailable.
  await c.query('COMMIT');
  const accounts=await adapter.discover(ctx.accessToken);
  return {validity:'identity_verified',ids:new Set(accounts.map(a=>a.accountId)),permissions:ctx.permissions};
 }catch(e){await c.query('ROLLBACK').catch(()=>{});return {validity:classify(e)}}finally{c.release()}
}
async function extendRegistry({registry,pool,seal,unseal,enabled,verify,verifyStoredGrant=verifyGrant}){
 const tenantId=registry.tenantId;
 for(const [p,a] of Object.entries(providers)){const n=registry.networks.find(x=>x.platform===p);n.linkAvailable=Boolean(enabled&&a.configuration());n.status=n.linkAvailable?'not_registered':'unsupported';}
 if(!enabled)return registry;
 try{
  await ensure(pool);
  const q=await pool.query('SELECT a.platform,a.account_id,a.account_name,a.grant_id,g.credential_encrypted FROM vsp_stage_network_accounts a JOIN vsp_stage_network_grants g USING(tenant_id,platform,grant_id) WHERE a.tenant_id=$1 ORDER BY a.platform,a.account_id',[tenantId]);
  const grouped=new Map();
  for(const r of q.rows){if(!validProvider(r.platform))continue;const key=r.platform+':'+r.grant_id;if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(r);}
  // Bounded verification; an unverified record must never acquire a check mark.
  const work=[...grouped.values()];
  for(let offset=0;offset<work.length;offset+=8){
  await Promise.all(work.slice(offset,offset+8).map(async rows=>{
   const r=rows[0],adapter=providers[r.platform],config=adapter.configuration();
   const n=registry.networks.find(x=>x.platform===r.platform);
   const v=verify&&config?await verifyStoredGrant({pool,seal,unseal,tenantId,platform:r.platform,grantId:r.grant_id,raw:r.credential_encrypted,adapter,config}):{validity:'not_checked'};
   n.status='registered';
   for(const x of rows)n.accounts.push({accountId:x.account_id,name:x.account_name,permissions:v.permissions||null,validity:v.validity==='identity_verified'&&!v.ids.has(x.account_id)?'association_unconfirmed':v.validity});
  }));
  }
 }catch{for(const p of Object.keys(providers)){const n=registry.networks.find(x=>x.platform===p);n.linkAvailable=false;n.status='unavailable';n.accounts=[];}}
 return registry;
}
function mount({app,base,authenticate,access,parse,stageFail,stateStore,seal,unseal,enabled}){
 const fail=(res,status,code)=>stageFail(res,status,'network_oauth',code);
 app.post(base+'/networks/:provider/disconnect',authenticate,access,async(req,res)=>{
  const p=req.params.provider,session=parse(req);
  if(!validProvider(p))return fail(res,404,'PROVIDER_NOT_SUPPORTED');
  if(req.vspSession.source!=='comunity'||!session)return fail(res,403,'QA_FORBIDDEN');
  if(!req.is('application/json')||req.get('origin')!==origin)return fail(res,403,'ORIGIN_INVALID');
  const tenantId=req.vspSession.tenantId;
  if(!req.vspSession.tenants.some(t=>String(t.id)===tenantId&&t.role==='owner'))return fail(res,403,'OWNER_REQUIRED');
  const accountId=req.body?.accountId;
  if(req.body?.confirm!==true||typeof accountId!=='string'||!accountId.trim()||accountId.length>256)return fail(res,400,'INVALID_DISCONNECT_INPUT');
  if(!enabled())return fail(res,503,'REGISTRY_UNAVAILABLE');
  try{
   const pool=await stateStore();await ensure(pool);
   const removed=await unlinkAccount(pool,tenantId,p,accountId);
   return res.set('Cache-Control','no-store').json({ok:true,disconnected:true,removed,providerRevoked:false});
  }catch{return fail(res,503,'REGISTRY_UNAVAILABLE')}
 });
 app.post(base+'/networks/:provider/connect',authenticate,access,async(req,res)=>{
  const p=req.params.provider,session=parse(req);
  if(!validProvider(p))return fail(res,404,'PROVIDER_NOT_SUPPORTED');
  if(req.vspSession.source!=='comunity'||!session)return fail(res,403,'QA_FORBIDDEN');
  if(!req.is('application/json')||(req.get('origin')&&req.get('origin')!==origin))return fail(res,403,'ORIGIN_INVALID');
  let target=null;
  if(req.body?.interface==='cp16'||req.body?.accountUrl!==undefined){
   try{target=parseTarget(p,req.body?.accountUrl)}catch{return fail(res,400,'ACCOUNT_LINK_INVALID')}
  }
  const config=providers[p].configuration();
  if(!enabled()||!config)return fail(res,503,'PROVIDER_NOT_CONFIGURED');
  if(p==='whatsapp'&&req.get('origin')!==origin)return fail(res,403,'ORIGIN_INVALID');
  if(p==='whatsapp'&&req.body?.code!==undefined){
   const {state,code}=req.body;
   if(typeof state!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(state)||typeof code!=='string'||!code||code.length>4096)return fail(res,400,'INVALID_STATE_OR_CODE');
   try{
    const pool=await stateStore();
    const q=await pool.query('DELETE FROM vsp_stage_meta_oauth_states WHERE state_hash=$1 AND expires_at>NOW() RETURNING context_encrypted',[hash(state)]);
    if(q.rows.length!==1)return fail(res,400,'EXPIRED_OR_REUSED_STATE');
    const ctx=unseal(q.rows[0].context_encrypted);
    if(ctx.kind!=='network-state-v1'||ctx.platform!==p||ctx.sessionHash!==hash(session.session)||ctx.tenantId!==req.vspSession.tenantId)return fail(res,403,'SESSION_OR_MEMBERSHIP_MISMATCH');
    const result=await providers.whatsapp.authorize(config,code);
    await ensure(pool);await save(pool,seal,ctx.tenantId,p,result.token,result.accounts);
    return res.set('Cache-Control','no-store').json({ok:true,connected:true});
   }catch{return fail(res,502,'AUTHORIZATION_OR_DISCOVERY_FAILED')}
  }
  if(p==='telegram'){
   if(req.get('origin')!==origin)return fail(res,403,'ORIGIN_INVALID');
   if(!providers.telegram.tokenValid(req.body?.botToken))return fail(res,400,'INVALID_BOT_TOKEN');
   try{
    const result=await providers.telegram.authorize(req.body.botToken,undefined,Boolean(target));
    const matched=matchTarget(target,result.accounts);
    const pool=await stateStore();await ensure(pool);
    await save(pool,seal,req.vspSession.tenantId,p,result.token,matched);
    return res.set('Cache-Control','no-store').json({ok:true,connected:true});
   }catch(e){return fail(res,e?.message==='ACCOUNT_LINK_MISMATCH'?409:502,e?.message==='ACCOUNT_LINK_MISMATCH'?e.message:'AUTHORIZATION_OR_DISCOVERY_FAILED')}
  }
  try{
   const pool=await stateStore();await ensure(pool);
   const start=providers[p].begin(config,target);
   await pool.query("INSERT INTO vsp_stage_meta_oauth_states(state_hash,context_encrypted,expires_at) VALUES($1,$2,NOW()+INTERVAL '10 minutes')",[hash(start.state),seal({kind:'network-state-v1',platform:p,tenantId:req.vspSession.tenantId,sessionHash:hash(session.session),verifier:start.verifier,...(target?{target}:{}),...(req.body?.interface==='cp16'?{cp16:true}:{}),...(p==='tiktok'?{configBinding:tiktokConfigBinding(config)}:{})})]);
   return res.set('Cache-Control','no-store').json(p==='whatsapp'?{ok:true,state:start.state,embedded:start.embedded}:{ok:true,authUrl:start.url});
  }catch{return fail(res,503,'STATE_STORAGE_UNAVAILABLE')}
 });
 app.get('/api/comunity/networks/:provider/callback',authenticate,async(req,res)=>{
  res.set('Referrer-Policy','no-referrer').set('Cache-Control','no-store');
  const p=req.params.provider,s=parse(req),state=req.query.state,code=req.query.code;
  if(!validProvider(p)||['telegram','whatsapp'].includes(p)||!enabled()||!providers[p].configuration())return fail(res,503,'PROVIDER_NOT_CONFIGURED');
  if(req.vspSession.source!=='comunity'||!s||typeof state!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(state))return fail(res,400,'INVALID_STATE');
  try{
   const pool=await stateStore();
   const q=await pool.query('DELETE FROM vsp_stage_meta_oauth_states WHERE state_hash=$1 AND expires_at>NOW() RETURNING context_encrypted',[hash(state)]);
   if(q.rows.length!==1)return fail(res,400,'EXPIRED_OR_REUSED_STATE');
   const ctx=unseal(q.rows[0].context_encrypted);
   if(ctx.kind!=='network-state-v1'||ctx.platform!==p||ctx.sessionHash!==hash(s.session)||!req.vspSession.tenants.some(t=>String(t.id)===ctx.tenantId))return fail(res,403,'SESSION_OR_MEMBERSHIP_MISMATCH');
   if(req.query.error||typeof code!=='string'||!code||code.length>4096)return fail(res,400,'AUTHORIZATION_DECLINED');
   const a=providers[p];
   let phase='token_exchange';
   try {
    const config=a.configuration();
    if(p==='tiktok'&&(!config||ctx.configBinding!==tiktokConfigBinding(config))){
     console.info(JSON.stringify({event:'vsp_tiktok_configuration_mismatch',bound:Boolean(ctx.configBinding)}));
     return fail(res,409,'TIKTOK_CONFIGURATION_CHANGED');
    }
    if(p==='tiktok')console.info(JSON.stringify({event:'vsp_tiktok_configuration_match'}));
    const t=await a.exchange(config,code,ctx.verifier);
    phase='profile_discovery';
    let found;
    if(ctx.target&&p==='tiktok'){
     if(!t.permissions?.includes('user.info.profile'))throw Error('ACCOUNT_LINK_SCOPE_REQUIRED');
     found=matchTarget(ctx.target,await a.discoverTarget(t.accessToken));
    }else if(ctx.target&&p==='youtube'){
     found=await a.discoverTarget(t.accessToken,ctx.target);
     if(found.length!==1)throw Error('ACCOUNT_LINK_MISMATCH');
    }else found=await a.discover(t.accessToken);
    const accounts=normalize(found);
    phase='account_storage';
    await ensure(pool);await save(pool,seal,ctx.tenantId,p,t,accounts);
   } catch(e) {
    if(['ACCOUNT_LINK_MISMATCH','ACCOUNT_LINK_SCOPE_REQUIRED'].includes(e?.message))return fail(res,409,e.message);
    if(p==='youtube'){
     const known=['YOUTUBE_CLIENT_REJECTED','YOUTUBE_GRANT_INVALID','YOUTUBE_API_DISABLED','YOUTUBE_QUOTA_EXCEEDED','YOUTUBE_SCOPE_MISSING','YOUTUBE_PERMISSION_OR_QUOTA','YOUTUBE_TOKEN_INVALID','YOUTUBE_INVALID_DISCOVERY','NO_AUTHORIZED_ACCOUNTS'];
     const reason=known.includes(e?.message)?e.message:'YOUTUBE_'+phase.toUpperCase()+'_FAILED';
     console.info(JSON.stringify({event:'vsp_youtube_callback_trace',phase,reason}));
     return fail(res,502,reason);
    }
    if(p==='tiktok') {
     const reason=String(e?.message||'');
     const safe=/^TIKTOK_(NOT_CONFIGURED|GRANT_INVALID|TOKEN_UNAVAILABLE|SCOPE_MISSING|INVALID_TOKEN_RESPONSE|TOKEN_MISSING|TOKEN_INVALID|PERMISSION_OR_QUOTA|DISCOVERY_UNAVAILABLE|INVALID_ACCOUNT)$/.test(reason)?reason:'UNCLASSIFIED';
     console.info(JSON.stringify({event:'vsp_tiktok_callback_trace',phase,reason:safe}));
    }
    throw e;
   }
   return res.redirect(303,ctx.cp16===true?'/cp-ui-16#redes':'/#comunity');
  }catch{return fail(res,502,'AUTHORIZATION_OR_DISCOVERY_FAILED')}
 });
}
module.exports={mount,extendRegistry,normalize,credential,bound,classify,providers,ensure,save,verifyGrant,unlinkAccount};

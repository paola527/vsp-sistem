'use strict';

// Sólo identidad/lectura. Ningún adaptador publica ni manda mensajes.
const { randomBytes, createHash } = require('node:crypto');
const platforms = Object.freeze(['facebook','instagram','whatsapp','youtube','tiktok','telegram']);
const labels = {facebook:'Facebook',instagram:'Instagram',whatsapp:'WhatsApp Business',youtube:'YouTube',tiktok:'TikTok',telegram:'Telegram'};
const invalid = code => Object.assign(new Error(code), { code });
const clean = v => typeof v === 'string' ? v.trim() : '';
const tokenString = t => typeof t === 'string' && t.length > 0 && t.length <= 16384;
const numeric = s => typeof s === 'string' && /^\d{1,32}$/.test(s);
const random = () => randomBytes(32).toString('base64url');
const ytRead = 'https://www.googleapis.com/auth/youtube.readonly';
const metaScope = ['pages_show_list','pages_read_engagement'];
const waScope = ['whatsapp_business_management','whatsapp_business_messaging'];

function configuration(platform, env, origin) {
  if (!platforms.includes(platform)) throw invalid('PLATAFORMA_INVALIDA');
  const redirectUri = origin + '/api/granja-mundial/oauth/' + platform + '/callback';
  if (platform === 'telegram') return {platform, mode:'token'};
  if (['facebook','instagram','whatsapp'].includes(platform)) {
    const clientId = clean(platform==='whatsapp'?(env.VSP_WHATSAPP_APP_ID||env.WHATSAPP_APP_ID||env.META_APP_ID):env.META_APP_ID), clientSecret = clean(platform==='whatsapp'?(env.VSP_WHATSAPP_APP_SECRET||env.WHATSAPP_APP_SECRET||env.META_APP_SECRET):env.META_APP_SECRET);
    const version = clean(env.META_GRAPH_VERSION) || 'v22.0';
    if (!numeric(clientId) || !clientSecret || !/^v\d+\.\d+$/.test(version)) return null;
    return {platform, mode:platform==='whatsapp'?'token':'oauth', clientId,clientSecret,version,redirectUri,
      scopes:platform==='whatsapp'?waScope:platform==='instagram'?[...metaScope,'instagram_basic']:metaScope};
  }
  const youtube = platform==='youtube';
  const prefix = youtube?'YOUTUBE':'TIKTOK';
  const clientId = clean(env[prefix+'_CLIENT_ID'] || env['VSP_'+prefix+'_CLIENT_ID']);
  const clientSecret = clean(env[prefix+'_CLIENT_SECRET'] || env['VSP_'+prefix+'_CLIENT_SECRET']);
  if (!clientId || !clientSecret) return null;
  return {platform,mode:'oauth',clientId,clientSecret,redirectUri,scopes:youtube?[ytRead]:['user.info.basic']};
}
function begin(c) {
  if (!c || c.mode!=='oauth') throw invalid('PROVEEDOR_NO_CONFIGURADO');
  const state=random(), verifier=random();
  const meta=['facebook','instagram'].includes(c.platform), yt=c.platform==='youtube';
  const u = new URL(meta?'https://www.facebook.com/'+c.version+'/dialog/oauth':yt?'https://accounts.google.com/o/oauth2/v2/auth':'https://www.tiktok.com/v2/auth/authorize/');
  u.search = new URLSearchParams({
    [c.platform==='tiktok'?'client_key':'client_id']:c.clientId, redirect_uri:c.redirectUri, response_type:'code',
    scope:c.scopes.join(yt?' ':','), state,
    ...(yt?{access_type:'offline',prompt:'consent',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}:{})
  });
  return {url:u.toString(),state,verifier};
}
async function json(request,url,options={}) {
  let response, body;
  try { response=await request(String(url),{...options,redirect:'error',signal:AbortSignal.timeout(12000)}); body=await response.json(); }
  catch { throw invalid('PROVEEDOR_NO_DISPONIBLE'); }
  if (response.status===429 || response.status>=500) throw invalid('PROVEEDOR_NO_DISPONIBLE');
  if (!response.ok || body?.error && body.error.code!=='ok' || body?.ok===false) {
    if (response.status===401 || body?.error?.code===190 || body?.error==='invalid_grant' || body?.error?.code==='access_token_invalid') throw invalid('AUTORIZACION_CADUCADA');
    throw invalid('PROVEEDOR_RECHAZO_SOLICITUD');
  }
  return body;
}
const bearer = token => ({Authorization:'Bearer '+token});
const postForm = body => ({method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body)});
function parseGrant(body,c,previous=null) {
  if (!tokenString(body?.access_token) || !Number.isFinite(body.expires_in) || body.expires_in<=0) throw invalid('TOKEN_INVALIDO');
  const scopes=typeof body.scope==='string'?body.scope.split(/[ ,]+/).filter(Boolean):previous?.permissions;
  if (!Array.isArray(scopes) || !c.scopes.every(x=>scopes.includes(x))) throw invalid('PERMISOS_INSUFICIENTES');
  if (body.token_type!=null && String(body.token_type).toLowerCase()!=='bearer') throw invalid('TOKEN_INVALIDO');
  return {accessToken:body.access_token,refreshToken:tokenString(body.refresh_token)?body.refresh_token:previous?.refreshToken||null,expiresAt:Date.now()+body.expires_in*1000,permissions:scopes};
}
async function inspectMeta(c,token,request) {
  const u=new URL('https://graph.facebook.com/'+c.version+'/debug_token');
  u.searchParams.set('input_token',token);
  const d=(await json(request,u,{headers:bearer(c.clientId+'|'+c.clientSecret)})).data;
  if (d?.is_valid!==true || String(d.app_id)!==c.clientId) throw invalid('TOKEN_INVALIDO');
  if (!Array.isArray(d.scopes) || !c.scopes.every(s=>d.scopes.includes(s))) throw invalid('PERMISOS_INSUFICIENTES');
  const dates=[d.expires_at,d.data_access_expires_at].filter(v=>Number.isFinite(v)&&v>0);
  const expiresAt=dates.length?Math.min(...dates)*1000:null;
  if (expiresAt!==null && expiresAt<=Date.now()) throw invalid('AUTORIZACION_CADUCADA');
  return {accessToken:token,refreshToken:null,expiresAt,permissions:d.scopes,granular:Array.isArray(d.granular_scopes)?d.granular_scopes:[]};
}
async function exchange(c,code,verifier,request=fetch) {
  if (!c || !clean(code) || code.length>4096) throw invalid('CODIGO_INVALIDO');
  if (['facebook','instagram'].includes(c.platform)) {
    const u=new URL('https://graph.facebook.com/'+c.version+'/oauth/access_token');
    u.search=new URLSearchParams({client_id:c.clientId,client_secret:c.clientSecret,redirect_uri:c.redirectUri,code});
    const body=await json(request,u);
    if (!tokenString(body.access_token)) throw invalid('TOKEN_INVALIDO');
    return inspectMeta(c,body.access_token,request);
  }
  const yt=c.platform==='youtube';
  const url=yt?'https://oauth2.googleapis.com/token':'https://open.tiktokapis.com/v2/oauth/token/';
  const body=await json(request,url,postForm({[yt?'client_id':'client_key']:c.clientId,client_secret:c.clientSecret,grant_type:'authorization_code',code,redirect_uri:c.redirectUri,...(yt?{code_verifier:verifier}:{})}));
  return parseGrant(body,c);
}
async function refresh(c,g,request=fetch) {
  if (!g.refreshToken || !['youtube','tiktok'].includes(c.platform)) throw invalid('AUTORIZACION_CADUCADA');
  const yt=c.platform==='youtube';
  const b=await json(request,yt?'https://oauth2.googleapis.com/token':'https://open.tiktokapis.com/v2/oauth/token/',postForm({[yt?'client_id':'client_key']:c.clientId,client_secret:c.clientSecret,grant_type:'refresh_token',refresh_token:g.refreshToken}));
  return parseGrant(b,c,g);
}
function account(id,name,extra={}) {
  if (typeof id!=='string'||!id||id.length>256||typeof name!=='string'||!name.trim()) throw invalid('IDENTIDAD_INVALIDA');
  return {accountId:id,name:name.trim().slice(0,256),...extra};
}
async function graphPages(c,path,fields,grant,request) {
  const rows=[], seen=new Set(); let after='';
  for(let i=0;i<20;i++) {
    const u=new URL('https://graph.facebook.com/'+c.version+'/'+path);
    u.search=new URLSearchParams({fields,limit:'100',...(after?{after}:{})});
    const b=await json(request,u,{headers:bearer(grant.accessToken)});
    if (!Array.isArray(b.data)) throw invalid('IDENTIDAD_INVALIDA');
    rows.push(...b.data);
    if (!b.paging?.next) return rows;
    after=b.paging.cursors?.after;
    if (typeof after!=='string'||!after||seen.has(after)) throw invalid('PAGINACION_INVALIDA');
    seen.add(after);
  }
  throw invalid('PAGINACION_INCOMPLETA');
}
async function discover(c,g,request=fetch) {
  if (!c || !tokenString(g?.accessToken)) throw invalid('TOKEN_INVALIDO');
  let a=[];
  if (['facebook','instagram'].includes(c.platform)) {
    // Verifica aplicación, permisos y vigencia al consultar; no confíes en un enlace pegado.
    const checked=await inspectMeta(c,g.accessToken,request);
    const pages=await graphPages(c,'me/accounts',c.platform==='facebook'?'id,name':'id,name,instagram_business_account{id,username,name}',checked,request);
    a=pages.flatMap(p=>{
      if (!numeric(p.id)) throw invalid('IDENTIDAD_INVALIDA');
      if (c.platform==='facebook') return [account(p.id,p.name)];
      const ig=p.instagram_business_account;
      if (!ig) return [];
      if (!numeric(ig.id)) throw invalid('IDENTIDAD_INVALIDA');
      return [account(ig.id,ig.username||ig.name,{pageId:p.id})];
    });
  } else if (c.platform==='whatsapp') {
    if (!numeric(g.wabaId)) throw invalid('WABA_INVALIDA');
    const checked=await inspectMeta(c,g.accessToken,request);
    if (!waScope.every(s=>checked.granular.some(x=>x.scope===s&&Array.isArray(x.target_ids)&&x.target_ids.includes(g.wabaId)))) throw invalid('WABA_NO_AUTORIZADA');
    const phones=await graphPages(c,g.wabaId+'/phone_numbers','id,display_phone_number,verified_name',checked,request);
    a=phones.map(p=>{if(!numeric(p.id))throw invalid('IDENTIDAD_INVALIDA');return account(p.id,p.verified_name||p.display_phone_number,{wabaId:g.wabaId});});
  } else if (c.platform==='telegram') {
    if (!/^\d{1,20}:[A-Za-z0-9_-]{20,128}$/.test(g.accessToken)) throw invalid('TOKEN_INVALIDO');
    const b=await json(request,'https://api.telegram.org/bot'+g.accessToken+'/getMe',{method:'POST'});
    if (b.ok!==true || b.result?.is_bot!==true || !Number.isSafeInteger(b.result.id)||b.result.id<=0) throw invalid('IDENTIDAD_INVALIDA');
    a=[account(String(b.result.id),b.result.username?'@'+b.result.username:b.result.first_name)];
  } else if (c.platform==='youtube') {
    let next='';const seen=new Set();
    for(let i=0;i<20;i++) {
      const u=new URL('https://youtube.googleapis.com/youtube/v3/channels');
      u.search=new URLSearchParams({part:'id,snippet',mine:'true',maxResults:'50',...(next?{pageToken:next}:{})});
      const b=await json(request,u,{headers:bearer(g.accessToken)});
      if(!Array.isArray(b.items)) throw invalid('IDENTIDAD_INVALIDA');
      a.push(...b.items.map(x=>{if(!/^UC[A-Za-z0-9_-]{22}$/.test(x.id))throw invalid('IDENTIDAD_INVALIDA');return account(x.id,x.snippet?.title);}));
      next=b.nextPageToken||'';if(!next)break;
      if(typeof next!=='string'||seen.has(next)||i===19)throw invalid('PAGINACION_INCOMPLETA');seen.add(next);
    }
  } else if (c.platform==='tiktok') {
    const b=await json(request,'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name',{headers:bearer(g.accessToken)});
    if(b.error?.code!=='ok')throw invalid('IDENTIDAD_INVALIDA');
    a=[account(b.data?.user?.open_id,b.data?.user?.display_name)];
  } else throw invalid('PLATAFORMA_INVALIDA');
  return [...new Map(a.map(v=>[v.accountId,v])).values()];
}
async function authorizeToken(c,token,wabaId,request=fetch) {
  if (!c||c.mode!=='token'||!tokenString(token))throw invalid('TOKEN_INVALIDO');
  if(c.platform==='telegram') return {accessToken:token,refreshToken:null,expiresAt:null,permissions:['bot_identity']};
  if(!numeric(wabaId))throw invalid('WABA_INVALIDA');
  return {...await inspectMeta(c,token,request),wabaId};
}
module.exports={platforms,labels,configuration,begin,exchange,refresh,discover,authorizeToken,invalid};

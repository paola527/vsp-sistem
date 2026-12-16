'use strict';
// Provider-specific confidential web OAuth; only the authenticated profile is discovered.
const {randomBytes,createHash}=require('node:crypto');
const definitions={
 tiktok:{prefix:'TIKTOK',auth:'https://www.tiktok.com/v2/auth/authorize/',token:'https://open.tiktokapis.com/v2/oauth/token/',profile:'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name',scopes:['user.info.basic'],idKey:'client_key',scopeSeparator:',',extract:b=>[b.data?.user?.open_id,b.data?.user?.display_name]},
 linkedin:{prefix:'LINKEDIN',auth:'https://www.linkedin.com/oauth/v2/authorization',token:'https://www.linkedin.com/oauth/v2/accessToken',profile:'https://api.linkedin.com/v2/userinfo',scopes:['openid','profile'],extract:b=>[b.sub,b.name]},
 x:{prefix:'X',auth:'https://x.com/i/oauth2/authorize',token:'https://api.x.com/2/oauth2/token',profile:'https://api.x.com/2/users/me',scopes:['tweet.read','users.read','offline.access'],pkce:true,basic:true,paidGate:true,extract:b=>[b.data?.id,b.data?.name]},
 pinterest:{prefix:'PINTEREST',auth:'https://www.pinterest.com/oauth/',token:'https://api.pinterest.com/v5/oauth/token',profile:'https://api.pinterest.com/v5/user_account',scopes:['user_accounts:read'],basic:true,extract:b=>[b.id,b.username]},
 snapchat:{prefix:'SNAPCHAT',auth:'https://accounts.snapchat.com/login/oauth2/authorize',token:'https://accounts.snapchat.com/login/oauth2/access_token',profile:'https://businessapi.snapchat.com/v1/public_profiles/my_profile',scopes:['snapchat-profile-api'],extract:b=>[b.public_profile?.id,b.public_profile?.display_name||b.public_profile?.snap_user_name]}
};
function createAdapter(platform){
 const d=definitions[platform],scope=d.scopes.join(d.scopeSeparator||' '),callback='https://vsp-sistem-bridge-stage.onrender.com/api/comunity/networks/'+platform+'/callback';
 const error=code=>Error(d.prefix+'_'+code);
 function configuration(env=process.env){
  if(d.paidGate&&env.VSP_X_ALLOW_BILLABLE_API!=='true')return null;
  const clientId=env['VSP_'+d.prefix+'_CLIENT_ID'],clientSecret=env['VSP_'+d.prefix+'_CLIENT_SECRET'];
  if(platform==='tiktok'){
   const id=typeof clientId==='string'?clientId.trim():'',secret=typeof clientSecret==='string'?clientSecret.trim():'';
   console.info(JSON.stringify({event:'vsp_tiktok_config_trace',source:'VSP_TIKTOK_CLIENT_ID',clientIdSuffix:id.slice(-4),clientIdLength:id.length,secretConfigured:Boolean(secret)}));
   return id&&secret?{clientId:id,clientSecret:secret,...(env.VSP_TIKTOK_REQUEST_PUBLISH==='true'?{requestPublish:true}:{})}:null;
  }
  return clientId&&clientSecret?{clientId,clientSecret}:null;
 }
 function begin(c,target){
  if(!c)throw error('NOT_CONFIGURED');
  const state=randomBytes(32).toString('base64url'),verifier=randomBytes(32).toString('base64url');
  const url=new URL(d.auth);
  url.search=new URLSearchParams({[d.idKey||'client_id']:c.clientId,redirect_uri:callback,response_type:'code',scope:platform==='tiktok'?[scope,...(target?['user.info.profile']:[]),...(c.requestPublish?['video.publish']:[])].join(','):scope,state,...(platform==='tiktok'?{disable_auto_auth:'1'}:{}),...(d.pkce?{code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}:{})}).toString();
  return {url:url.toString(),state,verifier};
 }
 async function token(c,params,request=fetch){
  if(!c)throw error('NOT_CONFIGURED');
  const headers={'Content-Type':'application/x-www-form-urlencoded'};
  if(d.basic)headers.Authorization='Basic '+Buffer.from(c.clientId+':'+c.clientSecret).toString('base64');
  const r=await request(d.token,{method:'POST',headers,body:new URLSearchParams({...(!d.basic?{[d.idKey||'client_id']:c.clientId,client_secret:c.clientSecret}:{}),...params}),redirect:'error',signal:AbortSignal.timeout(10000)});
  const b=await r.json();
  if(!r.ok||b.error){
   if(platform==='tiktok'){
    const categories=['invalid_client','invalid_grant','invalid_request','invalid_scope','unauthorized_client','unsupported_grant_type','server_error','temporarily_unavailable','access_denied'];
    const description=typeof b.error_description==='string'?b.error_description.toLowerCase():'';
    const hints=['client_secret','client secret','client_key','client key','redirect_uri','redirect uri','sandbox','production','expired','invalid','mismatch','missing','disabled','not found','not match','unauthorized','not authorized','incorrect'].filter(h=>description.includes(h));
    const logId=typeof b.log_id==='string'&&/^[0-9]{14,64}[a-zA-Z0-9_-]{0,64}$/.test(b.log_id)?b.log_id:null;
    console.info(JSON.stringify({event:'vsp_tiktok_token_rejection',httpStatus:r.status,category:categories.includes(b.error)?b.error:'unclassified',descriptionHints:hints,providerLogId:logId}));
   }
   throw error(b.error==='invalid_grant'?'GRANT_INVALID':'TOKEN_UNAVAILABLE');
  }
  const permissions=typeof b.scope==='string'?b.scope.split(/[ ,]+/).filter(Boolean):null;
  if((platform==='tiktok'&&params.grant_type==='authorization_code'&&!permissions)||(permissions&&!d.scopes.filter(x=>x!=='offline.access').every(x=>permissions.includes(x))))throw error('SCOPE_MISSING');
  if(typeof b.access_token!=='string'||!b.access_token||!Number.isFinite(b.expires_in)||b.expires_in<=0||(b.token_type!=null&&String(b.token_type).toLowerCase()!=='bearer'))throw error('INVALID_TOKEN_RESPONSE');
  return {accessToken:b.access_token,refreshToken:typeof b.refresh_token==='string'&&b.refresh_token?b.refresh_token:null,expiresIn:b.expires_in,permissions};
 }
 const exchange=(c,code,verifier,r)=>token(c,{grant_type:'authorization_code',code,redirect_uri:callback,...(d.pkce?{code_verifier:verifier}:{})},r);
 const refresh=(c,t,r)=>token(c,{grant_type:'refresh_token',refresh_token:t},r);
 async function discover(accessToken,request=fetch){
  if(typeof accessToken!=='string'||!accessToken)throw error('TOKEN_MISSING');
  const r=await request(d.profile,{headers:{Authorization:'Bearer '+accessToken},redirect:'error',signal:AbortSignal.timeout(10000)});
  if(r.status===401)throw error('TOKEN_INVALID');
  if(r.status===403)throw error('PERMISSION_OR_QUOTA');
  const b=await r.json();
  if(b.error?.code==='access_token_invalid')throw error('TOKEN_INVALID');
  if(!r.ok||(platform==='tiktok'&&b.error?.code!=='ok')||(platform==='x'&&b.errors?.length)||(platform==='snapchat'&&b.request_status!=='SUCCESS'))throw error(r.status===403?'PERMISSION_OR_QUOTA':'DISCOVERY_UNAVAILABLE');
  const [accountId,name]=d.extract(b);
  if(typeof accountId!=='string'||!accountId||accountId.length>256||typeof name!=='string'||!name.trim()||(['x','pinterest'].includes(platform)&&!/^\d+$/.test(accountId)))throw error('INVALID_ACCOUNT');
  return [{accountId,name}];
 }
 async function discoverTarget(accessToken,request=fetch){
  if(platform!=='tiktok')throw error('INVALID_ACCOUNT');
  const r=await request(d.profile+',username',{headers:{Authorization:'Bearer '+accessToken},redirect:'error',signal:AbortSignal.timeout(10000)});
  const b=await r.json();
  if(!r.ok||b.error?.code!=='ok')throw Error('ACCOUNT_LINK_SCOPE_REQUIRED');
  const [accountId,name]=d.extract(b),handle=b.data?.user?.username;
  if(typeof accountId!=='string'||!accountId||typeof name!=='string'||!name.trim()||typeof handle!=='string'||!handle.trim())throw Error('ACCOUNT_LINK_SCOPE_REQUIRED');
  return [{accountId,name,handle}];
 }
 return Object.freeze({configuration,begin,exchange,refresh,discover,discoverTarget,scope,callback});
}
module.exports=Object.freeze(Object.fromEntries(Object.keys(definitions).map(p=>[p,createAdapter(p)])));

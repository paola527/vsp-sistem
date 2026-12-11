'use strict';
const crypto=require('node:crypto');
const scope=['whatsapp_business_management','whatsapp_business_messaging'];
const version='v27.0', root='https://graph.facebook.com/'+version+'/';
const numeric=x=>typeof x==='string'&&/^\d{1,32}$/.test(x);
function configuration(env=process.env){
 const appId=env.VSP_WHATSAPP_APP_ID,appSecret=env.VSP_WHATSAPP_APP_SECRET,configId=env.VSP_WHATSAPP_CONFIG_ID;
 return env.VSP_WHATSAPP_SIGNUP_ENABLED==='true'&&numeric(appId)&&appSecret&&numeric(configId)?{appId,appSecret,configId}:null;
}
function begin(c){return {state:crypto.randomBytes(32).toString('base64url'),verifier:null,embedded:{appId:c.appId,configId:c.configId,version}};}
async function requestJson(request,url,options){
 let r,b;try{r=await request(url,{...options,redirect:'error',signal:AbortSignal.timeout(10000)});b=await r.json();}catch{throw Error('WHATSAPP_DISCOVERY_UNAVAILABLE');}
 if(r.status===401||b?.error?.code===190)throw Error('WHATSAPP_TOKEN_INVALID');
 if(!r.ok||b?.error)throw Error('WHATSAPP_DISCOVERY_UNAVAILABLE');
 return b;
}
async function inspect(c,token,request=fetch){
 if(!c||typeof token!=='string'||!token)throw Error('WHATSAPP_NOT_CONFIGURED');
 const url=new URL(root+'debug_token');url.searchParams.set('input_token',token);
 const b=await requestJson(request,url.toString(),{headers:{Authorization:'Bearer '+c.appId+'|'+c.appSecret}});
 const d=b?.data;
 if(d?.is_valid!==true||String(d.app_id)!==c.appId)throw Error('WHATSAPP_TOKEN_INVALID');
 if(!Array.isArray(d.scopes)||!scope.every(s=>d.scopes.includes(s)))throw Error('WHATSAPP_SCOPE_MISSING');
 const grants=Array.isArray(d.granular_scopes)?d.granular_scopes:[];
 const sets=scope.map(s=>new Set(grants.filter(g=>g.scope===s).flatMap(g=>Array.isArray(g.target_ids)?g.target_ids.filter(numeric):[])));
 const ids=[...sets[0]].filter(id=>sets[1].has(id));
 if(!ids.length||ids.length>20)throw Error('WHATSAPP_SCOPE_MISSING');
 const expiry=[d.expires_at,d.data_access_expires_at].filter(x=>Number.isFinite(x)&&x>0);
 const expiresIn=expiry.length?Math.floor(Math.min(...expiry)-Date.now()/1000):null;
 if(expiresIn!==null&&expiresIn<=0)throw Error('WHATSAPP_TOKEN_INVALID');
 return {ids,expiresIn,permissions:scope};
}
async function accounts(c,token,request=fetch){
 const grant=await inspect(c,token,request);
 const rows=[];
 for(const id of grant.ids){
  const b=await requestJson(request,root+id+'?fields=id,name',{headers:{Authorization:'Bearer '+token}});
  if(b.id!==id||typeof b.name!=='string'||!b.name.trim())throw Error('WHATSAPP_INVALID_ACCOUNT');
  rows.push({accountId:id,name:b.name});
 }
 return {grant,rows};
}
async function authorize(c,code,request=fetch){
 if(!c||typeof code!=='string'||!code||code.length>4096)throw Error('WHATSAPP_INVALID_CODE');
 const b=await requestJson(request,root+'oauth/access_token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:c.appId,client_secret:c.appSecret,code})});
 const token=b.access_token;
 const r=await accounts(c,token,request);
 return {accounts:r.rows,token:{accessToken:token,refreshToken:null,expiresIn:r.grant.expiresIn,permissions:r.grant.permissions}};
}
async function discover(token,request=fetch,config=configuration()){return (await accounts(config,token,request)).rows;}
module.exports=Object.freeze({configuration,begin,authorize,discover,nonExpiring:true});

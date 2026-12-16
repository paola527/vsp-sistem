'use strict';
// Bot API authorization is possession of the individual bot token, not OAuth.
const tokenValid=t=>typeof t==='string'&&/^\d{1,20}:[A-Za-z0-9_-]{20,128}$/.test(t);
function configuration(){return {mode:'bot-token'};}
async function discover(token,request=fetch,targeted=false){
 if(!tokenValid(token))throw Error('TELEGRAM_INVALID_TOKEN_FORMAT');
 let r;
 try{r=await request('https://api.telegram.org/bot'+token+'/getMe',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{throw Error('TELEGRAM_DISCOVERY_UNAVAILABLE');}
 if(r.status===401||r.status===404)throw Error('TELEGRAM_TOKEN_INVALID');
 if(r.status===403)throw Error('TELEGRAM_PERMISSION_OR_QUOTA');
 let b;try{b=await r.json();}catch{throw Error('TELEGRAM_DISCOVERY_UNAVAILABLE');}
 if(b?.error_code===401||b?.error_code===404)throw Error('TELEGRAM_TOKEN_INVALID');
 const u=b?.result;
 if(!r.ok||b?.ok!==true||u?.is_bot!==true||!Number.isSafeInteger(u.id)||u.id<=0)throw Error('TELEGRAM_DISCOVERY_UNAVAILABLE');
 const username=[u.username,...(Array.isArray(u.active_usernames)?u.active_usernames:[])].find(x=>typeof x==='string'&&x.trim());
 const name=username?'@'+username:(typeof u.first_name==='string'&&u.first_name.trim()?u.first_name.trim():null);
 if(!name)throw Error('TELEGRAM_DISCOVERY_UNAVAILABLE');
 return [{accountId:String(u.id),name,...(targeted?{handle:username||null}:{})}];
}
async function authorize(token,request=fetch,targeted=false){
 const accounts=await discover(token,request,targeted);
 return {accounts,token:{accessToken:token,refreshToken:null,expiresIn:null,permissions:['bot_identity']}};
}
module.exports=Object.freeze({configuration,discover,authorize,tokenValid,nonExpiring:true});

'use strict';
// PI-C05: reuse existing encrypted network grants. Explicit STAGE switches; no public send by default.
const {randomBytes,createHash}=require('node:crypto');
const {bound,providers}=require('./stage-provider-connections');
const uploadScope='https://www.googleapis.com/auth/youtube.upload';
const error=code=>Object.assign(Error(code),{code});
const enabled=(platform,env=process.env)=>env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'&&env['VSP_'+platform.toUpperCase()+'_POSTING_MODE']==='stage';
function bytes(item,kind){
 const m=/^data:(image\/(?:jpeg|png|webp)|video\/mp4);base64,([A-Za-z0-9+/]+={0,2})$/.exec(item?.url||'');
 if(!m||!m[1].startsWith(kind+'/')||m[2].length>(kind==='image'?12000000:40000000)||m[2].length%4!==0)throw error('MEDIA_FORMAT_INVALID');
 const data=Buffer.from(m[2],'base64');
 if(!data.length||data.toString('base64')!==m[2])throw error('MEDIA_FORMAT_INVALID');
 return {mime:m[1],data};
}
function supports(b,item,target,env=process.env){
 const p=target.split(':')[0];
 if(p==='whatsapp')return enabled(p,env)&&b.privacy==='PRIVATE_MESSAGE'&&b.consent===true&&b.text===''&&['post','video'].includes(b.type)&&['image','video'].includes(item.type);
 if(!['youtube','telegram'].includes(p)||!enabled(p,env)||b.privacy!=='PUBLIC')return false;
 return p==='youtube'?item.type==='video'&&['post','video','reel'].includes(b.type):(['post','video'].includes(b.type)&&['image','video'].includes(item.type));
}
async function storedGrant({pool,unseal,tenantId,target,business}){
 const [platform,accountId]=target.split(':');
 if(!business?.accounts?.some(a=>a.platform===platform&&a.accountId===accountId&&a.validity==='identity_verified'))throw error('CHANNEL_REQUIRED');
 const q=await pool.query('SELECT a.grant_id,g.credential_encrypted FROM vsp_stage_network_accounts a JOIN vsp_stage_network_grants g USING(tenant_id,platform,grant_id) WHERE a.tenant_id=$1 AND a.platform=$2 AND a.account_id=$3',[tenantId,platform,accountId]);
 if(q.rows.length!==1)throw error('NETWORK_REAUTHORIZE');
 const row=q.rows[0],ctx=unseal(row.credential_encrypted);
 if(!bound(ctx,tenantId,platform,row.grant_id)||ctx.expiresAt!==null&&ctx.expiresAt<=Date.now())throw error('NETWORK_REAUTHORIZE');
 return {...ctx,accountId};
}
// CM06: WhatsApp is a messaging channel, never a public-post target.
// Reuse the tenant-bound WABA grant and revalidate its identity and scopes.
// A verified account is not authorization to contact a recipient.
async function whatsappGrant(args,{loadGrant=storedGrant,discover=providers.whatsapp.discover}={}){
 const {target}=args;
 if(typeof target!=='string'||!/^whatsapp:[1-9]\d{0,31}$/.test(target))throw error('CHANNEL_REQUIRED');
 const grant=await loadGrant(args);
 if(grant.platform!=='whatsapp'||grant.accountId!==target.split(':')[1]||
 !['whatsapp_business_management','whatsapp_business_messaging'].every(s=>grant.permissions?.includes(s)))throw error('WHATSAPP_REAUTHORIZE');
 const owned=await discover(grant.accessToken);
 if(!Array.isArray(owned)||owned.filter(a=>a.accountId===grant.accountId).length!==1)throw error('WHATSAPP_REAUTHORIZE');
 return grant;
}
async function whatsappReadiness(args,deps){await whatsappGrant(args,deps);return {status:'blocked',code:'WHATSAPP_RECIPIENT_CONSENT_REQUIRED'};}
function telegramDestination({env,tenantId,business,accountId}){
 // A bot identity is not a publishing destination. Only an explicit server-side binding is allowed.
 let rows;try{rows=JSON.parse(env.VSP_TELEGRAM_CHANNEL_BINDINGS||'[]')}catch{throw error('TELEGRAM_CHANNEL_REQUIRED')}
 if(!Array.isArray(rows)||rows.length>1000)throw error('TELEGRAM_CHANNEL_REQUIRED');
 const selected=rows.filter(r=>r&&r.tenantId===tenantId&&r.brandId===String(business.brandId)&&r.businessKey===business.key&&r.botId===accountId);
 if(selected.length!==1||!/^-[1-9]\d{0,19}$/.test(selected[0].chatId||''))throw error('TELEGRAM_CHANNEL_REQUIRED');
 return selected[0].chatId;
}
async function telegramRead(token,method,body,request=fetch){
 if(!providers.telegram.tokenValid(token))throw error('NETWORK_REAUTHORIZE');
 const r=await request('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(10000)});
 const d=await r.json();
 if(!r.ok||d?.ok!==true||d.result==null)throw error('TELEGRAM_CHANNEL_UNCONFIRMED');
 return d.result;
}
// VP08: read-only channel authority; a historical send receipt is not a live view count.
async function telegramPublicationRead(args,{request=fetch,loadGrant=storedGrant}={}){
 const {target,externalId,env=process.env}=args;
 const m=/^(-[1-9]\d{0,19}):([1-9]\d{0,15})$/.exec(externalId||'');
 if(!m||!Number.isSafeInteger(Number(m[2])))throw error('TELEGRAM_PUBLICATION_UNCONFIRMED');
 const grant=await loadGrant(args);
 const chatId=telegramDestination({...args,env,accountId:grant.accountId});
 if(grant.platform!=='telegram'||target!=='telegram:'+grant.accountId||chatId!==m[1]||!Number.isSafeInteger(Number(grant.accountId)))throw error('TELEGRAM_CHANNEL_UNCONFIRMED');
 const [bot,chat,member]=await Promise.all([
  telegramRead(grant.accessToken,'getMe',{},request),
  telegramRead(grant.accessToken,'getChat',{chat_id:chatId},request),
  telegramRead(grant.accessToken,'getChatMember',{chat_id:chatId,user_id:Number(grant.accountId)},request)
 ]);
 if(bot.is_bot!==true||String(bot.id)!==grant.accountId||String(chat.id)!==chatId||chat.type!=='channel'||String(member.user?.id)!==grant.accountId||member.status!=='administrator')throw error('TELEGRAM_CHANNEL_UNCONFIRMED');
 // Bot API can return the pinned message via getChat, but not arbitrary posts.
 let channelMembers=null;
 // Channel audience is not post reach, views or reactions. Failure cannot erase a verified receipt.
 try{const count=await telegramRead(grant.accessToken,'getChatMemberCount',{chat_id:chatId},request);if(Number.isSafeInteger(count)&&count>=0)channelMembers=count;}catch{}
 const p=chat.pinned_message;
 const exact=p&&String(p.chat?.id)===chatId&&String(p.message_id)===m[2];
 return {status:'verified',metrics:{views:null,reactions:null},channelMembers,text:exact?(typeof p.caption==='string'?p.caption:typeof p.text==='string'?p.text:null):null,receiptOnly:!exact,checkedAt:new Date().toISOString()};
}
async function preflight(args){
 const {b,item,target,env=process.env,request=fetch}=args;
 if(!supports(b,item,target,env))throw error('PROVIDER_OR_FORMAT_NOT_ENABLED');
 if(target.startsWith('whatsapp:'))return whatsappPreflight(args);
 const grant=await storedGrant(args),p=grant.platform;
 if(p==='youtube'){
  bytes(item,'video');
  if(!grant.permissions?.includes(uploadScope))throw error('YOUTUBE_UPLOAD_SCOPE_REQUIRED');
  if(!['yes','no'].includes(b.youtubeAudience))throw error('YOUTUBE_AUDIENCE_REQUIRED');
  const title=String(item.name||'').trim();
  if(!title||title.length>100||/[<>]/.test(title))throw error('YOUTUBE_TITLE_INVALID');
  const owned=await providers.youtube.discover(grant.accessToken,request);
  // videos.insert has no ordinary-user destination parameter. Do not guess among channels.
  if(owned.length!==1||owned[0].accountId!==grant.accountId)throw error('YOUTUBE_CHANNEL_UNCONFIRMED');
  return {...grant,title,madeForKids:b.youtubeAudience==='yes',destination:owned[0].name};
 }
 bytes(item,item.type);
 if(Array.from(b.text).length>1024)throw error('TELEGRAM_CAPTION_TOO_LONG');
 const chatId=telegramDestination({...args,env,accountId:grant.accountId});
 const [bot,chat,member]=await Promise.all([
  telegramRead(grant.accessToken,'getMe',{},request),
  telegramRead(grant.accessToken,'getChat',{chat_id:chatId},request),
  telegramRead(grant.accessToken,'getChatMember',{chat_id:chatId,user_id:Number(grant.accountId)},request)
 ]);
 if(bot.is_bot!==true||String(bot.id)!==grant.accountId||String(chat.id)!==chatId||chat.type!=='channel'||typeof chat.username!=='string'||!chat.username||String(member.user?.id)!==grant.accountId||member.status!=='administrator'||member.can_post_messages!==true)throw error('TELEGRAM_CHANNEL_UNCONFIRMED');
 return {...grant,chatId,destination:'@'+chat.username};
}
const uncertain=code=>({status:'uncertain',code});
function reject(status,code){return status>=500||status===429?uncertain('PROVIDER_RESPONSE_UNCERTAIN'):{status:'rejected',code};}
async function sendYoutube({grant,item,text,request=fetch}){
 const media=bytes(item,'video'),boundary='vsp_'+randomBytes(18).toString('hex');
 const metadata={snippet:{title:grant.title,description:text},status:{privacyStatus:'public',selfDeclaredMadeForKids:grant.madeForKids}};
 const start=Buffer.from('--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: video/mp4\r\n\r\n');
 const body=Buffer.concat([start,media.data,Buffer.from('\r\n--'+boundary+'--\r\n')]);
 try{
  const r=await request('https://youtube.googleapis.com/upload/youtube/v3/videos?part=snippet%2Cstatus&uploadType=multipart',{method:'POST',headers:{Authorization:'Bearer '+grant.accessToken,'Content-Type':'multipart/related; boundary='+boundary},body,redirect:'error',signal:AbortSignal.timeout(45000)});
  const d=await r.json();
  if(!r.ok||d?.error)return reject(r.status,'YOUTUBE_PROVIDER_REJECTED');
  if(typeof d.id!=='string'||!/^[A-Za-z0-9_-]{11}$/.test(d.id)||d.snippet?.channelId!==grant.accountId)return uncertain('PROVIDER_ID_UNCONFIRMED');
  // Upload acknowledgement alone does not prove a processed, publicly visible video.
  const check=await request('https://youtube.googleapis.com/youtube/v3/videos?part=snippet%2Cstatus&id='+d.id,{headers:{Authorization:'Bearer '+grant.accessToken},redirect:'error',signal:AbortSignal.timeout(10000)});
  const verified=await check.json(),v=verified?.items?.[0];
  if(!check.ok||verified.items?.length!==1||v?.id!==d.id||v.snippet?.channelId!==grant.accountId||v.status?.privacyStatus!=='public'||v.status?.uploadStatus!=='processed')return uncertain('YOUTUBE_PROCESSING_UNCONFIRMED');
  return {status:'published',externalId:d.id};
 }catch{return uncertain('PROVIDER_RESPONSE_UNCERTAIN')}
}
async function sendTelegram({grant,item,text,request=fetch}){
 const media=bytes(item,item.type),kind=item.type==='image'?'photo':'video',form=new FormData();
 form.set('chat_id',grant.chatId);form.set('caption',text);form.set(kind,new Blob([media.data],{type:media.mime}),'media.'+media.mime.split('/')[1]);
 try{
  const r=await request('https://api.telegram.org/bot'+grant.accessToken+'/send'+(kind==='photo'?'Photo':'Video'),{method:'POST',body:form,redirect:'error',signal:AbortSignal.timeout(45000)});
  const d=await r.json();
  if(!r.ok||d?.ok!==true)return reject(r.status,'TELEGRAM_PROVIDER_REJECTED');
  const m=d.result;
  if(String(m?.chat?.id)!==grant.chatId||m.chat.type!=='channel'||!Number.isSafeInteger(m.message_id)||m.message_id<=0||!(kind==='photo'?Array.isArray(m.photo)&&m.photo.length:m.video))return uncertain('PROVIDER_ID_UNCONFIRMED');
  return {status:'published',externalId:grant.chatId+':'+m.message_id};
 }catch{return uncertain('PROVIDER_RESPONSE_UNCERTAIN')}
}

// CM06: only approved, media-header templates to an explicitly opted-in test recipient.
// WABA ID is NOT the sender phone-number ID. Resolve and verify both before sending.
const waRoot='https://graph.facebook.com/v27.0/';
const businessKey=args=>[String(args.business.brandId),args.business.key];
function whatsappBinding({env=process.env,tenantId,business,accountId,recipient}){
 if(!enabled('whatsapp',env)||typeof recipient!=='string'||!/^[1-9]\d{6,14}$/.test(recipient))throw error('WHATSAPP_RECIPIENT_CONSENT_REQUIRED');
 let rows;try{rows=JSON.parse(env.VSP_WHATSAPP_TEST_RECIPIENT_BINDINGS||'[]')}catch{throw error('WHATSAPP_RECIPIENT_CONSENT_REQUIRED')}
 if(!Array.isArray(rows)||rows.length>1000)throw error('WHATSAPP_RECIPIENT_CONSENT_REQUIRED');
 const match=rows.filter(x=>x&&x.tenantId===tenantId&&x.brandId===String(business.brandId)&&x.businessKey===business.key&&x.wabaId===accountId&&x.recipient===recipient&&x.optIn===true&&typeof x.consentReference==='string'&&x.consentReference.trim()&&Date.parse(x.expiresAt)>Date.now());
 if(match.length!==1)throw error('WHATSAPP_RECIPIENT_CONSENT_REQUIRED');
 const x=match[0];if(!/^[1-9]\d{0,31}$/.test(x.phoneId||'')||!/^[a-z0-9_]{1,512}$/.test(x.template||'')||!/^[a-z]{2}(?:_[A-Z]{2})?$/.test(x.language||''))throw error('WHATSAPP_TEMPLATE_REQUIRED');
 return x;
}
async function waRead(grant,path,request){
 const r=await request(waRoot+path,{headers:{Authorization:'Bearer '+grant.accessToken},redirect:'error',signal:AbortSignal.timeout(10000)});
 const d=await r.json();if(!r.ok||d?.error||!Array.isArray(d?.data)||d.paging?.next)throw error('WHATSAPP_AUTHORITY_UNCONFIRMED');return d.data;
}
async function whatsappPreflight(args,deps={}){
 const {b,item,env=process.env,request=fetch}=args;
 if(b?.consent!==true||b?.privacy!=='PRIVATE_MESSAGE'||!['image','video'].includes(item?.type))throw error('WHATSAPP_RECIPIENT_CONSENT_REQUIRED');
 const grant=await whatsappGrant(args,deps);
 const binding=whatsappBinding({...args,env,accountId:grant.accountId,recipient:b.recipient});
 bytes(item,item.type);
 const [phones,templates]=await Promise.all([waRead(grant,grant.accountId+'/phone_numbers?fields=id&limit=100',request),waRead(grant,grant.accountId+'/message_templates?fields=name,language,status,components&limit=100',request)]);
 if(phones.filter(x=>x.id===binding.phoneId).length!==1)throw error('WHATSAPP_PHONE_UNCONFIRMED');
 const approved=templates.filter(x=>x.name===binding.template&&x.language===binding.language&&x.status==='APPROVED');
 const parts=approved[0]?.components;
 // This first supported contract deliberately excludes dynamic text and buttons.
 if(approved.length!==1||!Array.isArray(parts)||parts.filter(x=>x.type==='HEADER'&&x.format===item.type.toUpperCase()).length!==1||parts.filter(x=>x.type==='BODY').length!==1||parts.some(x=>!['HEADER','BODY','FOOTER'].includes(x.type)||String(x.text||'').includes('{{')))throw error('WHATSAPP_TEMPLATE_REQUIRED');
 return {...grant,phoneId:binding.phoneId,recipient:binding.recipient,template:binding.template,language:binding.language,destination:'WhatsApp '+binding.recipient.slice(-4),confirmation:createHash('sha256').update(JSON.stringify([args.tenantId,businessKey(args),grant.accountId,binding.phoneId,binding.recipient,binding.template,binding.language,binding.consentReference,binding.expiresAt])).digest('hex')};
}
async function sendWhatsapp({grant,item,request=fetch}){
 const media=bytes(item,item.type),form=new FormData();
 form.set('messaging_product','whatsapp');form.set('file',new Blob([media.data],{type:media.mime}),'media.'+media.mime.split('/')[1]);
 const headers={Authorization:'Bearer '+grant.accessToken};
 try{
  const up=await request(waRoot+grant.phoneId+'/media',{method:'POST',headers,body:form,redirect:'error',signal:AbortSignal.timeout(45000)});
  const m=await up.json();if(!up.ok||m?.error||!/^[1-9]\d{0,31}$/.test(m?.id||''))return uncertain('WHATSAPP_MEDIA_UNCONFIRMED');
  const type=item.type==='image'?'image':'video';
  const body={messaging_product:'whatsapp',to:grant.recipient,type:'template',template:{name:grant.template,language:{code:grant.language},components:[{type:'header',parameters:[{type,[type]:{id:m.id}}]}]}};
  const r=await request(waRoot+grant.phoneId+'/messages',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
  const d=await r.json();if(!r.ok||d?.error)return reject(r.status,'WHATSAPP_PROVIDER_REJECTED');
  const id=d?.messages?.[0]?.id;
  if(d.messages?.length!==1||typeof id!=='string'||!/^wamid\.[A-Za-z0-9_+=/-]{1,240}$/.test(id))return uncertain('PROVIDER_ID_UNCONFIRMED');
  return {status:'submitted',submissionId:id};
 }catch{return uncertain('PROVIDER_RESPONSE_UNCERTAIN')}
}

const send=args=>args.grant.platform==='youtube'?sendYoutube(args):args.grant.platform==='telegram'?sendTelegram(args):args.grant.platform==='whatsapp'?sendWhatsapp(args):Promise.resolve(uncertain('PROVIDER_OR_FORMAT_NOT_ENABLED'));
module.exports={enabled,supports,bytes,storedGrant,preflight,send,sendYoutube,sendTelegram,telegramDestination,telegramPublicationRead,whatsappReadiness,whatsappGrant,whatsappBinding,whatsappPreflight,sendWhatsapp};

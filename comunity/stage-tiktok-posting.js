'use strict';
// PP: TikTok official API transport. No background dispatch, no implicit consent.
// Only the explicit Sandbox gate may initialize a post; Production remains disabled.
const {bound,providers}=require('./stage-provider-connections');
const api='https://open.tiktokapis.com/v2/post/publish/';
const privacy=new Set(['PUBLIC_TO_EVERYONE','MUTUAL_FOLLOW_FRIENDS','FOLLOWER_OF_CREATOR','SELF_ONLY']);
const states=new Set(['PROCESSING_UPLOAD','PROCESSING_DOWNLOAD','SEND_TO_USER_INBOX','PUBLISH_COMPLETE','FAILED']);
const fail=code=>Object.assign(Error(code),{code});
const sandbox=(env=process.env)=>env.VSP_TIKTOK_POSTING_MODE==='sandbox'&&env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'&&env.VSP_TIKTOK_SANDBOX_CLIENT_ID===env.VSP_TIKTOK_CLIENT_ID&&Boolean(env.VSP_TIKTOK_SANDBOX_CLIENT_ID)&&Boolean(env.VSP_TIKTOK_SANDBOX_CREATOR);
async function rpc(token,path,body,request=fetch){
 if(typeof token!=='string'||!token)throw fail('TIKTOK_TOKEN_REQUIRED');
 let r,b;
 try{
  r=await request(api+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
  b=await r.json();
 }catch{throw fail('TIKTOK_RESPONSE_UNCERTAIN')}
 const code=b?.error?.code;
 if(!r.ok||code!=='ok'||!b.data||typeof b.data!=='object'){
  const safe=typeof code==='string'&&/^[a-z_]{1,90}$/.test(code)?code:'unknown';
  throw Object.assign(fail('TIKTOK_PROVIDER_REJECTED'),{providerCode:safe,httpStatus:r.status});
 }
 return b.data;
}
async function creatorInfo(token,request){
 const d=await rpc(token,'creator_info/query/',undefined,request);
 if(typeof d.creator_username!=='string'||!d.creator_username||typeof d.creator_nickname!=='string'||!Array.isArray(d.privacy_level_options)||!d.privacy_level_options.length||d.privacy_level_options.some(p=>!privacy.has(p))||!['comment_disabled','duet_disabled','stitch_disabled'].every(k=>typeof d[k]==='boolean'))throw fail('TIKTOK_CREATOR_UNCONFIRMED');
 return {username:d.creator_username,nickname:d.creator_nickname,privacyLevels:[...new Set(d.privacy_level_options)],commentDisabled:d.comment_disabled,duetDisabled:d.duet_disabled,stitchDisabled:d.stitch_disabled,maxVideoSeconds:Number.isSafeInteger(d.max_video_post_duration_sec)&&d.max_video_post_duration_sec>0?d.max_video_post_duration_sec:null};
}
function postBody(creator,settings,media,verifiedPrefix){
 if(!settings||settings.consent!==true||settings.musicConsent!==true||!['comment','duet','stitch','commercial','ownBrand','brandedContent','aiGenerated'].every(k=>typeof settings[k]==='boolean'))throw fail('TIKTOK_CONSENT_REQUIRED');
 if(settings.privacy!=='SELF_ONLY'||!creator.privacyLevels.includes(settings.privacy))throw fail('TIKTOK_SANDBOX_PRIVACY_REQUIRED');
 if(settings.brandedContent||settings.commercial!==settings.ownBrand)throw fail('TIKTOK_COMMERCIAL_PRIVACY_CONFLICT');
 if(settings.comment&&creator.commentDisabled||settings.duet&&creator.duetDisabled||settings.stitch&&creator.stitchDisabled)throw fail('TIKTOK_INTERACTION_FORBIDDEN');
 if(typeof settings.caption!=='string'||settings.caption.length>2200)throw fail('TIKTOK_CAPTION_INVALID');
 // Only a URL minted by the server under the verified prefix is acceptable. Data URLs and arbitrary origins are not.
 let u,p;
 try{u=new URL(media?.url);p=new URL(verifiedPrefix)}catch{throw fail('TIKTOK_MEDIA_NOT_VERIFIED')}
 if(p.protocol!=='https:'||u.origin!==p.origin||!p.pathname.endsWith('/')||!u.pathname.startsWith(p.pathname)||u.username||u.password||u.hash||u.search||!/^[/a-zA-Z0-9_-]+[.](jpg|jpeg|webp|mp4)$/.test(u.pathname))throw fail('TIKTOK_MEDIA_NOT_VERIFIED');
 const post_info={privacy_level:settings.privacy,disable_comment:!settings.comment,brand_content_toggle:settings.brandedContent,brand_organic_toggle:settings.ownBrand};
 if(media.type==='image'){
  if(!/\.(jpg|jpeg|webp)$/.test(u.pathname))throw fail('TIKTOK_MEDIA_FORMAT');
  return {path:'content/init/',body:{post_mode:'DIRECT_POST',media_type:'PHOTO',is_aigc:settings.aiGenerated,post_info:{...post_info,description:settings.caption,auto_add_music:false},source_info:{source:'PULL_FROM_URL',photo_cover_index:0,photo_images:[u.href]}}};
 }
 if(media.type!=='video'||!u.pathname.endsWith('.mp4')||!Number.isFinite(media.durationSeconds)||media.durationSeconds<=0||!creator.maxVideoSeconds||media.durationSeconds>creator.maxVideoSeconds)throw fail('TIKTOK_MEDIA_FORMAT');
 return {path:'video/init/',body:{post_info:{...post_info,title:settings.caption,disable_duet:!settings.duet,disable_stitch:!settings.stitch,is_aigc:settings.aiGenerated},source_info:{source:'PULL_FROM_URL',video_url:u.href}}};
}
async function initialize({token,creator,settings,media,verifiedPrefix,env=process.env,request}){
 if(!sandbox(env)||creator?.username?.toLowerCase()!==env.VSP_TIKTOK_SANDBOX_CREATOR.toLowerCase())throw fail('TIKTOK_POSTING_DISABLED');
 const {path,body}=postBody(creator,settings,media,verifiedPrefix);
 const d=await rpc(token,path,body,request);
 if(typeof d.publish_id!=='string'||!d.publish_id||d.publish_id.length>256)throw fail('TIKTOK_RESPONSE_UNCERTAIN');
 return {publishId:d.publish_id,status:'submitted',published:false};
}
async function status(token,publishId,request){
 if(typeof publishId!=='string'||!publishId||publishId.length>256)throw fail('TIKTOK_PUBLISH_ID_INVALID');
 const d=await rpc(token,'status/fetch/',{publish_id:publishId},request);
 if(!states.has(d.status))throw fail('TIKTOK_STATUS_UNCONFIRMED');
 // Private posts may have no public ID. Never coerce potentially unsafe int64 IDs.
 return {publishId,status:d.status,published:d.status==='PUBLISH_COMPLETE',failed:d.status==='FAILED',postIds:(Array.isArray(d.publicaly_available_post_id)?d.publicaly_available_post_id:[]).filter(x=>typeof x==='string'||Number.isSafeInteger(x)).map(String),failReason:d.status==='FAILED'&&typeof d.fail_reason==='string'&&/^[a-z_]{1,90}$/.test(d.fail_reason)?d.fail_reason:null};
}
async function readToken({pool,unseal,tenantId,accountId,now=Date.now()}){
 const q=await pool.query("SELECT a.grant_id,g.credential_encrypted FROM vsp_stage_network_accounts a JOIN vsp_stage_network_grants g USING(tenant_id,platform,grant_id) WHERE a.tenant_id=$1 AND a.platform='tiktok' AND a.account_id=$2",[tenantId,accountId]);
 if(q.rows.length!==1)throw fail('TIKTOK_REAUTHORIZE');
 const row=q.rows[0],ctx=unseal(row.credential_encrypted);
 if(!bound(ctx,tenantId,'tiktok',row.grant_id)||ctx.expiresAt<=now||!ctx.permissions?.includes('video.publish'))throw fail('TIKTOK_REAUTHORIZE');
 return ctx.accessToken;
}
function mount({app,cp16,unseal,stageFail,env=process.env,queryCreator=creatorInfo}){
 const route=cp16.route+'/tiktok/creator-info';
 app.get(route,...cp16.guard,async(req,res)=>{
  const {tenantId,business}=req.cp16,accountId=req.query.accountId;
  if(typeof accountId!=='string'||!business.accounts.some(a=>a.platform==='tiktok'&&a.accountId===accountId&&a.validity==='identity_verified'))return stageFail(res,403,'tiktok_posting','CHANNEL_REQUIRED');
  if(!sandbox(env))return stageFail(res,503,'tiktok_posting','TIKTOK_POSTING_DISABLED');
  try{
   const token=await readToken({pool:app.locals.vspQaPool,unseal,tenantId,accountId});
   const creator=await queryCreator(token);
   if(creator.username.toLowerCase()!==env.VSP_TIKTOK_SANDBOX_CREATOR.toLowerCase())return stageFail(res,403,'tiktok_posting','TIKTOK_SANDBOX_CREATOR_MISMATCH');
   return res.set('Cache-Control','no-store').json({ok:true,creator:{...creator,privacyLevels:creator.privacyLevels.filter(p=>p==='SELF_ONLY')},directPostEnabled:false,mode:'sandbox'});
  }catch(e){return stageFail(res,e.code==='TIKTOK_REAUTHORIZE'?409:502,'tiktok_posting',e.code==='TIKTOK_REAUTHORIZE'?e.code:'TIKTOK_CREATOR_UNCONFIRMED')}
 });
}
module.exports={sandbox,rpc,creatorInfo,postBody,initialize,status,readToken,mount};

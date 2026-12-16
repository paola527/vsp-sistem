'use strict';
const {REQUIRED,inspectGrant,creationStatus}=require('./stage-meta-presence');
const ID=/^[1-9]\d{0,31}$/;
const unavailable=()=>Object.fromEntries(REQUIRED.map(p=>[p,{requested:true,granted:null,usable:null}]));

class Problem extends Error {
  constructor(status,code){super(code);this.status=status;this.code=code;}
}
function check(ok,status,code){if(!ok)throw new Problem(status,code);}
async function readGraph(config,path,token,query={}){
  check(/^v\d+\.\d+$/.test(config.version)&&token,503,'META_OAUTH_NOT_CONFIGURED');
  const u=new URL('https://graph.facebook.com/'+config.version+'/'+path);
  for(const [k,v] of Object.entries(query))u.searchParams.set(k,v);
  try{
    const response=await (config.request||fetch)(u,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(8500)});
    const value=await response.json();
    if(!response.ok||value?.error){
      if(value?.error?.code===190)throw new Problem(403,'TOKEN_EXPIRED_OR_REVOKED');
      if([10,200,283].includes(value?.error?.code))throw new Problem(403,'META_PERMISSION_DENIED');
      throw new Problem(502,'META_READ_UNAVAILABLE');
    }
    return value;
  }catch(e){if(e instanceof Problem)throw e;throw new Problem(502,'META_READ_UNAVAILABLE');}
}
// Never follow provider supplied next URLs or propagate access tokens in pagination links.
async function listGraph(config,edge,token,fields){
  const rows=[],query={fields,limit:'100'};
  for(let i=0;i<10;i++){
    const json=await readGraph(config,edge,token,query);
    check(Array.isArray(json?.data),502,'META_LIST_UNCONFIRMED');
    rows.push(...json.data);
    if(!json.paging?.next)return rows;
    check(typeof json.paging?.cursors?.after==='string'&&json.paging.cursors.after,502,'PAGINATION_INCOMPLETE');
    query.after=json.paging.cursors.after;
  }
  throw new Problem(502,'PAGINATION_INCOMPLETE');
}
async function accounts(config,token){
  const items=await listGraph(config,'me/accounts',token,'id,name,access_token,tasks');
  check(items.every(x=>typeof x?.id==='string'&&ID.test(x.id)&&typeof x.name==='string'&&x.name.trim()),502,'META_LIST_UNCONFIRMED');
  return items;
}
async function subscriptions(config,id,token){
  check(ID.test(id)&&typeof token==='string'&&token,403,'PAGE_GRANT_REQUIRED');
  const result=await readGraph(config,id+'/subscribed_apps',token,{fields:'id',limit:'1'});
  check(Array.isArray(result?.data),502,'META_READ_UNAVAILABLE');
  return true;
}
function specialAccess(config){
  // Server-side record of the written Meta approval. Never set by an OAuth callback or browser.
  return ID.test(config.appId)&&process.env.VSP_META_CREATION_APPROVED_APP_ID===config.appId&&
    /^[A-Za-z0-9._-]{5,120}$/.test(process.env.VSP_META_CREATION_APPROVAL_REF||'')&&
    process.env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag';
}
async function inspectCreator(config,g){
  const result=await inspectGrant({...config,token:g.token,ownerId:g.ownerId});
  const status={...creationStatus(result),permissions:unavailable(),ownerName:g.ownerName||null};
  if(!Array.isArray(result.granted))return {status};
  for(const key of REQUIRED){
    const flag=status.permissions[key];
    flag.granted=result.granted.includes(key);
    if(!flag.granted)flag.usable=false;
  }
  if(!status.permissions.pages_show_list.granted)return {status};
  let pages;
  try{
    pages=await accounts(config,g.token);
    status.permissions.pages_show_list.usable=true;
  }catch(e){
    status.permissions.pages_show_list.usable=e.status===403?false:null;
    return {status:{...status,code:e.code||'META_READ_UNAVAILABLE'}};
  }
  // This proves only a read on one Page, never creation or a write.
  const sample=pages.find(p=>p.access_token&&Array.isArray(p.tasks)&&p.tasks.some(task=>['MANAGE','CREATE_CONTENT','MODERATE'].includes(task)));
  if(result.eligible&&sample){
    try{status.permissions.pages_manage_metadata.usable=await subscriptions(config,sample.id,sample.access_token);}
    catch(e){status.permissions.pages_manage_metadata.usable=e.status===403?false:null;}
  }
  if(result.eligible&&specialAccess(config)&&(!sample||status.permissions.pages_manage_metadata.usable===true)){
    status.canCreate=true;status.code='CONSENT_REQUIRED_FOR_THIS_PAGE';
  }
  return {status,pages};
}
async function categories(config,token){
  const data=await listGraph(config,'fb_page_categories',token,'name,api_enum,fb_page_categories{name,api_enum}');
  const items=new Map();
  function visit(nodes,depth){
    if(!Array.isArray(nodes)||depth>5)return;
    for(const x of nodes){
      if(typeof x?.name==='string'&&typeof x.api_enum==='string'&&/^[A-Za-z0-9_]{1,128}$/.test(x.api_enum))
        items.set(x.api_enum,{name:x.name,apiName:x.api_enum});
      visit(x?.fb_page_categories?.data||x?.fb_page_categories,depth+1);
    }
  }
  visit(data,0);
  check(items.size,502,'META_CATEGORIES_UNAVAILABLE');
  return [...items.values()];
}
async function pageAccess(config,g){
  const debug=await readGraph(config,'debug_token',config.appId+'|'+config.appSecret,{input_token:g.pageToken});
  const d=debug?.data;
  check(d?.is_valid===true&&d.type==='PAGE'&&String(d.app_id)===config.appId&&
    (!d.profile_id||String(d.profile_id)===g.pageId),403,'PAGE_TOKEN_INVALID');
  for(const time of [d.expires_at,d.data_access_expires_at]){
    if(time!=null&&time!==0)check(Number.isSafeInteger(time)&&time>Date.now()/1000,403,'PAGE_TOKEN_EXPIRED');
  }
  const self=await readGraph(config,'me',g.pageToken,{fields:'id'});
  check(self?.id===g.pageId,403,'PAGE_IDENTITY_INVALID');
  return d;
}
// Shared Page-specific publication permission rule.
function pagePublicationPermissions(d,pageId){
  const hasScope=scope=>Array.isArray(d?.scopes)&&d.scopes.includes(scope)&&
    !(Array.isArray(d.granular_scopes)&&d.granular_scopes.some(s=>s.scope===scope&&Array.isArray(s.target_ids)&&!s.target_ids.includes(pageId)));
  return {managePosts:hasScope('pages_manage_posts'),readEngagement:hasScope('pages_read_engagement')};
}
function instagramPublicationPermissions(d,pageId,igId){
  const effective=scope=>Array.isArray(d?.scopes)&&d.scopes.includes(scope)&&
    !(Array.isArray(d.granular_scopes)&&d.granular_scopes.some(s=>s.scope===scope&&Array.isArray(s.target_ids)&&!s.target_ids.includes(igId)));
  return {basic:effective('instagram_basic'),publish:effective('instagram_content_publish'),readEngagement:pagePublicationPermissions(d,pageId).readEngagement};
}
// Reauthorization must never downgrade any previously effective Page or associated Instagram grant.
function preservesPageScopes(previous,next,pageId,igId){
  const effective=(d,scope)=>Array.isArray(d?.scopes)&&d.scopes.includes(scope)&&
    !(Array.isArray(d.granular_scopes)&&d.granular_scopes.some(s=>s.scope===scope&&Array.isArray(s.target_ids)&&!s.target_ids.includes(scope.startsWith('instagram_')&&igId?igId:pageId)));
  return Array.isArray(previous?.scopes)&&Array.isArray(next?.scopes)&&
    previous.scopes.every(scope=>{
      // Facebook reauthorization need not query Instagram inventory. Without an
      // authoritative Instagram ID, conservatively preserve every prior grant target.
      if(scope.startsWith('instagram_')&&!igId){
        if(!next.scopes.includes(scope))return false;
        const targets=d=>(Array.isArray(d.granular_scopes)?d.granular_scopes:[])
          .filter(s=>s.scope===scope&&Array.isArray(s.target_ids)).map(s=>s.target_ids);
        const oldTargets=targets(previous),newTargets=targets(next);
        if(!newTargets.length)return true;
        if(!oldTargets.length)return false;
        return oldTargets[0].filter(id=>oldTargets.every(ids=>ids.includes(id)))
          .every(id=>newTargets.every(ids=>ids.includes(id)));
      }
      return !effective(previous,scope)||effective(next,scope);
    });
}
// A bounded STAGE-only, read-only check. The log contains counts, never IDs, URLs, tokens or provider bodies.
async function auditStored({pool,unseal,config}){
  const out={pageCredentials:0,bound:0,identity:0,showScope:0,metadataScope:0,subscriptionRead:0,publicationManageScope:0,publicationReadScope:0,publicationScopeEligible:0,
    instagramLinked:0,instagramBasicScope:0,instagramPublishScope:0,instagramScopeEligible:0,instagramNoLinkedAccount:0,instagramUnconfirmed:0,
    denied:0,invalid:0,unconfirmed:0,activeCreatorGrants:0,verifiedCreatorGrants:0,userListRead:0};
  const rows=await pool.query('SELECT tenant_id,fb_page_id,credential_encrypted FROM vsp_stage_meta_page_credentials LIMIT 100');
  out.pageCredentials=rows.rows.length;
  let i=0;
  await Promise.all(Array.from({length:3},async()=>{
    while(i<rows.rows.length){
      const row=rows.rows[i++];
      try{
        const g=unseal(row.credential_encrypted);
        check(g.tenantId===row.tenant_id&&g.pageId===row.fb_page_id&&ID.test(g.pageId)&&g.pageToken,403,'BINDING_INVALID');
        out.bound++;
        const d=await pageAccess(config,g);
        out.identity++;
        if(d.scopes?.includes('pages_show_list'))out.showScope++;
        if(d.scopes?.includes('pages_manage_metadata'))out.metadataScope++;
        const publication=pagePublicationPermissions(d,g.pageId);
        if(publication.managePosts)out.publicationManageScope++;
        if(publication.readEngagement)out.publicationReadScope++;
        if(publication.managePosts&&publication.readEngagement)out.publicationScopeEligible++;
        // Inspect the professional account independently; its failure must not invalidate Facebook evidence.
        try{
          const link=await readGraph(config,g.pageId,g.pageToken,{fields:'instagram_business_account{id}'});
          const igId=link?.instagram_business_account?.id;
          if(link?.id!==g.pageId&&link?.id!==undefined)throw new Problem(502,'INSTAGRAM_IDENTITY_UNCONFIRMED');
          if(!igId){if(link?.instagram_business_account!=null)throw new Problem(502,'INSTAGRAM_IDENTITY_UNCONFIRMED');out.instagramNoLinkedAccount++;}
          else{
            check(typeof igId==='string'&&ID.test(igId),502,'INSTAGRAM_IDENTITY_UNCONFIRMED');
            out.instagramLinked++;
            const ig=instagramPublicationPermissions(d,g.pageId,igId);
            if(ig.basic)out.instagramBasicScope++;
            if(ig.publish)out.instagramPublishScope++;
            if(ig.basic&&ig.publish&&ig.readEngagement)out.instagramScopeEligible++;
          }
        }catch{out.instagramUnconfirmed++;}
        if(await subscriptions(config,g.pageId,g.pageToken))out.subscriptionRead++;
      }catch(e){if(e.code==='META_PERMISSION_DENIED')out.denied++;else if(e.status===403)out.invalid++;else out.unconfirmed++;}
    }
  }));
  const grants=await pool.query('SELECT tenant_id,session_hash,credential_encrypted FROM vsp_stage_meta_presence_grants WHERE expires_at>NOW() LIMIT 25');
  out.activeCreatorGrants=grants.rows.length;
  for(const row of grants.rows){
    try{
      const g=unseal(row.credential_encrypted);
      if(g.tenantId!==row.tenant_id||g.sessionHash!==row.session_hash)continue;
      const {status}=await inspectCreator(config,g);
      if(status.permissionsVerified)out.verifiedCreatorGrants++;
      if(status.permissions.pages_show_list.usable)out.userListRead++;
    }catch{out.unconfirmed++;}
  }
  return out;
}
module.exports={Problem,check,ID,unavailable,readGraph,accounts,inspectCreator,categories,specialAccess,pageAccess,pagePublicationPermissions,instagramPublicationPermissions,preservesPageScopes,auditStored};

'use strict';
 const subscriptions=require('./render-subscriptions');
 const allowed=['facebook','instagram','tiktok','youtube','telegram','whatsapp'];
 const plans={1:'COMUNITY V1',2:'Standard',3:'COMUNITY V3',5:'COMUNITY V5',8:'COMUNITY V8',10:'COMUNITY V10',unlimited:'Community VSP'};
 const keyOf=a=>a.platform+':'+a.accountId;
 function businessContext({registry,inventory,instagram,tenant,disabled=[]}){
  if(String(tenant.id)!==registry.tenantId)throw Error('TENANT_MISMATCH');
  const limit=inventory.unlimitedPages===true&&inventory.planPageLimit===null?'unlimited':
   [1,2,3,5,8,10].includes(inventory.planPageLimit)?inventory.planPageLimit:null;
  const networks=registry.networks.filter(n=>allowed.includes(n.platform)).map(n=>({...n,accounts:n.accounts.map(a=>{
   const key=keyOf({...a,platform:n.platform});
   return {...a,...(disabled.includes(key)?{validity:'disconnected'}:{})};
  })}));
  const groups=new Map();
  for(const n of networks)for(const a of n.accounts){
   if(a.validity!=='identity_verified')continue;
   const platform=n.platform;
   const meta=platform==='facebook'||platform==='instagram';
   const pageId=platform==='instagram'?instagram.find(i=>i.ig_user_id===a.accountId)?.fb_page_id:meta?a.accountId:null;
   const page=meta&&inventory.pages.find(p=>p.fb_page_id===pageId);
   if(meta&&!page)continue;
   const key=meta?'facebook:'+pageId:keyOf({...a,platform});
   const bound=meta?page:inventory.channels?.find(c=>c.platform===platform&&c.account_id===a.accountId);
   const brandId=bound?.brand_id!=null?String(bound.brand_id):null;
   if(brandId&&!tenant.brands.some(b=>String(b.id)===brandId))continue;
   if(!groups.has(key))groups.set(key,{key,platform,accountId:a.accountId,name:page?.page_name||a.name,
    pageId,brandId,managed:meta?page.selected===true:!!bound,accounts:[]});
   groups.get(key).accounts.push({platform,accountId:a.accountId,name:a.name,validity:a.validity});
  }
  const options=[...groups.values()];
  return {ok:true,tenantId:registry.tenantId,networks,options,limit,plan:plans[limit]||'Sin plan confirmado',
   canManage:inventory.canManagePages===true&&['owner','admin'].includes(tenant.role),
   occupied:inventory.pages.filter(p=>p.selected).length+(inventory.channels?.length||0)};
 }
 function validateSelection(ctx,tenant,body){
  const keys=body?.keys,brandId=String(body?.brandId||'');
  if(!ctx.canManage||!ctx.limit)return {error:ctx.canManage?'PAGE_LIMIT_NOT_CONFIGURED':'MANAGE_ROLE_REQUIRED'};
  if(!Array.isArray(keys)||!keys.length||keys.length>100||new Set(keys).size!==keys.length)return {error:'INVALID_SELECTION'};
  const selected=keys.map(k=>ctx.options.find(a=>a.key===k));
  if(selected.some(x=>!x))return {error:'UNVERIFIED_ACCOUNT'};
  const additions=selected.filter(x=>!x.managed).length;
  if(ctx.limit!=='unlimited'&&ctx.occupied+additions>ctx.limit)return {error:'PLAN_PAGE_LIMIT'};
  if(additions&&body.confirmed!==true)return {error:'DEFINITIVE_CONFIRMATION_REQUIRED'};
  const channels=selected.filter(a=>!a.pageId).map(a=>({platform:a.platform,accountId:a.accountId,brandId:a.brandId||brandId}));
  if(channels.some(x=>!tenant.brands.some(b=>String(b.id)===x.brandId)))return {error:'BRAND_NOT_AUTHORIZED'};
  return {channels,selectedPageIds:selected.filter(a=>a.pageId).map(a=>a.pageId)};
 }
 async function disabledKeys(pool,tenantId){
  await pool.query(`CREATE TABLE IF NOT EXISTS vsp_cp16_disabled_channels (
   tenant_id text NOT NULL, account_key text NOT NULL, PRIMARY KEY(tenant_id,account_key))`);
  return (await pool.query('SELECT account_key FROM vsp_cp16_disabled_channels WHERE tenant_id=$1',[tenantId])).rows.map(r=>r.account_key);
 }
 function mount({app,base,authenticate,access,parse,call,registry,stageFail,origin}){
  const route=base+'/cp16',fail=(res,status,code)=>stageFail(res,status,'cp16',code);
  async function load(req,res,next){
   if(req.vspSession.source!=='comunity')return fail(res,403,'COMUNITY_REQUIRED');
   if(req.method!=='GET'&&(!req.is('application/json')||req.get('origin')!==origin))return fail(res,403,'ORIGIN_INVALID');
   const tenantId=req.vspSession.tenantId;
   try{
    const tenant=req.vspSession.tenants.find(t=>String(t.id)===tenantId);
    const result=await registry(req,true);
    if(result.error)return fail(res,result.status,result.error);
    const disabled=await disabledKeys(app.locals.vspQaPool,tenantId);
    const context=businessContext({...result,tenant,disabled});
    await subscriptions.ensure(app.locals.vspQaPool);
    const plan=await subscriptions.active(app.locals.vspQaPool,tenantId);
    if(plan){
     context.plan=plans[plan.capacity];
     // Preserve any higher, separately assigned page allowance.
     if(context.limit!=='unlimited')context.limit=Math.max(context.limit||0,plan.capacity);
    }
    req.cp16={context,tenant,tenantId};
    next();
   }catch{return fail(res,503,'CONTEXT_UNAVAILABLE')}
  }
  // A plan request is an expression of intent, never a grant of paid capacity.
  async function planRequest(req,res){
   if(req.vspSession.source!=='comunity')return fail(res,403,'COMUNITY_REQUIRED');
   const tenantId=req.vspSession.tenantId;
   const tenant=req.vspSession.tenants.find(t=>String(t.id)===tenantId);
   if(!tenant||tenant.role!=='owner')return fail(res,403,'OWNER_CONFIRMATION_REQUIRED');
   if(req.method==='POST'&&(!req.is('application/json')||req.get('origin')!==origin))return fail(res,403,'ORIGIN_INVALID');
   const capacity=req.body?.capacity;
   if(req.method==='POST'&&![1,3,5,8,10].includes(capacity))return fail(res,400,'INVALID_PLAN');
   try{
    const pool=app.locals.vspQaPool;
    await subscriptions.ensure(pool);
    if(req.method==='POST')await pool.query('INSERT INTO vsp_cp16_plan_requests(tenant_id,capacity) VALUES($1,$2) ON CONFLICT(tenant_id) DO UPDATE SET capacity=EXCLUDED.capacity,requested_at=now()',[tenantId,capacity]);
    if(capacity===10&&req.method==='POST'&&process.env.VSP_V10_ACCOUNT_SHA256)
     await require('./render-v10').activate(pool,process.env.VSP_V10_ACCOUNT_SHA256,parse(req).session,tenantId);
    const result=await pool.query('SELECT capacity FROM vsp_cp16_plan_requests WHERE tenant_id=$1',[tenantId]);
    return res.set('Cache-Control','no-store').json({ok:true,requestedCapacity:result.rows[0]?.capacity??null,grantsCapacity:false,charges:false});
   }catch{return fail(res,503,'PLAN_REQUEST_UNAVAILABLE')}
  }
  app.get(route+'/plan-request',authenticate,access,planRequest);
  app.post(route+'/plan-request',authenticate,access,planRequest);
  // Plan grants, validation, and coupon redemption are local to Render PostgreSQL.
  app.post(route+'/subscription',authenticate,access,async(req,res)=>{
   res.set('Cache-Control','no-store');
   if(req.vspSession.source!=='comunity'||!req.is('application/json')||req.get('origin')!==origin)return fail(res,403,'ORIGIN_INVALID');
   const tenantId=req.vspSession.tenantId;
   const owner=req.vspSession.tenants.some(t=>String(t.id)===tenantId&&t.role==='owner');
   if(!owner)return fail(res,403,'OWNER_CONFIRMATION_REQUIRED');
   const {action,capacity,coupon}=req.body||{};
   if(![1,3,5,8,10].includes(capacity)||!['status','checkout','redeem','cancel'].includes(action))
    return fail(res,400,'INVALID_PLAN');
   if(action==='redeem'&&(typeof coupon!=='string'||coupon.length>64))return fail(res,400,'COUPON_UNAVAILABLE');
   try{
    const result=await subscriptions.subscribe(app.locals.vspQaPool,tenantId,{action,capacity,coupon});
    if(!result.ok)return fail(res,result.status,result.code);
    return res.json(result);
   }catch{return fail(res,503,'SUBSCRIPTION_UNAVAILABLE')}
  });
  app.get(route+'/context',authenticate,access,load,(req,res)=>res.set('Cache-Control','no-store').json(req.cp16.context));
  app.post(route+'/select',authenticate,access,load,async(req,res)=>{
   const {context,tenant,tenantId}=req.cp16;
   const selected=validateSelection(context,tenant,req.body);
   if(selected.error)return fail(res,409,selected.error);
   const r=await call('comunity',{operation:'meta_select',session:parse(req).session,tenantId,...selected});
   if(r.status!==200||!r.data?.ok)return fail(res,[400,403,409].includes(r.status)?r.status:503,r.data?.code||'SELECTION_FAILED');
   return res.json({ok:true});
  });
  // Meta shares a single grant across channels. Local disconnection never revokes a sibling.
  app.post(route+'/meta-link',authenticate,access,load,async(req,res)=>{
   const {context,tenant,tenantId}=req.cp16,{platform,accountId,connected,confirm}=req.body;
   const a=context.networks.find(n=>n.platform===platform)?.accounts.find(a=>a.accountId===accountId);
   if(tenant.role!=='owner'||!['facebook','instagram'].includes(platform)||!a||typeof connected!=='boolean'||confirm!==true)return fail(res,403,'OWNER_CONFIRMATION_REQUIRED');
   try{
    await app.locals.vspQaPool.query(connected?'DELETE FROM vsp_cp16_disabled_channels WHERE tenant_id=$1 AND account_key=$2':
     'INSERT INTO vsp_cp16_disabled_channels(tenant_id,account_key) VALUES($1,$2) ON CONFLICT DO NOTHING',[tenantId,keyOf(req.body)]);
    return res.json({ok:true,providerRevoked:false});
   }catch{return fail(res,503,'CONNECTION_CHANGE_FAILED')}
  });
  function active(req,res,next){
   const {context}=req.cp16;
   const business=context.options.find(x=>x.key===req.get('x-cp-business')&&x.managed);
   if(!business||!business.brandId||!context.canManage||!context.limit||
    (context.limit!=='unlimited'&&context.occupied>context.limit))return fail(res,403,'BUSINESS_NOT_AUTHORIZED');
   req.cp16.business=business;next();
  }
  return {route,guard:[authenticate,access,load,active]};
 }
 module.exports={businessContext,validateSelection,mount};

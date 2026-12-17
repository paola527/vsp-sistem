'use strict';
// Both identifiers come from Floot's authenticated overview, never the request body.
function eligible(session,tenantId,env=process.env){
 if(!session||session.source!=='comunity'||session.roleAuthority!=='floot')return false;
 const tenant=session.tenants?.find(t=>String(t.id)===String(tenantId));
 if(!tenant||tenant.role!=='owner'||!/^\d+$/.test(session.viewerId||'')||!/^\d+$/.test(String(tenant.id)))return false;
 return env.VSP_FRUTA_OWNER_SCOPE===session.viewerId+':'+tenant.id;
}
function canGenerate(req){
 const scope=req.flyer;
 return !!(scope.businessKey&&scope.brandId&&scope.tenantId===req.cp16.tenantId&&
  (require('../admin-providers').allowed(req.vspSession)||eligible(req.vspSession,scope.tenantId)));
}
module.exports={eligible,canGenerate};

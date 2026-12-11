'use strict';
// Resolve only from authenticated membership and existing page ownership.
// Never choose a business by array order or by a matching name.
function resolveMetaDestination(tenants,pages){
  if(!Array.isArray(tenants)||!Array.isArray(pages))return null;
  const ids=new Set(pages.map(p=>String(p.id)));
  const candidates=[];
  const matched=new Set();
  let foreignMatch=false;
  for(const t of tenants){
    const allowed=['owner','admin'].includes(t.role);
    const brands=Array.isArray(t.brands)?t.brands:[];
    const owned=Array.isArray(t.pages)?t.pages:[];
    for(const p of owned)if(ids.has(String(p.fbPageId))){
      if(!allowed||!brands.some(b=>String(b.id)===String(p.brandId)))foreignMatch=true;
      else matched.add(String(t.id)+':'+String(p.brandId));
    }
    if(allowed)for(const b of brands){
      if(/^[1-9]\d{0,18}$/.test(String(t.id))&&/^[1-9]\d{0,18}$/.test(String(b.id)))
        candidates.push({tenantId:String(t.id),brandId:String(b.id)});
    }
  }
  if(foreignMatch||matched.size>1)return null;
  if(matched.size===1){
    // A match proves ownership only of previously assigned pages. Do not
    // infer the destination of other pages when multiple destinations exist.
    const selected=candidates.find(c=>matched.has(c.tenantId+':'+c.brandId));
    const allKnown=pages.every(p=>tenants.some(t=>String(t.id)===selected?.tenantId&&t.pages?.some(q=>String(q.fbPageId)===String(p.id)&&String(q.brandId)===selected.brandId)));
    return selected&&(candidates.length===1||allKnown)?selected:null;
  }
  return candidates.length===1?candidates[0]:null;
}
module.exports={resolveMetaDestination};

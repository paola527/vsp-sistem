'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validate,mount}=require('./stage-publication-immediate');
const business={brandId:'2',key:'facebook:3',accounts:[{platform:'facebook',accountId:'3',validity:'identity_verified'},{platform:'instagram',accountId:'4',validity:'disconnected'},{platform:'tiktok',accountId:'5',validity:'identity_verified'}]};
const body={mediaId:'7',text:'Oferta',type:'post',targets:['facebook:3'],consent:true};
test('PI validates explicit consent, exact linked destination and TikTok privacy',()=>{
 assert.equal(validate(body,business),null);
 assert.equal(validate({...body,consent:false},business),'INVALID_PUBLICATION');
 assert.equal(validate({...body,targets:['facebook:3','facebook:3']},business),'INVALID_PUBLICATION');
 assert.equal(validate({...body,targets:['instagram:4']},business),'CHANNEL_REQUIRED');
 assert.equal(validate({...body,targets:['facebook:9']},business),'CHANNEL_REQUIRED');
 assert.equal(validate({...body,targets:['tiktok:5']},business),'TIKTOK_SANDBOX_PRIVACY_REQUIRED');
 assert.equal(validate({...body,targets:['tiktok:5'],privacy:'SELF_ONLY'},business),null);
});
test('PI preflight reuses authoritative gallery and cannot report a send',async()=>{
 let handler,called;
 mount({app:{post:(route,...args)=>{assert.equal(route,'/cp16/publication-immediate/check');handler=args.at(-1)}},cp16:{route:'/cp16',guard:[]},parse:()=>({session:'session'}),call:async(_,p)=>{called=p;return {status:200,data:{ok:true,item:{id:'7',type:'image'}}}},stageFail:(_,status,code)=>({status,code})});
 const req={body,cp16:{tenantId:'1',business}},res={set:()=>res,json:x=>x};
 const result=await handler(req,res);
 assert.equal(called.operation,'cp16_source');assert.equal(called.businessKey,business.key);assert.equal(called.tenantId,'1');
 assert.equal(result.published,false);assert.equal(result.dispatchEnabled,false);
 assert.equal((await handler({...req,body:{...body,type:'reel'}},res)).code,'MEDIA_FORMAT_INVALID');
});
test('PI immediate composer has no calendar time or enabled send; schedule remains separate',async()=>{
 const {pautar}=await import('./cp16/pautar.mjs');
 const s={intent:'publish',active:{brandId:'2'},items:[{id:'7',name:'Flyer',type:'image'}],item:{id:'7'},accounts:[{platform:'facebook',accountId:'3',name:'Página'}]};
 const html=pautar(s);
 assert.match(html,/Revisar publicación inmediata/);
 assert.match(html,/data-action="pa-send-immediate" disabled/);
 assert.doesNotMatch(html,/data-pfield="date"|data-pfield="hour"|Guardar programación/);
 assert.equal(s.pauta.mediaId,'7');assert.deepEqual(s.pauta.targets,[]);
 s.intent='schedule';assert.match(pautar(s),/Guardar programación/);
});

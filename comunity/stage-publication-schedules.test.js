'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {validate,mediaCompatible}=require('./stage-publication-schedules');
test('PP schedule requires future exact timezone and verified business destination',async()=>{
 const {scheduledInstant}=await import('./cp16/pautar.mjs');
 const time=scheduledInstant('2030-05-20','8','41','PM','America/Merida');
 assert.equal(time.scheduledAt,'2030-05-21T02:41:00.000Z');
 const b={requestId:randomUUID(),mediaId:'5',text:'Demo',targets:['tiktok:one'],type:'post',frequency:'weekly',zone:'America/Merida',...time};
 const business={accounts:[{platform:'tiktok',accountId:'one',validity:'identity_verified'}]};
 assert.equal(validate(b,business,0),null);
 assert.equal(validate({...b,targets:['tiktok:other']},business,0),'CHANNEL_REQUIRED');
 assert.equal(validate({...b,targets:['tiktok:one','tiktok:one']},business,0),'INVALID_SCHEDULE');
 assert.equal(validate({...b,scheduledAt:'2030-05-21T03:41:00.000Z'},business,0),'INVALID_SCHEDULE_TIME');
 assert.equal(validate(b,business,Date.parse(time.scheduledAt)),'INVALID_SCHEDULE_TIME');
 assert.equal(mediaCompatible({id:'5',type:'image'},b),true);
 assert.equal(mediaCompatible({id:'5',type:'image'},{...b,type:'reel'}),false);
 assert.equal(mediaCompatible({id:'5',type:'image'},{...b,targets:['youtube:one']}),false);
 assert.equal(mediaCompatible({id:'6',type:'image'},b),false);
});
test('PP schedule interface exposes saving only for scoped active business and labels dispatch blocked',async()=>{
 const {pautar}=await import('./cp16/pautar.mjs');
 const s={items:[],accounts:[],active:{brandId:'1'},intent:'schedule'};
 const html=pautar(s);
 assert.match(html,/data-action="pa-save-schedule" >Guardar programación/);
 assert.match(html,/envío automático aún no está autorizado/);
 s.pauta.publicationRows=[{id:randomUUID(),title:'Demo',localTime:'2030-05-20T20:41',zone:'America/Merida',status:'blocked_provider'}];
 assert.match(pautar(s),/data-pcancel=/);assert.match(pautar(s),/Envío bloqueado/);
});

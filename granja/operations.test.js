'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const O=require('./operations');
const base64=b=>Buffer.from(b).toString('base64');
test('calendario: fecha local exacta de Mérida, mes y año bisiesto',()=>{
  assert.equal(O.localInstant('2027-01-01','09:30'),'2027-01-01T15:30:00.000Z');
  assert.deepEqual(O.localParts('2027-01-02T05:45:00Z'),{date:'2027-01-01',time:'23:45'});
  assert.deepEqual(O.monthBounds('2027-01'),['2027-01-01T06:00:00.000Z','2027-02-01T06:00:00.000Z']);
  assert.equal(O.localInstant('2028-02-29','12:00'),'2028-02-29T18:00:00.000Z');
  for(const [d,t] of [['2027-02-29','09:00'],['2027-02-31','09:00'],['2027-01-01','24:00'],['2027-13-01','09:00'],['2027-01-01','09:60']])assert.throws(()=>O.localInstant(d,t),/FECHA_HORA_INVALIDA/);
  assert.throws(()=>O.actionFields({botId:'bot',action:'publicar',instructions:'Test',date:'2025-01-01',time:'07:00'},Date.parse('2026-01-01')),/FECHA_PASADA/);
  assert.throws(()=>O.actionFields({botId:'bot',action:'enviar_sin_permiso',instructions:'Test',date:'2027-01-01',time:'07:00'},0),/ACCION_INVALIDA/);
});
test('archivos: cuatro categorías, validación formato y límites',()=>{
  const f=O.filesOf([
    {name:'foto.png',base64:base64([137,80,78,71,13,10,26,10,0])},
    {name:'doc.pdf',base64:base64('%PDF-1.4\nprueba')},
    {name:'voz.wav',base64:base64('RIFF0000WAVEtest')},
    {name:'video.mp4',base64:base64('0000ftypmp42test')}
  ]);
  assert.deepEqual(f.map(x=>x.kind),['foto','documento','voz','video']);
  assert.throws(()=>O.filesOf([{name:'script.html',base64:base64('<html>')}]),/ARCHIVO_TIPO_INVALIDO/);
  assert.throws(()=>O.filesOf([{name:'imagen.png',base64:base64('no es una imagen')}]),/ARCHIVO_TIPO_INVALIDO/);
  assert.throws(()=>O.filesOf([{name:'../a.txt',base64:base64('abc')}]),/ARCHIVO_INVALIDO/);
  assert.throws(()=>O.filesOf([{name:'a.txt',base64:'not base64'}]),/ARCHIVO_LIMITE/);
  assert.throws(()=>O.filesOf(Array(6).fill({name:'a.txt',base64:base64('abc')})),/ARCHIVO_LIMITE/);
  assert.throws(()=>O.filesOf([{name:'big.txt',base64:Buffer.alloc(O.MAX_FILE+1,97).toString('base64')}]),/ARCHIVO/);
});

test('calendario multipágina: límite, destinatarios únicos, orden y solicitud idempotente',()=>{
  const ids=Array.from({length:21},()=>require('node:crypto').randomUUID());
  const payload={botId:ids[0],botIds:ids.slice(0,20),action:'publicar',instructions:'Una sola acción',date:'2027-12-31',time:'13:00',requestId:require('node:crypto').randomUUID()};
  assert.deepEqual(O.actionFields(payload,0).botIds,ids.slice(0,20));
  assert.equal(O.actionFields(payload,0).requestId,payload.requestId);
  assert.throws(()=>O.actionFields({...payload,botIds:ids},0),/PAGINAS_INVALIDAS/);
  assert.throws(()=>O.actionFields({...payload,botIds:[ids[0],ids[0].toUpperCase()]},0),/PAGINA_DUPLICADA/);
  assert.throws(()=>O.actionFields({...payload,botIds:[ids[1]]},0),/PAGINAS_INVALIDAS/);
});

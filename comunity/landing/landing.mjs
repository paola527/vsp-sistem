import {paint} from '/cp-ui-16/globe.mjs';
import {logo,networks} from '/cp-ui-16/ui.mjs';
import {request} from '/cp-ui-16/session.mjs';
const $=id=>document.getElementById(id);
$('orbit').innerHTML=networks.map(n=>'<i>'+logo(n,26)+'</i>').join('');
paint(document.querySelector('canvas'));
const valid=n=>[1,3,5,8,10].includes(n);
const currency=new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});
function estimate(){
 const a=$('current'),b=$('future');
 const x=a.valueAsNumber,y=b.valueAsNumber;
 $('savings').textContent=a.value&&b.value&&Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0?(x>=y?'Ahorro estimado: '+currency.format(x-y):'Costo adicional estimado: '+currency.format(y-x))+' / mes':'Ingresa ambos importes válidos.';
}
$('current').addEventListener('input',estimate);$('future').addEventListener('input',estimate);
let capacity=null,tenantId=null,busy=false;
const message=t=>$('status').textContent=t;
function select(n){if(!valid(n))return;capacity=n;$('chosen').textContent='COMUNITY V'+n;$('registration').hidden=false;}
$('plan').addEventListener('submit',e=>{e.preventDefault();if(busy||tenantId)return;select(Number(new FormData(e.currentTarget).get('capacity')));$('registration').scrollIntoView({block:'start'});$('register').querySelector('input').focus({preventScroll:true});});
async function save(){
 if(!valid(capacity)||!tenantId)throw Error('Selecciona un plan y registra tu cuenta.');
 const path='tenants/'+encodeURIComponent(tenantId)+'/cp16/plan-request';
 await request(path,'POST',{capacity});
 const data=await request(path);
 if(data.requestedCapacity!==capacity||data.grantsCapacity!==false||data.charges!==false)throw Error('No se confirmó la solicitud.');
 $('retry').hidden=true;message('Solicitud COMUNITY V'+capacity+' confirmada por el servidor. Pago y activación pendientes.');
}
async function run(fn){if(busy)return;busy=true;$('plan').querySelector('fieldset').disabled=true;$('register').querySelector('button').disabled=true;$('retry').disabled=true;try{await fn()}catch(e){message(e.message);$('retry').hidden=!tenantId;}finally{busy=false;$('plan').querySelector('fieldset').disabled=!!tenantId;$('register').querySelector('button').disabled=!!tenantId;$('retry').disabled=false;}}
$('register').addEventListener('submit',e=>{e.preventDefault();const form=e.currentTarget;run(async()=>{if(!valid(capacity)||tenantId)return;const f=new FormData(form);const data=await request('register','POST',{name:String(f.get('name')).trim(),email:String(f.get('email')).trim(),password:f.get('password')});if(!/^[1-9]\d*$/.test(String(data.tenantId)))throw Error('El registro no confirmó el negocio.');tenantId=String(data.tenantId);form.reset();form.hidden=true;await save();});});
$('retry').addEventListener('click',()=>run(save));
// No browser flag or plan request can grant a paid subscription. Comenzar stays disabled until a server-side payment authority for these five plans exists.

import './visual.mjs';
import {plans} from '/cp-ui-16/prices.mjs';
import {request} from '/cp-ui-16/session.mjs';
const $=id=>document.getElementById(id),money=n=>'$'+n.toLocaleString('es-MX')+' MXN';
const query=new URLSearchParams(location.search);
let studioAccount=null;
let plan,id,busy=false,active=false,owners=[];
const show=(key,on=true)=>$(key).hidden=!on;
const message=m=>$('status').textContent=m;
const path=()=> 'tenants/'+id+'/cp16/';
for(const p of plans){
 const radio=document.querySelector('[name=capacity][value="'+p.capacity+'"]');
 radio.parentElement.querySelector('span').append(' · '+(p.capacity*2)+' flyers');
 radio.parentElement.insertAdjacentHTML('beforeend','<span class="price">$'+p.mxn.toLocaleString('es-MX')+'<small>MXN / mes</small></span>');
}
async function run(fn){
 if(busy)return;
 busy=true;$('registration').inert=true;$('plan').inert=true;
 show('retry',false);
 try{await fn()}catch(e){
  message(e.message);
  show('retry',!!id&&!active);show('session',e.status===401||e.status===409||!id);
 }finally{busy=false;$('registration').inert=false;$('plan').inert=false}
}
async function check(action='status'){
 const capacity=plan.capacity;
 const data=await request(path()+'subscription','POST',{action,capacity,...(action==='redeem'?{coupon:$('coupon').value.trim()}:{})});
 if(data.mode!=='test'||data.tenantId!==id||data.capacity!==capacity||data.amount!==plan.mxn*100)throw Error('No se confirmó el plan.');
 if(data.state==='different'){
  const bound=plans.find(p=>p.capacity===data.boundCapacity);
  if(!bound)throw Error('Revisa tu plan.');
  location.replace('/landing?cuenta='+id+'&capacity='+bound.capacity+'#registro');return;
 }
 if(data.checkoutUrl&&action==='checkout'&&new URL(data.checkoutUrl).origin==='https://checkout.stripe.com'){
  location.assign(data.checkoutUrl);return;
 }
 active=data.active===true&&data.state==='active';
 const free=active&&data.source==='coupon';
 $('step').textContent=active?'Plan activo':data.renewal?'Renovación':'Suscripción';
 $('amount').textContent=money(plan.mxn);
 $('total').textContent=money(free?0:plan.mxn);
 $('reduction').textContent='−'+money(plan.mxn);
 $('due').textContent=active?'Total confirmado':'Total de hoy';
 show('discount',free);show('summary');show('redeem',data.state==='ready'&&!data.renewal);
 show('pay',!active&&data.checkoutEnabled);show('cancel',data.state==='open');
 $('pay').textContent=(data.renewal?'Renovar por ':'Pagar ')+money(plan.mxn)+' · Prueba';
 $('start').disabled=!active;
 $('terms').textContent=active?'Vigente hasta el '+new Date(data.expires).toLocaleString('es-MX')+'. '+(free?'Sin cobro automático. Tu trabajo se conserva al vencer.':'Pago de prueba confirmado.'):
 'Solo pruebas. El cupón activa 15 días gratis sin tarjeta. El presupuesto publicitario se paga por separado.';
 message(active?(free?'Cupón aplicado · 15 días gratis':'Suscripción de prueba confirmada'):data.renewal?'Tu plan venció. Conservamos tu trabajo. Renueva para continuar.':data.state==='open'?'Pago pendiente. Puedes retomarlo o cancelarlo.':data.checkoutEnabled?'Revisa tu plan antes de continuar.':'Pago de prueba no disponible.');
 if(active){
  $('coupon').value='';
  if(studioAccount===id)$('start').textContent='Volver a mi diseño';
  frame.contentWindow?.postMessage({kind:'cp16-plan-active',tenantId:id},location.origin);
 }
}
async function save(){
 const capacity=plan.capacity,route='tenants/'+id+'/cp16/plan-request';
 await request(route,'POST',{capacity});
 const data=await request(route);
 if(data.requestedCapacity!==capacity||data.grantsCapacity!==false||data.charges!==false)throw Error('No se confirmó la solicitud.');
 history.replaceState(null,'','/landing?cuenta='+id+'&capacity='+capacity+'#registro');
 await check();
}
async function select(value){
 const owner=owners.find(t=>String(t.id)===value);
 if(!owner||!/^\d+$/.test(value))throw Error('Selecciona tu negocio.');
 id=value;$('tenant').textContent=owner.name;show('business',false);
 const saved=await request(path()+'plan-request');
 if(saved.requestedCapacity===plan.capacity)return check();
 show('business');message('Confirma la cuenta para guardar este plan.');
 $('business').elements.tenant.value=id;
}
async function begin(n){
 plan=plans.find(p=>p.capacity===n);if(!plan)return;
 $('start').textContent='Comenzar';id=null;active=false;$('start').disabled=true;$('coupon').value='';
 for(const k of ['business','signup','session','summary','retry'])show(k,false);
 $('step').textContent='Tu selección';
 $('chosen').textContent='COMUNITY V'+n+' · '+money(plan.mxn)+' al mes';
 $('login').href=$('session').href='/cp-ui-16?capacity='+n+'#acceso';
 show('registration');$('registration').scrollIntoView({block:'start'});
 message('Comprobando tu sesión…');
 try{owners=(await request('tenants')).tenants.filter(t=>t.role==='owner'&&/^\d+$/.test(t.id))}
 catch(e){if(e.status!==401)throw e;show('signup');message('Crea tu cuenta o ingresa para aplicar tu cupón.');return}
 if(!owners.length)throw Error('Ingresa como titular del negocio para suscribirte.');
 const picker=$('business').elements.tenant;
 picker.replaceChildren(new Option('Elige una cuenta',''),...owners.map(t=>new Option(t.name,t.id)));
 const target=studioAccount||query.get('cuenta');
 if(target&&!owners.some(t=>String(t.id)===target))throw Error('La cuenta seleccionada no pertenece a esta sesión. Vuelve al estudio.');
 if(target&&owners.some(t=>String(t.id)===target))return select(target);
 if(owners.length===1)return select(String(owners[0].id));
 show('business');message('Elige el negocio para este plan.');
}
$('business').onsubmit=e=>{e.preventDefault();run(async()=>{
 const value=$('business').elements.tenant.value;
 const owner=owners.find(t=>String(t.id)===value);if(!owner)return;
 id=value;$('tenant').textContent=owner.name;show('business',false);await save();
})};
$('register').onsubmit=e=>{
 e.preventDefault();const form=e.currentTarget,f=new FormData(form);
 run(async()=>{
  const data=await request('register','POST',{name:f.get('name').trim(),email:f.get('email').trim(),password:f.get('password')});
  if(!/^[1-9]\d*$/.test(data.tenantId))throw Error('Ingresa para confirmar tu cuenta.');
  id=String(data.tenantId);$('tenant').textContent=f.get('name').trim();form.reset();show('signup',false);frame.src='/?landing=1#studio';await save();
 });
};
$('redeem').onsubmit=e=>{e.preventDefault();run(()=>check('redeem'))};
$('pay').onclick=()=>run(()=>check('checkout'));
$('cancel').onclick=()=>run(()=>check('cancel'));
$('retry').onclick=()=>run(save);
$('start').onclick=()=>run(async()=>{
 if(!active)return;
 await check();if(!active)return;
 if(studioAccount===id){$('crear').scrollIntoView({block:'start'});return}
 sessionStorage.setItem('cp16-return',id);location.assign('/cp-ui-16#redes');
});
if(window===window.top){
 $('plan').onsubmit=e=>{e.preventDefault();run(()=>begin(Number(new FormData(e.currentTarget).get('capacity'))))};
 const n=Number(query.get('capacity'));
 if(plans.some(p=>p.capacity===n)){
  $('plan').elements.capacity.value=String(n);run(()=>begin(n));
 }
}

const frame=$('creative-frame');
window.addEventListener('message',event=>{
 if(event.origin!==location.origin||event.source!==frame.contentWindow)return;
 if(event.data?.kind==='cp16-choose-plan'&&!busy&&/^[1-9][0-9]{0,18}$/.test(event.data.tenantId)){
  studioAccount=String(event.data.tenantId);
  $('plan').reset();show('registration',false);
  $('planes').scrollIntoView({block:'start'});
  return;
 }
 if(event.data?.kind!=='cp16-studio')return;
 if(typeof event.data.signed==='boolean')$('studio-login').hidden=event.data.signed;
 const height=event.data.height;
 if(Number.isFinite(height)&&height>0)frame.style.height=Math.min(5000,height+12)+'px';
});

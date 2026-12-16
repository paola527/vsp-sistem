const messages={
  COUPON_UNAVAILABLE:'El cupón no es válido o ya fue utilizado.',
  PAYMENT_UNCONFIRMED:'Pago pendiente de confirmación. Vuelve a verificarlo.',
  PLAN_CHANGED:'El plan cambió. Revisa tu selección.',
  SUBSCRIPTION_UNAVAILABLE:'No se pudo confirmar la suscripción. Vuelve a intentarlo.',
  INSUFFICIENT_CREDITS:'Tu cuenta no tiene créditos suficientes.',
  EMAIL_ALREADY_REGISTERED:'Ese correo ya está registrado. Ingresa o recupera tu contraseña.',
  CODE_INVALID_OR_EXPIRED:'El código es incorrecto o ya venció.',
  TENANT_ONBOARDING_INCOMPLETE:'Ingresa para terminar de configurar tu negocio.',
  META_OAUTH_NOT_CONFIGURED:'La autorización de Meta no está habilitada.',
  DEFINITIVE_CONFIRMATION_REQUIRED:'Acepta la selección definitiva de tus páginas antes de continuar.',
  PLAN_PAGE_LIMIT:'Tu selección excede los negocios del plan.',
  PAGE_LIMIT_NOT_CONFIGURED:'Tu cuenta aún no tiene un cupo confirmado.',
  ACCOUNT_LINK_INVALID:'Pega el enlace completo de una cuenta de esta red, no una publicación ni un enlace abreviado.',
  ACCOUNT_LINK_MISMATCH:'La cuenta autorizada no corresponde al enlace solicitado. No se guardó ninguna vinculación nueva.',
  ACCOUNT_LINK_SCOPE_REQUIRED:'El proveedor todavía no ha autorizado el permiso para verificar el enlace del perfil.',
  PROVIDER_NOT_CONFIGURED:'La autorización del proveedor está pendiente.',
  AUTHORIZED_BRAND_REQUIRED:'Guarda primero la marca de tu negocio.'
 };
 export async function request(path,method='GET',body){
  if(!/^[a-zA-Z0-9_/-]+(?:\?[\w=&-]+)?$/.test(path))throw Error('Ruta no válida.');
  const res=await fetch('/api/comunity/'+path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(75000)});
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.ok){
   const fallback={400:'Revisa los datos del formulario.',401:path==='login'?'Correo o contraseña incorrectos.':'La sesión venció. Vuelve a ingresar.',403:'No tienes permiso para esta acción.',409:'No se pudo confirmar el cambio.',429:'Espera antes de volver a intentarlo.'};
   throw Object.assign(Error(messages[data.code]||fallback[res.status]||'No se pudo completar la operación. Inténtalo de nuevo.'),{status:res.status,code:data.code});
  }
  return data;
 }
 export async function submitAccess(s,form,open,go,notice){
  const data=new FormData(form),email=data.get('email').trim(),password=data.get('password');
  s.email=email;
  if(s.screen==='reset'){
   await request('password-reset/request','POST',{email});go('confirm');return;
  }
  if(s.screen==='confirm'){
   await request('password-reset/confirm','POST',{email,code:data.get('code'),newPassword:password});
   s.register=false;go('access');notice('Contraseña actualizada. Ingresa de nuevo.');return;
  }
  const register=data.has('new');
  await request(register?'register':'login','POST',{email,password,...(register?{name:data.get('name').trim()}:{})});
  form.reset();
  await open();
 }

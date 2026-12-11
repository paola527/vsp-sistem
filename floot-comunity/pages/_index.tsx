import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../components/Button";
import { Input } from "../components/Input";
import { Textarea } from "../components/Textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/Select";
import { useAuth } from "../helpers/useAuth";
import { getComunityOverview, type OverviewTenant } from "../endpoints/comunity/overview_GET.schema";
import { postComunityAction } from "../endpoints/comunity/action_POST.schema";
import { postComunityBridgeReadiness } from "../endpoints/comunity/bridge-readiness_POST.schema";
import { getComunityAdmin, type OutputType as AdminOverview } from "../endpoints/comunity/admin_GET.schema";
import { getComunitySafety, type SafetyStatus } from "../endpoints/comunity/safety_GET.schema";
import { ArrowRight, Building2, CalendarDays, Copy, Facebook, LayoutGrid, MessageCircle, Megaphone, Plus, ShieldCheck, Sparkles, Wallet, Shield } from "lucide-react";
import styles from "./_index.module.css";

const tabs=[
  {id:"negocios",label:"Mis negocios",icon:Building2},
  {id:"marcas",label:"Marcas y páginas",icon:Facebook},
  {id:"creaciones",label:"Creaciones",icon:Sparkles},
  {id:"agentes",label:"Agentes IA",icon:MessageCircle},
  {id:"campanas",label:"Publicidad",icon:Megaphone},
  {id:"calendario",label:"Calendario",icon:CalendarDays},
  {id:"creditos",label:"Planes y créditos",icon:Wallet},
  {id:"admin",label:"Súper Admin",icon:Shield}
] as const;
import {ComunityStripeTest} from "../components/ComunityStripeTest";
import {ComunityMetaPages} from "../components/ComunityMetaPages";
import {ComunityCalendar} from "../components/ComunityCalendar";
type Tab=typeof tabs[number]["id"];
export default function Home(){
 const {authState}=useAuth();
 return <Workspace key={authState.type==="authenticated"?String(authState.user.id):authState.type}/>;
}
function Workspace(){
 const {authState,logout}=useAuth();
 const [tab,setTab]=useState<Tab>("negocios");
 const [tenants,setTenants]=useState<OverviewTenant[]>([]);
 const [tenantId,setTenantId]=useState("");
 const [brandId,setBrandId]=useState("");
 const [name,setName]=useState("");
 const [idea,setIdea]=useState("");
 const [caption,setCaption]=useState("");
 const [pageId,setPageId]=useState("");
 const [profile,setProfile]=useState("");
 const [catalog,setCatalog]=useState("");
 const [faq,setFaq]=useState("");
 const [whatsapp,setWhatsapp]=useState("");
 const [tone,setTone]=useState("amable y directo");
 const scopeRef=useRef("");
 scopeRef.current=tenantId+"/"+pageId;
 const [loadedAgent,setLoadedAgent]=useState("");
 const [dailyLimit,setDailyLimit]=useState(150);
 useEffect(()=>{
   const stop=new AbortController();
   setLoadedAgent("");setProfile("");setCatalog("");setFaq("");setWhatsapp("");setTone("amable y directo");setDailyLimit(150);setSampleMessage("");setSimulationReply("");
   if(tenantId&&pageId){
     const q=new URLSearchParams({tenantId,pageId});
     void fetch("/_api/comunity/agent-config?"+q,{signal:stop.signal}).then(async response=>{
       const data=await response.json();
       if(!response.ok)throw Error(data.error||"No se pudo cargar la capacitación");
       if(stop.signal.aborted)return;
       const a=data.agent;
       setProfile(a?.businessProfile??"");setCatalog(a?.catalogAndPrices??"");setFaq(a?.faqAndRules??"");
       setWhatsapp(a?.whatsappHandoff??"");setTone(a?.tone??"amable y directo");setDailyLimit(a?.dailyReplyLimit??150);
       setLoadedAgent(tenantId+"/"+pageId);
     }).catch(e=>{if(!stop.signal.aborted)setError(e.message)});
   }
   return ()=>stop.abort();
 },[tenantId,pageId]);
 const [sampleMessage,setSampleMessage]=useState("");
 const [simulationReply,setSimulationReply]=useState("");
 const [bridgeStatus,setBridgeStatus]=useState("");
 const [safety,setSafety]=useState<SafetyStatus|null>(null);
 const [safetyError,setSafetyError]=useState("");
 const [campaignName,setCampaignName]=useState("");
 const campaignRequest=useRef(new Map<string,string>());
 const calendarRequests=useRef(new Map<string,string>());
 const [campaignBudget,setCampaignBudget]=useState("100");
 const [adminData,setAdminData]=useState<AdminOverview|null>(null);
 const [adminLoading,setAdminLoading]=useState(false);
 const [adminError,setAdminError]=useState("");
 const [loading,setLoading]=useState(false);
 const [busy,setBusy]=useState(false);
 const operationLock=useRef(false);
 const refreshRevision=useRef(0);
 const mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;refreshRevision.current++}},[]);
 const acquire=()=>{if(operationLock.current)return false;operationLock.current=true;setBusy(true);return true};
 const release=()=>{operationLock.current=false;if(mounted.current)setBusy(false)};
 const selectTenant=(id:string)=>{if(operationLock.current||id===tenantId)return;setTenantId(id);setBrandId("");setPageId("");setName("");setIdea("");setCaption("");setCampaignName("");setCampaignBudget("100");setSimulationReply("");setLoadedAgent("");setProfile("");setCatalog("");setFaq("");setWhatsapp("");setTone("amable y directo");setDailyLimit(150);setSampleMessage("");setError("");setNotice("")};
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const refresh=useCallback(async()=>{
  const revision=++refreshRevision.current;
  const current=()=>mounted.current&&revision===refreshRevision.current;
  setLoading(true);setError("");
  try{const d=await getComunityOverview();if(current()){setTenants(d.tenants);setTenantId(old=>d.tenants.some(t=>t.id===old)?old:d.tenants[0]?.id||"");}}
  catch(e){if(current())setError(e instanceof Error?e.message:"Error de conexión")}
  finally{if(current())setLoading(false)}
 },[]);
 useEffect(()=>{if(authState.type==="authenticated")void refresh()},[authState.type,refresh]);
 const tenant=tenants.find(t=>t.id===tenantId);
 const activeBrand=tenant?.brands.find(b=>b.id===brandId)??tenant?.brands[0];
 const run=async(action:()=>Promise<unknown>,message:string)=>{
  if(!acquire())return;setError("");setNotice("");
  try{await action();setNotice(message);setName("");setIdea("");setCaption("");await refresh()}
  catch(e){setError(e instanceof Error?e.message:"No se pudo completar la operación")}
  finally{release()}
 };
 const simulate=async()=>{
  if(!tenant||!pageId||!sampleMessage.trim())return;
  const scope=tenant.id+"/"+pageId;
  if(!acquire())return;setError("");setSimulationReply("");
  try{const response=await postComunityAction({action:"simulate_agent",tenantId:tenant.id,pageId,message:sampleMessage.trim()});if(scopeRef.current===scope)setSimulationReply(response.reply||"Sin respuesta");}
  catch(e){setError(e instanceof Error?e.message:"No se pudo simular")}
  finally{release()}
 };
 const checkBridge=async()=>{
  if(!acquire())return;setError("");setBridgeStatus("");
  try{const result=await postComunityBridgeReadiness();setBridgeStatus(result.authenticated?"Puente HTTPS autenticado · Bóveda: "+(result.vaultReachable?"accesible":"no verificada")+" · Meta: "+(result.metaConfigured?"configurado":"pendiente"):"Identidad del puente sin verificar");}
  catch(e){setBridgeStatus("Conexión pendiente: "+(e instanceof Error?e.message:"Error de puente"))}
  finally{release()}
 };
 const loadAdmin=async()=>{
  setAdminLoading(true);setAdminError("");setAdminData(null);
  try{setAdminData(await getComunityAdmin())}
  catch(e){setAdminError(e instanceof Error?e.message:"No se pudo verificar la autorización administrativa")}
  finally{setAdminLoading(false)}
 };
 const checkSafety=async()=>{
  if(!acquire())return;setSafetyError("");
  try{setSafety(await getComunitySafety())}
  catch(e){setSafetyError(e instanceof Error?e.message:"No se pudo verificar seguridad")}
  finally{release()}
 };
 useEffect(()=>{if(authState.type==="authenticated"&&authState.user.role==="admin"&&tab==="admin")void loadAdmin()},[authState.type,authState.type==="authenticated"?authState.user.role:"",tab]);
 if(authState.type!=="authenticated")return <main className={styles.welcome}><div className={styles.welcomeCard}><div className={styles.logo}><LayoutGrid size={28}/> VSP SISTEM</div><h1>Tu negocio, tus redes, en un solo lugar.</h1><p>Regístrate para acceder a Comunity VSP. Crea marcas, organiza promociones y prepara la atención de tus páginas.</p><div className={styles.welcomeActions}><Link to="/register" className={styles.primaryLink}>Crear mi cuenta <ArrowRight size={18}/></Link><Link to="/login" className={styles.secondaryLink}>Ya tengo cuenta · Iniciar sesión</Link></div><small>Las campañas, publicaciones y respuestas automáticas permanecen desactivadas hasta su conexión y autorización verificadas.</small></div></main>;
 return <main className={styles.shell}>
  <header className={styles.header}><div className={styles.headerInner}><div className={styles.logo}><LayoutGrid size={24}/> <span>VSP <strong>SISTEM</strong></span></div><div className={styles.headerRight}><span className={styles.subhead}>COMUNITY VSP · ENTORNO DE PRUEBAS</span><Button variant="outline" size="sm" disabled={busy} onClick={()=>{if(!operationLock.current)void logout()}}>Salir</Button></div></div></header>
  <div className={styles.container}>
   <div className={styles.heading}><div><div className={styles.eyebrow}>CENTRO DE OPERACIONES</div><h1>Administra tu comunidad</h1><p>Negocios, marcas, contenido y atención, desde un mismo panel.</p></div><Button variant="outline" onClick={()=>{if(!operationLock.current)void refresh()}} disabled={loading||busy}>Actualizar datos</Button></div>
   <div className={styles.metrics}><div><span>Negocios</span><strong>{tenants.length}</strong></div><div><span>Marcas</span><strong>{tenants.reduce((n,t)=>n+t.brands.length,0)}</strong></div><div><span>Creaciones</span><strong>{tenants.reduce((n,t)=>n+t.creations.length,0)}</strong></div><div><span>Créditos disponibles</span><strong>{tenants.reduce((n,t)=>n+t.credits,0)}</strong></div></div>
   <nav className={styles.tabs} aria-label="Módulos Comunity VSP">{tabs.filter(t=>t.id!=="admin"||authState.user.role==="admin").map(t=><button key={t.id} className={tab===t.id?styles.selected:""} disabled={busy} onClick={()=>{if(operationLock.current)return;setTab(t.id);setError("");setNotice("")}}><t.icon size={17}/>{t.label}</button>)}</nav>
   {notice&&<div role="status" className={styles.notice}>{notice}</div>}
   {error&&<div role="alert" className={styles.error}>{error}</div>}
   {loading&&<div className={styles.notice}>Actualizando información…</div>}
   {tenants.length>0&&<div className={styles.tenantPicker}><label htmlFor="tenant-selector">Negocio activo</label><Select value={tenantId} disabled={busy||loading} onValueChange={selectTenant}><SelectTrigger id="tenant-selector"><SelectValue placeholder="Elige un negocio"/></SelectTrigger><SelectContent>{tenants.map(t=><SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent></Select></div>}
   <section className={styles.panel}>
    {tab==="negocios"&&<><div className={styles.panelHeading}><h2>Mis negocios</h2><p>Empieza registrando un negocio. Tendrás un área independiente para cada uno.</p></div><div className={styles.twoCols}><div className={styles.card}><h3>Registrar negocio</h3><label>Nombre de tu negocio</label><Input value={name} maxLength={140} placeholder="Ej. Mi tienda" onChange={e=>setName(e.target.value)}/><Button disabled={busy||name.trim().length<2} onClick={()=>void run(()=>postComunityAction({action:"create_tenant",name:name.trim()}),"Negocio creado correctamente")}><Plus size={16}/> Crear negocio</Button></div><div className={styles.card}><h3>Negocios registrados</h3>{tenants.length?tenants.map(t=><button className={styles.listAction} key={t.id} disabled={busy||loading} onClick={()=>{if(operationLock.current)return;selectTenant(t.id);setTab("marcas")}}><Building2 size={18}/><span>{t.name}<small>{t.brands.length} marca(s) · {t.role}</small></span><ArrowRight size={17}/></button>):<p>Aún no hay negocios. Registra el primero para comenzar.</p>}</div></div></>}
    {tab==="marcas"&&<><div className={styles.panelHeading}><h2>Marcas y páginas</h2><p>Organiza cada marca; conectar Facebook requiere autorización oficial de Meta.</p></div>{tenant?<div className={styles.twoCols}><div className={styles.card}><h3>Agregar una marca</h3><p>Plan: hasta {tenant.maxBrands} marca(s).</p><Input value={name} maxLength={140} placeholder="Nombre de la marca" onChange={e=>setName(e.target.value)}/><Button disabled={busy||name.trim().length<2||tenant.brands.length>=tenant.maxBrands} onClick={()=>void run(()=>postComunityAction({action:"create_brand",tenantId:tenant.id,name:name.trim()}),"Marca registrada")}><Plus size={16}/> Guardar marca</Button></div><div className={styles.card}><h3>Marcas y páginas asociadas</h3>{tenant.brands.map(b=><div className={styles.listItem} key={b.id}><strong>{b.name}</strong><small>{tenant.pages.filter(p=>p.brandId===b.id).length} página(s) conectada(s)</small></div>)}{!tenant.brands.length&&<p>Agrega tu primera marca.</p>}<ComunityMetaPages key={tenant.id} tenantId={tenant.id} brands={tenant.brands} onSaved={refresh}/></div></div>:<p>Primero registra un negocio en la pestaña Mis negocios.</p>}</>}
    {tab==="creaciones"&&<><div className={styles.panelHeading}><h2>Creaciones y promociones</h2><p>Crea borradores y clona piezas existentes sin utilizar créditos de IA.</p></div>{tenant&&tenant.brands.length?<div className={styles.twoCols}><div className={styles.card}><h3>Nueva promoción</h3><a href="https://paola527.github.io/vsp-sistem/?v=8#studio" target="_blank" rel="noopener noreferrer">Abrir el creador de flyers de VSP</a><label>Marca</label><Select value={activeBrand?.id||""} disabled={busy} onValueChange={v=>{if(!operationLock.current)setBrandId(v)}}><SelectTrigger><SelectValue placeholder="Selecciona marca"/></SelectTrigger><SelectContent>{tenant.brands.map(b=><SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent></Select><label>Idea de la promoción</label><Textarea value={idea} placeholder="Describe lo que vas a promocionar" onChange={e=>setIdea(e.target.value)}/><label>Texto para redes (opcional)</label><Textarea value={caption} placeholder="Mensaje del anuncio" onChange={e=>setCaption(e.target.value)}/><Button disabled={busy||idea.trim().length<3||!activeBrand} onClick={()=>void run(()=>postComunityAction({action:"create_draft",tenantId:tenant.id,brandId:activeBrand!.id,idea:idea.trim(),caption:caption.trim()}),"Borrador guardado sin gasto de IA")}>Guardar borrador</Button></div><div className={styles.card}><h3>Biblioteca</h3>{tenant.creations.map(c=><div className={styles.creation} key={c.id}><strong>{c.idea}</strong><p>{c.fbCaption}</p><div className={styles.creationFoot}><small>{c.fbStatus}</small><Button variant="outline" size="sm" disabled={busy} onClick={()=>void run(()=>postComunityAction({action:"clone_creation",tenantId:tenant.id,creationId:c.id}),"Pieza clonada con 0 créditos consumidos")}><Copy size={15}/> Clonar</Button></div></div>)}{!tenant.creations.length&&<p>Tu biblioteca está vacía.</p>}</div></div>:<p>Registra primero un negocio y una marca.</p>}</>}
    {tab==="agentes"&&<><div className={styles.panelHeading}><h2>Agentes por página</h2><p>Prepara su catálogo y sus respuestas. La activación automática sigue bloqueada por seguridad.</p></div>{tenant?<div className={styles.card}><label>Página conectada</label><Select value={pageId} disabled={busy} onValueChange={v=>{if(operationLock.current)return;setLoadedAgent("");setPageId(v);setSimulationReply("")}}><SelectTrigger><SelectValue placeholder={tenant.pages.length?"Selecciona página":"No hay páginas Meta conectadas"}/></SelectTrigger><SelectContent>{tenant.pages.map(p=><SelectItem key={p.fbPageId} value={p.fbPageId}>{p.pageName||p.fbPageId}</SelectItem>)}</SelectContent></Select><fieldset disabled={busy||!pageId||loadedAgent!==tenantId+"/"+pageId}><div className={styles.twoCols}><div><label>Perfil, horarios y ubicación</label><Textarea value={profile} onChange={e=>setProfile(e.target.value)} placeholder="Información verificada del negocio"/><label>Catálogo, promociones y precios</label><Textarea value={catalog} onChange={e=>setCatalog(e.target.value)} placeholder="Productos y precios actualizados"/><label>WhatsApp para atención humana</label><Input value={whatsapp} onChange={e=>setWhatsapp(e.target.value)} placeholder="Contacto comercial"/></div><div><label>Preguntas frecuentes y reglas</label><Textarea value={faq} onChange={e=>setFaq(e.target.value)} placeholder="Cambios, devoluciones, horarios…"/><label>Tono de respuesta</label><Input value={tone} onChange={e=>setTone(e.target.value)}/><label>Límite diario de respuestas <Input type="number" min={0} max={1000} value={dailyLimit} onChange={e=>setDailyLimit(Number(e.target.value))}/></label><div className={styles.note}><ShieldCheck size={17}/> Las respuestas automáticas NO están activadas; no se responderá a clientes reales desde aquí.</div></div></div><Button disabled={busy||!pageId} onClick={()=>void run(()=>postComunityAction({action:"save_agent",tenantId:tenant.id,pageId,businessProfile:profile,catalogAndPrices:catalog,faqAndRules:faq,whatsappHandoff:whatsapp,tone,dailyReplyLimit:dailyLimit}),"Capacitación guardada; respuestas desactivadas")}>Guardar capacitación</Button></fieldset><div className={styles.card}><h3>Simulador seguro · sin envíos</h3><p>Utiliza exclusivamente la capacitación guardada de una página autorizada. No consume créditos ni envía mensajes a Meta.</p><label>Mensaje del cliente de prueba</label><Textarea value={sampleMessage} onChange={e=>setSampleMessage(e.target.value)} placeholder="¿Qué precio tiene el producto?"/><Button variant="outline" disabled={busy||!pageId||loadedAgent!==tenantId+"/"+pageId||!sampleMessage.trim()} onClick={()=>void simulate()}>Simular respuesta</Button>{simulationReply&&<div className={styles.note} role="status" style={{whiteSpace:"pre-wrap"}}>{simulationReply}</div>}</div></div>:<p>Registra primero tu negocio.</p>}</>}
    {tab==="campanas"&&<><div className={styles.panelHeading}><h2>Publicidad Meta</h2><p>Propuestas locales PAUSED: sin crear anuncios en Meta ni gastar presupuesto.</p></div><div className={styles.twoCols}><div className={styles.card}><div className={styles.note}><ShieldCheck size={20}/> Las propuestas siempre se guardan inactivas. No hay envíos ni cargos.</div>{!tenant ? <div className={styles.note}><span>Para guardar una propuesta, selecciona o crea un negocio.</span><Button variant="outline" onClick={()=>setTab("negocios")}>Ir a Mis negocios</Button></div> : !activeBrand ? <div className={styles.note}><span>Selecciona o crea una marca para este negocio.</span><Button variant="outline" onClick={()=>setTab("marcas")}>Ir a Marcas y páginas</Button></div> : null}<label>Nombre de propuesta</label><Input value={campaignName} maxLength={120} onChange={e=>setCampaignName(e.target.value)} placeholder="Campaña de prueba"/><label>Presupuesto diario referencial (MXN, sin cobro)</label><Input value={campaignBudget} inputMode="decimal" onChange={e=>setCampaignBudget(e.target.value)} placeholder="100"/><Button disabled={busy||!tenant||!activeBrand||campaignName.trim().length<3||!/^\d+(\.\d{1,2})?$/.test(campaignBudget)||Number(campaignBudget)<1} onClick={()=>void run(async()=>{
   const draft={tenantId:tenant!.id,brandId:activeBrand!.id,name:campaignName.trim(),dailyBudgetCents:Math.round(Number(campaignBudget)*100)};
   const signature=JSON.stringify(draft);
   let key=campaignRequest.current.get(signature);
   if(!key){key=crypto.randomUUID();campaignRequest.current.set(signature,key)}
   await postComunityAction({action:"create_paused_campaign",...draft,requestKey:key});
   campaignRequest.current.delete(signature);setCampaignName("");
  },"Propuesta PAUSED persistida sin publicar ni cobrar")}>Guardar propuesta PAUSED</Button><Button variant="outline" disabled={busy} onClick={()=>void checkBridge()}>Comprobar puente seguro HTTPS</Button>{bridgeStatus&&<div role="status" className={styles.note}>{bridgeStatus}</div>}</div><div className={styles.card}><h3>Propuestas guardadas</h3>{tenant?.campaigns.map(c=><div key={c.id} className={styles.listItem}><strong>{c.name}</strong><small>PAUSED · Borrador local · Presupuesto referencial: {c.dailyBudgetCents/100} MXN/día</small></div>)}{!tenant?.campaigns.length&&<p>No hay propuestas. Guarda la primera sin activar publicidad.</p>}</div></div></>}
    {tab==="calendario"&&<><div className={styles.panelHeading}><h2>Calendario de publicaciones</h2><p>Planificación interna persistente, sin programación automática ni publicaciones externas.</p></div><div className={styles.card}>{tenant?<ComunityCalendar key={tenant.id} tenantId={tenant.id} brands={tenant.brands} busy={busy} acquire={acquire} release={release} requests={calendarRequests.current}/>:<p>Selecciona un negocio.</p>}</div></>}
    {tab==="creditos"&&<><div className={styles.panelHeading}><h2>Planes, créditos y conexiones</h2><p>Comprobación del servidor sin exponer claves, generar imágenes ni cobrar.</p></div><div className={styles.metrics}><div><span>Plan · Máximo de marcas</span><strong>{tenant?.maxBrands??"—"}</strong></div><div><span>Marcas utilizadas</span><strong>{tenant?.brands.length??0}</strong></div><div><span>Créditos disponibles</span><strong>{tenant?.credits??0}</strong></div><div><span>Facturación</span><strong className={styles.pending}>Pruebas solamente</strong></div></div><div className={styles.card}><Button variant="outline" disabled={busy} onClick={()=>void checkSafety()}>Verificar motores IA y Stripe TEST</Button>{safetyError&&<div role="alert" className={styles.error}>{safetyError}</div>}{safety&&<div role="status" className={styles.note} style={{display:"block"}}><p>Google IA: {safety.aiEngines.google?"Clave configurada":"Pendiente"} · OpenAI: {safety.aiEngines.openai?"Clave configurada":"Pendiente"}</p><p>Generación real: deshabilitada · Stripe TEST: {safety.stripe.ready?"Clave TEST presente":"Sin clave TEST"} · Checkout: sólo pruebas · Cobros reales: prohibidos</p></div>}{tenant&&<ComunityStripeTest key={tenant.id} tenantId={tenant.id}/>}</div></>}
    {tab==="admin"&&authState.user.role==="admin"&&<><div className={styles.panelHeading}><h2>Súper Admin</h2><p>Administra el plan y los créditos de cada negocio.</p></div><Button variant="outline" disabled={adminLoading} onClick={()=>void loadAdmin()}>Actualizar resumen global</Button>{adminLoading&&<p role="status">Consultando datos del servidor…</p>}{adminError&&<div className={styles.error} role="alert">{adminError}</div>}{adminData&&<><div className={styles.metrics}><div><span>Usuarios</span><strong>{adminData.totalUsers}</strong></div><div><span>Negocios</span><strong>{adminData.totalTenants}</strong></div><div><span>Páginas Meta</span><strong>{adminData.totalPages}</strong></div><div><span>Creaciones</span><strong>{adminData.totalCreations}</strong></div></div><div className={styles.card}><h3>Negocios registrados</h3>{adminData.tenants.map(t=><div className={styles.listItem} key={t.id}><strong>{t.name}</strong><form key={`${t.maxBrands}-${t.credits}`} onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget);void run(async()=>{await postComunityAction({action:"adjust_plan",tenantId:t.id,expectedMax:t.maxBrands,expectedCredits:t.credits,maxBrands:Number(data.get("plan")) as 1|2|3|10,addCredits:Number(data.get("delta"))});await loadAdmin()},"Ajuste guardado")}}><label>Máximo de marcas <select name="plan" defaultValue={t.maxBrands}>{[1,2,3,10].map(n=><option key={n} value={n}>{n}</option>)}</select></label><label>Sumar o restar créditos · Saldo {t.credits}<input name="delta" type="number" step="1" min={-10000} max={100000} required defaultValue="0"/></label><Button type="submit" disabled={busy}>Guardar ajuste</Button></form><small>{t.members} miembro(s) · {t.brands} marca(s) · {t.pages} página(s) · {t.creations} creación(es)</small><small>IA: {t.aiGenerations} · Publicadas: {t.published} · Programadas: {t.scheduled} · Fallidas: {t.failed} · Respuestas enviadas: {t.agentReplies}</small></div>)}{!adminData.tenants.length&&<p>No hay negocios registrados.</p>}</div></>}</>}
   </section>
   <footer className={styles.footer}>VSP SISTEM · Comunity VSP · Rama aislada · Sin publicidad activa</footer>
  </div>
 </main>;
}

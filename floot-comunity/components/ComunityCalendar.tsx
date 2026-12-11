import React,{useEffect,useRef,useState} from "react";
import {Button} from "./Button";
import {Input} from "./Input";
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from "./Select";
import type {CalendarInput} from "../endpoints/comunity/calendar_POST.schema";
type Row={id:string;title:string;brand:string;network:string;scheduledAt:string|null;conversions:number;cost:number;income:number};
type Props={tenantId:string;brands:{id:string;name:string}[];busy:boolean;acquire:()=>boolean;release:()=>void;requests:Map<string,string>};
export function ComunityCalendar({tenantId,brands,busy,acquire,release,requests}:Props){
 const [rows,setRows]=useState<Row[]>([]),[title,setTitle]=useState(""),[brandId,setBrandId]=useState(brands[0]?.id||""),[network,setNetwork]=useState<CalendarInput["network"]>("Meta Ads"),[when,setWhen]=useState("");
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const revision=useRef(0),mounted=useRef(true);
 const load=async(signal?:AbortSignal)=>{
  const rev=++revision.current;setLoading(true);setError("");
  try{const r=await fetch("/_api/comunity/calendar?"+new URLSearchParams({tenantId}),{credentials:"include",cache:"no-store",signal});const d=await r.json();if(!r.ok||d.ok!==true||!Array.isArray(d.rows))throw Error(d.code||"CALENDAR_UNAVAILABLE");if(mounted.current&&rev===revision.current)setRows(d.rows)}
  catch(e){if(mounted.current&&rev===revision.current&&!signal?.aborted){setRows([]);setError(e instanceof Error?e.message:"CALENDAR_UNAVAILABLE")}}
  finally{if(mounted.current&&rev===revision.current)setLoading(false)}
 };
 useEffect(()=>{mounted.current=true;const stop=new AbortController();void load(stop.signal);return()=>{mounted.current=false;revision.current++;stop.abort()}},[tenantId]);
 const save=async(e:React.FormEvent)=>{
  e.preventDefault();if(!title.trim()||!brands.some(b=>b.id===brandId)||!acquire())return;
  setError("");setNotice("");
  try{
   const draft={tenantId,brandId,title:title.trim(),network,scheduledAt:when?new Date(when).toISOString():null,conversions:0,cost:0,income:0};
   const signature=JSON.stringify(draft);let requestId=requests.get(signature);
   if(!requestId){requestId=crypto.randomUUID();requests.set(signature,requestId)}
   const r=await fetch("/_api/comunity/calendar",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({...draft,requestId})});const d=await r.json();
   if(!r.ok||d.ok!==true||d.id!==requestId)throw Error(d.code||"CALENDAR_UNAVAILABLE");
   requests.delete(signature);if(mounted.current){setTitle("");setWhen("");setNotice("Guardado en calendario interno. No se publicó nada.");await load()}
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:"CALENDAR_UNAVAILABLE")}
  finally{release()}
 };
 return <div><form onSubmit={save}><fieldset disabled={busy||loading||!brands.length}>
  <label>Título de campaña<Input value={title} required maxLength={80} onChange={e=>setTitle(e.target.value)}/></label>
  <label>Marca</label><Select value={brandId} disabled={busy||loading} onValueChange={setBrandId}><SelectTrigger><SelectValue placeholder="Marca"/></SelectTrigger><SelectContent>{brands.map(b=><SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent></Select>
  <label>Red</label><Select value={network} disabled={busy||loading} onValueChange={v=>setNetwork(v as CalendarInput["network"])}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{["Meta Ads","Instagram","Google Ads","TikTok Ads"].map(n=><SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent></Select>
  <label>Fecha y hora (opcional)<Input type="datetime-local" value={when} onChange={e=>setWhen(e.target.value)}/></label>
  <Button type="submit" disabled={busy||loading||!title.trim()||!brandId}>Guardar en calendario</Button>
 </fieldset></form><Button type="button" variant="outline" disabled={busy||loading} onClick={()=>void load()}>Actualizar calendario</Button>
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{loading?<p role="status">Cargando calendario…</p>:rows.length?rows.map(r=><div key={r.id}><strong>{r.title}</strong><p>{r.brand} · {r.network} · {r.scheduledAt?new Date(r.scheduledAt).toLocaleString():"Sin fecha"}</p></div>):!error&&<p>No hay campañas guardadas.</p>}</div>;
}

const STAGE = "https://vsp-sistem-bridge-stage.onrender.com";
export async function comunityCalendarBridge(request: Request, tenantId: string, payload?: unknown, transport: typeof fetch = fetch, target = process.env.VSP_SYSTEM_BRIDGE_URL) {
 const reply = (code: string, status: number) => Response.json({ok:false,code},{status,headers:{"Cache-Control":"no-store"}});
 if(!/^[1-9][0-9]{0,18}$/.test(tenantId)) return reply("INVALID_TENANT",400);
 let origin: URL;
 try { origin = new URL(target || ""); } catch { return reply("BRIDGE_NOT_CONFIGURED",503); }
 if(origin.origin!==STAGE||origin.username||origin.password) return reply("INVALID_STAGE_ORIGIN",503);
 const cookies=(request.headers.get("cookie")||"").split(";").map(x=>x.trim()).filter(x=>x.startsWith("floot_built_app_session="));
 if(cookies.length!==1||!/^floot_built_app_session=[A-Za-z0-9_.-]+$/.test(cookies[0])) return reply("SESSION_REQUIRED",401);
 try {
  const r=await transport(STAGE+"/api/comunity/tenants/"+tenantId+"/calendar",{
   method:payload===undefined?"GET":"POST",headers:{Authorization:"Bearer comunity."+cookies[0],"Content-Type":"application/json"},
   body:payload===undefined?undefined:JSON.stringify(payload),redirect:"error",signal:AbortSignal.timeout(20000)
  });
  const d=await r.json();
  if(!r.ok)return reply(typeof d.code==="string"&&/^[A-Z0-9_]+$/.test(d.code)?d.code:"CALENDAR_UNAVAILABLE",r.status);
  if(d.ok!==true)return reply("INVALID_STAGE_RESPONSE",502);
  return Response.json(d,{status:r.status,headers:{"Cache-Control":"no-store"}});
 } catch { return reply("CALENDAR_UNAVAILABLE",503); }
}

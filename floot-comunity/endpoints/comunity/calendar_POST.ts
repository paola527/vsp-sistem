import {getServerUserSession} from "../../helpers/getServerUserSession";
import {comunityCalendarBridge} from "../../helpers/comunityCalendarBridge";
import {schema} from "./calendar_POST.schema";
export async function handle(request:Request){
 const reply=(code:string,status:number)=>Response.json({ok:false,code},{status,headers:{"Cache-Control":"no-store"}});
 try {await getServerUserSession(request)} catch {return reply("SESSION_REQUIRED",401)}
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return reply("INVALID_CONTENT_TYPE",415);
 let input;try{input=schema.safeParse(await request.json())}catch{return reply("INVALID_CAMPAIGN",400)}
 if(!input.success)return reply("INVALID_CAMPAIGN",400);
 const {tenantId,...payload}=input.data;
 return comunityCalendarBridge(request,tenantId,payload);
}

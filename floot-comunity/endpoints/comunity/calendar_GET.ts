import {getServerUserSession} from "../../helpers/getServerUserSession";
import {comunityCalendarBridge} from "../../helpers/comunityCalendarBridge";
export async function handle(request:Request){
 try {await getServerUserSession(request)} catch {return Response.json({ok:false,code:"SESSION_REQUIRED"},{status:401,headers:{"Cache-Control":"no-store"}})}
 return comunityCalendarBridge(request,new URL(request.url).searchParams.get("tenantId")||"");
}

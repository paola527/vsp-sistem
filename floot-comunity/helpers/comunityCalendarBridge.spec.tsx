import {comunityCalendarBridge} from "./comunityCalendarBridge";
const base="https://vsp-sistem-bridge-stage.onrender.com";
const req=()=>new Request("https://preview.example/calendar",{headers:{cookie:"floot_built_app_session=fixture.jwt.sig"}});
describe("calendar bridge",()=>{
 it("rejects missing session",async()=>{const t=jasmine.createSpy("fetch");expect((await comunityCalendarBridge(new Request(base),"3",undefined,t,base)).status).toBe(401);expect(t).not.toHaveBeenCalled()});
 it("rejects foreign origin and invalid tenant",async()=>{const t=jasmine.createSpy("fetch");expect((await comunityCalendarBridge(req(),"3",undefined,t,"https://example.com")).status).toBe(503);expect((await comunityCalendarBridge(req(),"../4",undefined,t,base)).status).toBe(400);expect(t).not.toHaveBeenCalled()});
 it("forwards authorized calendar request and preserves replay ID",async()=>{const t=jasmine.createSpy("fetch").and.callFake(async()=>Response.json({ok:true,id:"same",replayed:true}));const payload={requestId:"same"};expect((await comunityCalendarBridge(req(),"3",payload,t,base)).status).toBe(200);expect(t.calls.mostRecent().args[0]).toBe(base+"/api/comunity/tenants/3/calendar");expect(t.calls.mostRecent().args[1].body).toBe(JSON.stringify(payload));expect(t.calls.mostRecent().args[1].redirect).toBe("error")});
 it("preserves upstream rejection",async()=>{const t=jasmine.createSpy("fetch").and.callFake(async()=>Response.json({ok:false,code:"TENANT_NOT_AUTHORIZED"},{status:403}));expect((await comunityCalendarBridge(req(),"4",undefined,t,base)).status).toBe(403)});
});

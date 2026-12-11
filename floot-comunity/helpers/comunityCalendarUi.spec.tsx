import React from "react";
import {render,fireEvent,waitFor,cleanup} from "@testing-library/react";
import {ComunityCalendar} from "../components/ComunityCalendar";
describe("calendar UI",()=>{
 afterEach(cleanup);
 const props={tenantId:"3",brands:[{id:"1",name:"A"}],busy:false,acquire:()=>true,release:()=>{},requests:new Map<string,string>()};
 it("discards old tenant response after remount",async()=>{
  let finish:(r:Response)=>void=()=>{};
  spyOn(globalThis,"fetch").and.callFake((url)=>String(url).includes("tenantId=3")?new Promise<Response>(r=>{finish=r}):Promise.resolve(Response.json({ok:true,rows:[{id:"b",title:"Nuevo negocio",brand:"B",network:"Instagram",scheduledAt:null}]})));
  const view=render(<ComunityCalendar key="3" {...props}/>);
  view.rerender(<ComunityCalendar key="4" {...props} tenantId="4"/>);
  await waitFor(()=>{if(!view.queryByText("Nuevo negocio"))throw Error(view.container.textContent||"empty");});
  finish(Response.json({ok:true,rows:[{id:"a",title:"Negocio anterior",brand:"A",network:"Instagram",scheduledAt:null}]}));
  await Promise.resolve();await Promise.resolve();
  expect(view.queryByText("Negocio anterior")).toBeNull();
 });
 it("blocks save while busy",async()=>{
  const transport=spyOn(globalThis,"fetch").and.resolveTo(Response.json({ok:true,rows:[]}));
  const view=render(<ComunityCalendar {...props} busy={true}/>);
  await waitFor(()=>{if(!view.queryByText("No hay campañas guardadas."))throw Error(view.container.textContent||"empty");});
  const button=view.getByText("Guardar en calendario") as HTMLButtonElement;
  expect(button.disabled).toBeTrue();fireEvent.click(button);expect(transport.calls.count()).toBe(1);
 });
});

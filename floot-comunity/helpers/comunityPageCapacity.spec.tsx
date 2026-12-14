import {isPagePlan,pageCapacity} from "./comunityPageCapacity";
describe("Capacidad de páginas por negocio",()=>{
  for(const n of [1,2,3,5,8,10])it("autoriza hasta "+n+" y descuenta reservas",()=>{
    expect(isPagePlan(n)).toBe(true);
    expect(pageCapacity(n,false,n-1,0,1)).toBeNull();
    expect(pageCapacity(n,false,n-1,1,1)).toBe("PLAN_PAGE_LIMIT");
    expect(pageCapacity(n,false,n,0,1)).toBe("PLAN_PAGE_LIMIT");
    expect(pageCapacity(n,false,n+1,0,0)).toBeNull();
  });
  it("solo acepta ilimitado explícito, no asigna planes por omisión",()=>{
    expect(isPagePlan("unlimited")).toBe(true);
    expect(pageCapacity(null,true,1200,5,100)).toBeNull();
    expect(pageCapacity(null,false,0,0,1)).toBe("PAGE_LIMIT_NOT_CONFIGURED");
    expect(pageCapacity(null,true,0,-1,1)).toBe("INVALID_PAGE_COUNT");
    expect(isPagePlan(6)).toBe(false);
    expect(isPagePlan("2")).toBe(false);
  });
});

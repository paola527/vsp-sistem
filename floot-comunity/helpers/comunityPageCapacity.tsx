/** Maximum managed Pages is independent of credit and brand limits. */
export const isPagePlan=(n:unknown)=>n==="unlimited"||[1,2,3,5,8,10].some(x=>x===n);

export function pageCapacity(limit:number|null|undefined,unlimited:boolean,managed:number,held:number,added:number){
  if(![managed,held,added].every(x=>Number.isSafeInteger(x)&&x>=0))return "INVALID_PAGE_COUNT";
  if(!added)return null;
  if(unlimited===true&&limit===null)return null;
  if(!Number.isInteger(limit)||limit==null||limit<0)return "PAGE_LIMIT_NOT_CONFIGURED";
  return managed+held+added>limit?"PLAN_PAGE_LIMIT":null;
}

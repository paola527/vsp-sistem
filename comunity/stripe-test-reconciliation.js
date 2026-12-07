'use strict';
// ESPN C03: call only with Stripe objects fetched server-side under a test key and an immutable checkout binding from the authoritative store. No activation or balance changes are performed here.
async function reconcilePaidInvoice({invoice,subscription,binding,plans,prices,applyGrant}={}) {
  const reject=code=>({ok:false,code,grantsCredits:false});
  if(!invoice||invoice.object!=='invoice'||invoice.livemode!==false||invoice.status!=='paid'||invoice.currency!=='mxn'||!/^in_[A-Za-z0-9]+$/.test(invoice.id||'')||!['subscription_create','subscription_cycle'].includes(invoice.billing_reason))return reject('INVOICE_NOT_ELIGIBLE');
  if(!binding||!/^cs_test_[A-Za-z0-9_]+$/.test(binding.checkoutId||'')||!/^sub_[A-Za-z0-9]+$/.test(binding.subscriptionId||'')||!/^[1-9]\d{0,18}$/.test(binding.tenantId||''))return reject('CHECKOUT_BINDING_REQUIRED');
  const subscriptionId=invoice.parent?.subscription_details?.subscription||invoice.subscription;
  if(subscriptionId!==binding.subscriptionId||subscription?.id!==binding.subscriptionId||subscription.livemode!==false||subscription.metadata?.vsp_tenant_id!==binding.tenantId||subscription.metadata?.vsp_plan_id!==binding.planId||invoice.customer!==binding.customerId||subscription.customer!==binding.customerId||!/^cus_[A-Za-z0-9]+$/.test(binding.customerId||''))return reject('SUBSCRIPTION_BINDING_MISMATCH');
  const plan=Array.isArray(plans)&&plans.find(p=>p.id===binding.planId),price=prices?.[binding.planId];
  if(!plan||!/^price_[A-Za-z0-9]+$/.test(price||'')||!Number.isSafeInteger(plan.flyers)||plan.flyers<=0||!Number.isSafeInteger(plan.animations)||plan.animations<=0||!Number.isSafeInteger(plan.priceMinor)||plan.priceMinor<=0)return reject('UNKNOWN_PLAN');
  const lines=invoice.lines;
  if(lines?.has_more!==false||lines.data?.length!==1)return reject('AMBIGUOUS_INVOICE_LINES');
  const line=lines.data[0],linePrice=line.pricing?.price_details?.price||line.price?.id;
  if(linePrice!==price||line.quantity!==1||line.currency!=='mxn'||line.amount!==plan.priceMinor||invoice.amount_paid!==plan.priceMinor||invoice.amount_due!==plan.priceMinor||line.proration===true||line.parent?.subscription_item_details?.proration===true)return reject('INVOICE_PRICE_MISMATCH');
  const start=line.period?.start,end=line.period?.end;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start)return reject('INVALID_BILLING_PERIOD');
  if(typeof applyGrant!=='function')return reject('QUOTA_AUTHORITY_UNAVAILABLE');
  // Authority must atomically enforce uniqueness of invoiceId AND subscriptionId+periodStart.
  // Neither this helper nor the webhook stores or mutates a parallel balance.
  const grant={mode:'test',tenantId:binding.tenantId,planId:plan.id,invoiceId:invoice.id,subscriptionId,periodStart:start,periodEnd:end,flyers:plan.flyers,animations:plan.animations,idempotencyKey:'stripe-test:'+invoice.id};
  try {
    const outcome=await applyGrant(grant);
    if(outcome?.ok!==true||outcome.idempotencyKey!==grant.idempotencyKey||outcome.tenantId!==grant.tenantId||typeof outcome.applied!=='boolean')return reject('QUOTA_AUTHORITY_UNCONFIRMED');
    return {ok:true,grantsCredits:outcome.applied,duplicate:!outcome.applied,invoiceId:invoice.id};
  }catch{return reject('QUOTA_AUTHORITY_UNAVAILABLE');}
}
module.exports={reconcilePaidInvoice};

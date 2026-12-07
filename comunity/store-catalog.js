'use strict';

// CP-003 / ESPN / M34: frozen commercial proposal, not a live Stripe price list.
// The catalog never grants entitlements or starts a purchase.
function getStoreCatalog() {
  return {
    ok: true,
    channel: 'ESPN',
    currency: 'MXN',
    interval: 'month',
    pricingStatus: 'proposal',
    checkoutAvailable: false,
    checkoutReason: 'STRIPE_TEST_NOT_VALIDATED',
    plans: [
      { id: 'vsp-199', priceMinor: 19900, flyers: 30, animations: 10 },
      { id: 'vsp-399', priceMinor: 39900, flyers: 60, animations: 30 }
    ]
  };
}

function storeCatalogHandler(_req, res) {
  return res.set('Cache-Control', 'no-store').json(getStoreCatalog());
}

module.exports = { getStoreCatalog, storeCatalogHandler };

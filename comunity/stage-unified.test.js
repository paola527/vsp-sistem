'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { attachUnifiedStage } = require('../vsp-stage-unified-wiring');

test('ESPN STAGE: real Express integration, strict roles, tenant isolation, QA persistence and Gemini status', async () => {
  const oldFetch = global.fetch;
  const oldSecret = process.env.VSP_SOCIAL_BRIDGE_SECRET;
  process.env.VSP_SOCIAL_BRIDGE_SECRET = 'stage-test-bridge-secret-exactly-32+';
  const db = new Map();
  const sqlCalls = [];
  const flootActions = [];
  let geminiError = false;
  const pool = {
    async query(sql, args = []) {
      sqlCalls.push(String(sql));
      if (/INSERT INTO vsp_stage_qa_agents/i.test(sql)) {
        db.set(args[0], {
          id: args[0], business_profile: args[1], catalog_and_prices: args[2],
          faq_and_rules: args[3], whatsapp_handoff: args[4], tone: args[5]
        });
        return { rows: [] };
      }
      if (/SELECT \* FROM vsp_stage_qa_agents/i.test(sql))
        return { rows: db.has(args[0]) ? [db.get(args[0])] : [] };
      return { rows: [] };
    }
  };
  const app = express();
  app.use(express.json());
  let server;
  try {
    global.fetch = async (url, init) => {
      const address = String(url);
      if (address.startsWith('https://generativelanguage.googleapis.com/')) {
        return {
          ok: !geminiError, status: geminiError ? 429 : 200,
          async json() {
            return geminiError ? { error: { message: 'rate limit' } } :
              { candidates: [{ content: { parts: [{ text: 'Anuncio de Ommi QA generado por Gemini de prueba' }] } }] };
          }
        };
      }
      assert.match(address, /\.sandbox\.floot\.app\/_api\/comunity\/stage-auth$/);
      const b = JSON.parse(init.body);
      const session = b.session || '';
      if (b.operation === 'overview') {
        const role = session.includes('super_token') ? 'super_admin' : 'tenant';
        const roleAuthority = session.includes('noauthority_token') ? null : 'floot';
        const tenants = [{
          id: '11', name: 'Authorized tenant', brands: [{ id: '101', name: 'Own brand' }],
          pages: [{ fbPageId: '222', pageName: 'Own page', brandId: '101' }],
          creations: []
        }];
        return { status: 200, async json() { return { ok: true, role, roleAuthority, tenants }; } };
      }
      if (b.operation === 'super_admin_tenants') return {
        status: 200, async json() { return { ok: true, tenants: [{ id: '11', name: 'Authorized tenant', maxBrands: 2, credits: 10, brands: 1 }] }; }
      };
      if (b.operation === 'agent_config') return { status: 200, async json() { return { ok: true, agent: null }; } };
      if (b.operation === 'action') {
        flootActions.push(b.payload);
        return { status: 200, async json() { return { ok: true, id: '102', reply: 'Simulación segura', message: 'Guardado' }; } };
      }
      if (b.operation === 'health') return { status: 200, async json() { return { ok: true }; } };
      return { status: 400, async json() { return { ok: false }; } };
    };
    attachUnifiedStage({ app, pool, geminiApiKey: 'mock-provider-key', bridgeBaseUrl: '', bridgeToken: '' });
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function request(method, path, identity = '', body) {
      const headers = identity ? { Authorization: 'Bearer ' + identity } : {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await oldFetch(base + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body)
      });
      const data = await response.json();
      return { status: response.status, data };
    }
    const tenant = 'comunity.floot_built_app_session=tenant_token';
    const admin = 'comunity.floot_built_app_session=super_token';
    const noAuthority = 'comunity.floot_built_app_session=noauthority_token';
    const qa = 'qa.floot_built_app_session=qa_token';

    assert.equal((await request('GET', '/api/comunity/store/catalog')).status, 401);
    const store = await request('GET', '/api/comunity/store/catalog', tenant);
    assert.equal(store.status, 200);
    assert.equal(store.data.checkoutAvailable, false);
    assert.equal(store.data.pricingStatus, 'proposal');
    assert.deepEqual(store.data.plans.map(p => p.priceMinor), [19900, 39900]);

    assert.equal((await request('GET', '/api/comunity/super-admin/tenants')).status, 401);
    assert.equal((await request('GET', '/api/comunity/super-admin/tenants', tenant)).status, 403);
    assert.equal((await request('GET', '/api/comunity/super-admin/tenants', noAuthority)).status, 503);
    const adminResult = await request('GET', '/api/comunity/super-admin/tenants', admin);
    assert.equal(adminResult.status, 200);
    assert.equal(adminResult.data.tenants[0].id, '11');

    assert.equal((await request('GET', '/api/comunity/tenants/999/brands', tenant)).status, 403);
    const own = await request('GET', '/api/comunity/tenants/11/brands', tenant);
    assert.equal(own.status, 200);
    assert.equal(own.data.brands[0].id, '101');
    const add = await request('POST', '/api/comunity/tenants/11/brands', tenant, { name: 'New brand' });
    assert.equal(add.status, 200);
    assert.equal(flootActions.at(-1).action, 'create_brand');
    assert.equal(sqlCalls.filter(x => /vsp_brands/i.test(x)).length, 0, 'Floot IDs never enter legacy SQL');

    const qaPath = '/api/comunity/tenants/qa-ommi-001/page-agents/qa-ommi-001';
    assert.equal((await request('POST', '/api/comunity/tenants/qa-ommi-001/brands', qa, {name:'Forbidden'})).status, 403);
    const save = await request('PUT', qaPath, qa, {
      businessProfile: 'Ommi QA testing only', catalogAndPrices: 'Sample',
      faqAndRules: 'This is a simulated response', whatsappHandoff: '',
      tone: 'Cercano y profesional', dailyReplyLimit: 0
    });
    assert.equal(save.status, 200);
    assert.equal(save.data.metaPublished, false);
    const read = await request('GET', qaPath, qa);
    assert.equal(read.status, 200);
    assert.equal(read.data.agent.business_profile, 'Ommi QA testing only');
    const simulation = await request('POST', qaPath + '/simulate', qa, { message: 'Hola' });
    assert.equal(simulation.status, 200);
    assert.equal(simulation.data.metaPublished, false);
    assert.equal(db.size, 1);

    const geminiPath = '/api/comunity/tenants/11/creative/gemini-prompt';
    const geminiOk = await request('POST', geminiPath, tenant, { idea: 'Ceviche fresco' });
    assert.equal(geminiOk.status, 200);
    assert.equal(geminiOk.data.source, 'gemini');
    geminiError = true;
    const geminiFail = await request('POST', geminiPath, tenant, { idea: 'Ceviche fresco' });
    assert.equal(geminiFail.status, 502, 'Upstream Gemini failure must not be reported as success');
    assert.equal(geminiFail.data.ok, false);

    console.log('ESPN STAGE integration: 401/403/503/200 roles, multi-tenant isolation, Floot writes, QA persistence/simulator, Gemini success/error PASS (mock provider and isolated DB)');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    global.fetch = oldFetch;
    if (oldSecret === undefined) delete process.env.VSP_SOCIAL_BRIDGE_SECRET;
    else process.env.VSP_SOCIAL_BRIDGE_SECRET = oldSecret;
  }
});

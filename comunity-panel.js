'use strict';

(() => {
  const element = name => document.getElementById('cv-' + name);
  const api = new URL('/api/comunity/', RENDER_API_BASE);
  let token = '';
  let tenants = [];
  let adminTenants = [];
  let gallery = [];
  let busy = false;
  const status = message => { element('status').textContent = message; };
  const value = name => element(name).value;
  const fields = form => Object.fromEntries(new FormData(form));
  const tenantPath = suffix => 'tenants/' + encodeURIComponent(value('tenant')) + '/' + suffix;
  const agentPath = () => tenantPath('page-agents/' + encodeURIComponent(value('page')));

  async function request(path, method = 'GET', body) {
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(new URL(path, api), {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store'
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      throw Object.assign(new Error(data?.error || 'Comunity VSP no está disponible en este servidor.'), { status: res.status });
    }
    return data;
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    const controls = [...element('workspace').querySelectorAll('button, select'),
      ...element('access').querySelectorAll('button')].filter(control => !control.disabled);
    controls.forEach(control => { control.disabled = true; });
    status('Cargando…');
    try {
      await action();
    } catch (error) {
      status(error.message || 'No se pudo completar la operación.');
    } finally {
      controls.forEach(control => { control.disabled = false; });
      element('brand').hidden = !isManager();
      element('save-agent').hidden = !isManager();
      busy = false;
    }
  }

  const bindForm = (name, action) => {
    element(name).addEventListener('submit', event => {
      event.preventDefault();
      const form = event.currentTarget;
      const payload = fields(form);
      run(() => action(form, payload));
    });
  };
  const click = (name, action) => element(name).addEventListener('click', () => run(action));
  const isManager = () => tenants.some(tenant => tenant.id === value('tenant') && ['owner', 'admin'].includes(tenant.role));
  const options = (select, rows, key, label) => {
    const previous = select.value;
    select.replaceChildren(...rows.map(row => new Option(label(row), row[key])));
    if (rows.some(row => row[key] === previous)) select.value = previous;
  };
  const list = (name, rows, label, empty) => {
    element(name).replaceChildren(...(rows.length ? rows.map(label) : [empty]).map(text => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
  };

  function setPublication(creation, schedule) {
    element('publication').hidden = false;
    element('publication-title').textContent = schedule ? 'Preparar programación' : 'Preparar publicación';
    element('publication-confirm').textContent = schedule ? 'Programar en Facebook' : 'Publicar en Facebook';
    element('publication-time-label').hidden = !schedule;
    element('publication-caption').value = creation.fb_caption || '';
    if (creation.fb_page_id) element('publication-page').value = creation.fb_page_id;
    element('publication-time').value = '';
    const localDate = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    element('publication-time').min = localDate(new Date(Date.now() + 600000));
    element('publication-time').max = localDate(new Date(Date.now() + 30 * 86400000));
    element('publication-page').focus();
  }

  function renderGallery() {
    element('publication').hidden = true;
    const brand = value('gallery-brand');
    const page = value('gallery-page');
    const state = value('gallery-status');
    const creations = gallery.filter(item => (!brand || item.brand_id === brand) &&
      (!page || item.fb_page_id === page) && (!state || item.fb_status === state));
    element('creations').replaceChildren();
    if (!creations.length) element('creations').textContent = gallery.length ? 'No hay piezas con esos filtros.' : 'No hay piezas guardadas en este negocio.';
    for (const creation of creations) {
      const card = document.createElement('div');
      card.className = 'cv-creation';
      const title = document.createElement('strong');
      title.textContent = creation.idea || creation.fb_caption || 'Pieza guardada';
      const stateLabel = document.createElement('span');
      const statuses = { draft: 'Borrador', scheduled: 'Programado', published: 'Publicado', failed: 'Con error' };
      stateLabel.textContent = statuses[creation.fb_status] || 'Estado sin confirmar';
      card.append(title, stateLabel);
      try {
        const url = new URL(creation.image_url);
        if (url.protocol === 'https:' && !url.username && !url.password) {
          const img = document.createElement('img');
          img.alt = 'Vista previa de la pieza';
          img.loading = 'lazy';
          img.referrerPolicy = 'no-referrer';
          img.src = url.href;
          const open = document.createElement('a');
          open.textContent = 'Abrir imagen';
          open.href = url.href;
          open.target = '_blank';
          open.rel = 'noopener noreferrer';
          card.append(img, open);
        }
      } catch {
        // A saved piece can be a video or have no public preview URL.
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Clonar como borrador';
      button.addEventListener('click', () => run(async () => {
        await request(tenantPath('creations/' + encodeURIComponent(creation.id) + '/clone'), 'POST');
        await loadGallery();
        status('Pieza clonada sin consumir créditos.');
      }));
      card.append(button);
      if (creation.image_url && element('publication-page').options.length) {
        for (const [label, schedule] of [['Preparar publicación', false], ['Preparar programación', true]]) {
          const action = document.createElement('button');
          action.type = 'button';
          action.className = 'secondary';
          action.textContent = label;
          action.addEventListener('click', () => setPublication(creation, schedule));
          card.append(action);
        }
      }
      element('creations').append(card);
    }
  }

  async function loadGallery() {
    ({ creations: gallery } = await request(tenantPath('creations')));
    renderGallery();
  }

  for (const filter of ['gallery-brand', 'gallery-page', 'gallery-status']) {
    element(filter).addEventListener('change', renderGallery);
  }

  async function loadAgent() {
    const form = element('agent-form');
    form.hidden = true;
    element('simulate').hidden = true;
    element('simulation').textContent = '';
    element('agent-status').textContent = '';
    form.reset();
    if (!value('page')) {
      element('agent-status').textContent = 'El negocio aún no tiene páginas vinculadas en Comunity VSP.';
      return;
    }
    try {
      const { agent } = await request(agentPath());
      const mapping = {
        businessProfile: 'business_profile', catalogAndPrices: 'catalog_and_prices',
        faqAndRules: 'faq_and_rules', whatsappHandoff: 'whatsapp_handoff',
        tone: 'tone', dailyReplyLimit: 'daily_reply_limit'
      };
      for (const [field, key] of Object.entries(mapping)) {
        form.elements[field].value = agent[key] ?? form.elements[field].defaultValue;
      }
      form.hidden = false;
      element('simulate').hidden = false;
      element('agent-status').textContent = 'Configuración guardada. Respuestas automáticas deshabilitadas en esta versión.';
    } catch (error) {
      if (error.status !== 404) throw error;
      form.hidden = !isManager();
      element('agent-status').textContent = 'Esta página aún no tiene un agente configurado.';
    }
  }

  async function loadTenant() {
    const tenant = tenants.find(item => item.id === value('tenant'));
    element('plan').textContent = tenant ? [tenant.name,
      tenant.max_brands == null ? '' : 'Marcas del plan: ' + tenant.max_brands,
      tenant.credits == null ? '' : 'Créditos: ' + tenant.credits].filter(Boolean).join(' · ') : '';
    element('tenant-content').hidden = !tenant;
    if (!tenant) return;
    element('brands').replaceChildren();
    element('pages').replaceChildren();
    element('creations').replaceChildren();
    element('publication').hidden = true;
    element('page').replaceChildren();
    element('agent-form').hidden = true;
    element('simulate').hidden = true;
    element('simulation').textContent = '';
    const [{ brands }, { pages }] = await Promise.all([
      request(tenantPath('brands')), request(tenantPath('pages'))
    ]);
    list('brands', brands, brand => brand.name, 'No hay marcas registradas.');
    list('pages', pages, page => page.page_name || page.fb_page_id, 'No hay páginas vinculadas.');
    const pageLabel = page => page.page_name || page.fb_page_id;
    options(element('page'), pages, 'fb_page_id', pageLabel);
    options(element('publication-page'), pages, 'fb_page_id', pageLabel);
    options(element('gallery-brand'), [{ id: '', name: 'Todas las marcas' }, ...brands], 'id', brand => brand.name);
    options(element('gallery-page'), [{ fb_page_id: '', page_name: 'Todas las páginas' }, ...pages], 'fb_page_id', pageLabel);
    await Promise.all([loadGallery(), loadAgent()]);
  }

  async function loadTenants() {
    ({ tenants } = await request('tenants'));
    options(element('tenant'), tenants, 'id', tenant => tenant.name);
    await loadTenant();
  }

  bindForm('register', async (form, payload) => {
    await request('register', 'POST', payload);
    element('login').elements.email.value = payload.email;
    form.reset();
    status('Negocio registrado. Entra con tu correo y contraseña.');
  });
  bindForm('login', async (form, payload) => {
    const login = await request('login', 'POST', payload);
    token = login.token;
      try { form?.reset(); } catch {}
    element('access').hidden = true;
    element('workspace').hidden = false;
    await loadTenants();
    status('Sesión iniciada.');
  });
  click('logout', async () => {
    await request('logout', 'POST');
    token = '';
    tenants = [];
    adminTenants = [];
    gallery = [];
    element('publication').reset();
    element('publication').hidden = true;
    for (const name of ['brands', 'pages', 'creations', 'page', 'tenant', 'simulation']) element(name).replaceChildren();
    for (const name of ['agent-form', 'simulate', 'brand', 'admin-form']) element(name).reset();
    element('plan').textContent = '';
    element('agent-status').textContent = '';
    element('admin-summary').textContent = '';
    element('admin-form').elements.tenantId.replaceChildren();
    element('admin-form').hidden = true;
    element('workspace').hidden = true;
    element('access').hidden = false;
    status('Sesión cerrada.');
  });
  element('tenant').addEventListener('change', () => run(async () => {
    await loadTenant();
    status('Negocio actualizado.');
  }));
  element('page').addEventListener('change', () => run(async () => {
    await loadAgent();
    status('Página seleccionada.');
  }));
  bindForm('brand', async (form, payload) => {
    await request(tenantPath('brands'), 'POST', payload);
    form.reset();
    await loadTenant();
    status('Marca guardada.');
  });
  click('health', async () => {
    const { pages } = await request(tenantPath('meta-health'));
    list('pages', pages, page => (page.name || page.fbPageId) + ' · ' +
      (page.connected ? 'Token guardado, validación con Meta pendiente' : 'Sin token guardado'), 'No hay páginas vinculadas.');
    status('Estado consultado.');
  });
  bindForm('agent-form', async (_form, payload) => {
    await request(agentPath(), 'PUT', { ...payload, dailyReplyLimit: Number(payload.dailyReplyLimit) });
    await loadAgent();
    status('Configuración del agente guardada.');
  });
  bindForm('simulate', async (_form, payload) => {
    const data = await request(agentPath() + '/simulate', 'POST', payload);
    element('simulation').textContent = data.response ||
      'Configuración comprobada. La generación de respuestas está pendiente de habilitación.';
    status('Prueba de configuración finalizada.');
  });

  function adminSummary() {
    const tenant = adminTenants.find(item => item.id === element('admin-form').elements.tenantId.value);
    element('admin-summary').textContent = tenant ? 'Límite de marcas: ' + tenant.max_brands + ' · Créditos: ' + tenant.credits : '';
  }
  async function loadAdmin() {
    ({ tenants: adminTenants } = await request('super-admin/tenants'));
    options(element('admin-form').elements.tenantId, adminTenants, 'id', tenant => tenant.name);
    element('admin-form').hidden = !adminTenants.length;
    adminSummary();
  }
  click('admin-load', async () => {
    await loadAdmin();
    status(adminTenants.length ? 'Negocios cargados.' : 'No hay negocios registrados.');
  });
  element('admin-form').elements.tenantId.addEventListener('change', adminSummary);
  bindForm('admin-form', async (form, payload) => {
    const body = { reason: payload.reason, addCredits: Number(payload.addCredits) };
    if (payload.maxBrands) body.maxBrands = Number(payload.maxBrands);
    await request('super-admin/tenants/' + encodeURIComponent(payload.tenantId) + '/adjust', 'POST', body);
    form.elements.reason.value = '';
    form.elements.addCredits.value = '0';
    form.elements.maxBrands.value = '';
    await Promise.all([loadAdmin(), loadTenants()]);
    status('Ajuste guardado.');
  });

  document.querySelectorAll('.vsp-carousel a[href^="#cv-"]').forEach(link => {
    link.addEventListener('click', event => {
      if (!element('workspace').hidden) return;
      event.preventDefault();
      document.getElementById('comunity').scrollIntoView();
    });
  });

  run(async () => {
    const data = await request('status');
    if (!data.databaseConfigured) throw new Error('Comunity VSP espera conexión con la base de datos.');
    element('access').hidden = false;
    status('Entra o registra tu negocio.');
  });
})();

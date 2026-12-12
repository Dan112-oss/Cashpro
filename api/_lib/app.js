/* CashPro API  (api/_lib/app.js)
   The few things the browser must never do itself because they need secrets: invite teammates, Stripe checkout and billing,
   receive contact forms, and delete a workspace. No npm packages needed. Node 20 or newer.
   It runs as a Vercel function (api/[...path].js) or as a normal Node server (server/server.js).
   The browser sends its Supabase login token; this code checks it, looks up the person's company and role in your database,
   and only then acts. Keep the service_role key and Stripe keys in environment variables and nowhere else. */
'use strict';
const http = require('http');
const crypto = require('crypto');

function readConfig(env) {
  const trim = (v) => String(v || '').trim().replace(/\/+$/, '');
  const prices = {};
  ['starter', 'growth', 'premium'].forEach((p) => ['monthly', 'yearly'].forEach((c) => { const id = String(env['STRIPE_PRICE_' + p.toUpperCase() + '_' + c.toUpperCase()] || '').trim(); if (id) prices[p + ':' + c] = id; }));
  return {
    port: Number(env.PORT) || 8787,
    supabaseUrl: trim(env.SUPABASE_URL), anonKey: String(env.SUPABASE_ANON_KEY || '').trim(), serviceKey: String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    stripeKey: String(env.STRIPE_SECRET_KEY || '').trim(), stripeBase: trim(env.STRIPE_API_BASE) || 'https://api.stripe.com', webhookSecret: String(env.STRIPE_WEBHOOK_SECRET || '').trim(),
    siteUrl: trim(env.SITE_URL), origins: String(env.ALLOWED_ORIGINS || env.SITE_URL || '').split(',').map((s) => trim(s)).filter(Boolean),
    trustProxy: env.TRUST_PROXY === '1', prices
  };
}

class HttpError extends Error { constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra || {}; } }
const fail = (status, code, message, extra) => new HttpError(status, code, message, extra);
const isEmail = (v) => typeof v === 'string' && v.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const today = () => new Date().toISOString().slice(0, 10);
const enc = encodeURIComponent;

/* Stripe wants form-encoded bodies with nested keys: a[b]=1&c[0]=x */
function form(obj, prefix, out) {
  out = out || [];
  Object.keys(obj || {}).forEach((k) => {
    const v = obj[k], key = prefix ? prefix + '[' + k + ']' : k;
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) v.forEach((x, i) => (x && typeof x === 'object' ? form(x, key + '[' + i + ']', out) : out.push(enc(key + '[' + i + ']') + '=' + enc(x))));
    else if (typeof v === 'object') form(v, key, out);
    else out.push(enc(key) + '=' + enc(v));
  });
  return out.join('&');
}

function createApp(cfg) {
  const hits = new Map();
  function limit(req, bucket, max, windowMs) {
    const ip = (cfg.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || 'unknown', k = bucket + ':' + ip, now = Date.now();
    let h = hits.get(k); if (!h || h.reset < now) { h = { n: 0, reset: now + windowMs }; hits.set(k, h); }
    if (++h.n > max) throw fail(429, 'locked', 'Too many requests. Please wait a minute and try again.', { retryAfter: Math.ceil((h.reset - now) / 1000) });
  }
  setInterval(() => { const now = Date.now(); hits.forEach((v, k) => { if (v.reset < now) hits.delete(k); }); }, 60000).unref();

  /* ---------- Supabase (REST, with the service key) ---------- */
  async function sbCall(path, opts) {
    opts = opts || {}; const key = opts.key || cfg.serviceKey;
    const r = await fetch(cfg.supabaseUrl + path, { method: opts.method || 'GET', headers: Object.assign({ apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, opts.headers || {}), body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    let data = null; const text = await r.text(); if (text) { try { data = JSON.parse(text); } catch (e) { data = text; } }
    return { ok: r.ok, status: r.status, data };
  }
  async function rest(table, qs, opts) {
    const r = await sbCall('/rest/v1/' + table + (qs ? '?' + qs : ''), opts);
    if (!r.ok) { console.error('Database error on', table, r.status, JSON.stringify(r.data)); throw fail(502, 'server', 'The database could not complete that. Please try again.'); }
    return r.data;
  }

  /* ---------- Stripe ---------- */
  async function stripe(method, path, params) {
    if (!cfg.stripeKey) throw fail(503, 'server', 'Payments are not set up yet.');
    const q = method === 'GET' && params ? '?' + form(params) : '';
    const r = await fetch(cfg.stripeBase + path + q, { method, headers: { Authorization: 'Bearer ' + cfg.stripeKey, 'Content-Type': 'application/x-www-form-urlencoded' }, body: method === 'GET' || !params ? undefined : form(params) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error('Stripe error', r.status, JSON.stringify(j.error || j)); throw fail(502, 'server', 'The payment provider could not complete that. Please try again.'); }
    return j;
  }
  const priceFor = (plan, cycle) => cfg.prices[plan + ':' + cycle] || null;
  const planFromPrice = (id) => { const k = Object.keys(cfg.prices).filter((x) => cfg.prices[x] === id)[0]; return k ? { plan: k.split(':')[0], cycle: k.split(':')[1] } : null; };

  /* ---------- who is asking ---------- */
  async function requireUser(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) throw fail(401, 'unauthorized', 'Please sign in.');
    const r = await fetch(cfg.supabaseUrl + '/auth/v1/user', { headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + m[1] } });
    if (!r.ok) throw fail(401, 'unauthorized', 'Please sign in again.');
    const user = await r.json(); if (!user || !user.id) throw fail(401, 'unauthorized', 'Please sign in again.');
    const mem = (await rest('members', 'user_id=eq.' + enc(user.id) + '&select=id,role,company_id,name,email'))[0];
    if (!mem) throw fail(403, 'forbidden', 'This account is not part of a workspace.');
    const company = (await rest('companies', 'id=eq.' + enc(mem.company_id) + '&select=*'))[0];
    if (!company) throw fail(403, 'forbidden', 'Workspace not found.');
    return { user, member: mem, company };
  }
  const needRole = (ctx, roles) => { if (roles.indexOf(ctx.member.role) < 0) throw fail(403, 'forbidden', 'Your role does not allow this.'); };
  function isWritable(c) {
    if (c.status === 'expired') return false;
    if (c.status === 'trial') return !c.trial_ends_at || c.trial_ends_at >= today();
    if (c.status === 'canceled') return !c.ends_on || c.ends_on >= today();
    return true;
  }
  const checkPlan = (v) => { if (['starter', 'growth', 'premium'].indexOf(v) < 0) throw fail(400, 'validation', 'Please fix the highlighted fields.', { fields: { plan: 'Choose a plan' } }); return v; };

  /* ---------- routes ---------- */
  const routes = {};

  routes['POST /api/team/invite'] = async (req, body) => {
    limit(req, 'invite', 20, 60000);
    const ctx = await requireUser(req); needRole(ctx, ['owner', 'admin']);
    if (ctx.company.plan !== 'premium') throw fail(402, 'plan', 'Team roles are part of the Premium plan.', { requiredPlan: 'premium' });
    if (!isWritable(ctx.company)) throw fail(403, 'trial_expired', 'Your trial or plan has ended. Subscribe to keep making changes.');
    const email = String(body.email || '').trim().toLowerCase(), role = body.role;
    const fields = {}; if (!isEmail(email)) fields.email = 'Enter a valid email address'; if (['admin', 'accountant', 'viewer'].indexOf(role) < 0) fields.role = 'Choose a role';
    if (Object.keys(fields).length) throw fail(400, 'validation', 'Please fix the highlighted fields.', { fields });
    const dup = await rest('members', 'email=eq.' + enc(email) + '&select=id,company_id');
    if (dup.length) throw fail(400, 'validation', 'Please fix the highlighted fields.', { fields: { email: dup.some((d) => d.company_id === ctx.company.id) ? 'That person is already on the team' : 'That email already has a Cashpro account or a pending invite' } });
    const name = email.split('@')[0].slice(0, 60);
    const row = (await rest('members', '', { method: 'POST', headers: { Prefer: 'return=representation' }, body: { company_id: ctx.company.id, name, email, role, status: 'invited' } }))[0];
    const redirect = cfg.siteUrl ? '?redirect_to=' + enc(cfg.siteUrl + '/pages/reset-password.html') : '';
    const inv = await sbCall('/auth/v1/invite' + redirect, { method: 'POST', body: { email, data: { name } } });
    if (!inv.ok) {
      await rest('members', 'id=eq.' + enc(row.id), { method: 'DELETE' });
      if (inv.status === 422 || inv.status === 409) throw fail(400, 'validation', 'Please fix the highlighted fields.', { fields: { email: 'That email already has a Cashpro account' } });
      console.error('Invite failed', inv.status, JSON.stringify(inv.data)); throw fail(502, 'server', 'The invitation email could not be sent. Please try again.');
    }
    return { member: { id: row.id, userId: null, name, email, role, status: 'invited', joinedAt: null } };
  };

  async function portal(ctx) {
    const link = (await rest('billing_links', 'company_id=eq.' + enc(ctx.company.id) + '&select=*'))[0];
    if (!link || !link.stripe_customer_id) throw fail(409, 'conflict', 'There is no billing account yet. Subscribe first.');
    const s = await stripe('POST', '/v1/billing_portal/sessions', { customer: link.stripe_customer_id, return_url: cfg.siteUrl + '/app/billing.html' });
    return { url: s.url };
  }
  routes['POST /api/billing/checkout'] = async (req, body) => {
    limit(req, 'billing', 20, 60000);
    const ctx = await requireUser(req); needRole(ctx, ['owner', 'admin']);
    const plan = checkPlan(body.plan), cycle = body.cycle === 'yearly' ? 'yearly' : 'monthly', price = priceFor(plan, cycle);
    if (!price) throw fail(503, 'server', 'This plan is not available to buy yet.');
    const link = (await rest('billing_links', 'company_id=eq.' + enc(ctx.company.id) + '&select=*'))[0];
    if (link && link.stripe_subscription_id && (ctx.company.status === 'active' || ctx.company.status === 'past_due')) return portal(ctx);   /* already paying: change plan in the portal */
    let customer = link && link.stripe_customer_id;
    if (!customer) {
      customer = (await stripe('POST', '/v1/customers', { email: ctx.user.email, name: ctx.company.name, metadata: { company_id: ctx.company.id } })).id;
      await rest('billing_links', 'on_conflict=company_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: { company_id: ctx.company.id, stripe_customer_id: customer } });
    }
    const s = await stripe('POST', '/v1/checkout/sessions', {
      mode: 'subscription', customer, client_reference_id: ctx.company.id, line_items: [{ price, quantity: 1 }],
      success_url: cfg.siteUrl + '/app/billing.html?checkout=success', cancel_url: cfg.siteUrl + '/app/billing.html?checkout=cancelled',
      allow_promotion_codes: 'true', subscription_data: { metadata: { company_id: ctx.company.id } }
    });
    return { url: s.url };
  };
  routes['POST /api/billing/plan'] = async (req, body) => {    /* only while on the free trial: nothing is charged yet */
    limit(req, 'billing', 20, 60000);
    const ctx = await requireUser(req); needRole(ctx, ['owner', 'admin']);
    if (ctx.company.status !== 'trial') throw fail(409, 'conflict', 'Use the billing portal to change a paid plan.');
    const plan = checkPlan(body.plan), cycle = body.cycle === 'yearly' ? 'yearly' : 'monthly';
    await rest('companies', 'id=eq.' + enc(ctx.company.id), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { plan, cycle } });
    return { ok: true };
  };
  routes['POST /api/billing/portal'] = async (req) => { limit(req, 'billing', 20, 60000); const ctx = await requireUser(req); needRole(ctx, ['owner', 'admin']); return portal(ctx); };

  routes['POST /api/contact'] = async (req, body) => {
    limit(req, 'contact', 5, 60000);
    if (body.payload && body.payload.website) return { id: 'ok' };                       /* honeypot */
    const type = body.type === 'demo' ? 'demo' : body.type === 'contact' ? 'contact' : null; if (!type) throw fail(400, 'validation', 'Unknown form.');
    const p = body.payload || {}, v = (k) => String(p[k] || '').trim(), fields = {};
    const need = (k, label, min, max) => { if (!v(k)) fields[k] = label + ' is required'; else if (v(k).length < min) fields[k] = label + ' must be at least ' + min + ' characters'; else if (v(k).length > max) fields[k] = label + ' is too long'; };
    need('name', 'Name', 2, 80); if (!v('email')) fields.email = 'Email is required'; else if (!isEmail(v('email'))) fields.email = 'Enter a valid email address';
    if (type === 'contact') need('message', 'Message', 10, 1000); else need('company', 'Company', 2, 80);
    if (Object.keys(fields).length) throw fail(400, 'validation', 'Please fix the highlighted fields.', { fields });
    const since = new Date(Date.now() - 600000).toISOString(), recent = await rest('submissions', 'created_at=gte.' + enc(since) + '&select=id&limit=40');
    if (recent.length >= 30) throw fail(429, 'locked', 'We are receiving a lot of messages right now. Please try again in a few minutes.', { retryAfter: 600 });
    const clean = {}; ['name', 'email', 'topic', 'message', 'company', 'teamSize'].forEach((k) => { if (v(k)) clean[k] = v(k).slice(0, 1000); });
    await rest('submissions', '', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: { type, payload: clean } });
    return { id: 'ok' };
  };

  routes['POST /api/workspace/delete'] = async (req, body) => {
    limit(req, 'delete', 5, 60000);
    const ctx = await requireUser(req); needRole(ctx, ['owner']);
    const pw = String(body.password || ''); if (!pw) throw fail(400, 'validation', 'Please fix the highlighted fields.', { fields: { password: 'Enter your password' } });
    const chk = await sbCall('/auth/v1/token?grant_type=password', { method: 'POST', key: cfg.anonKey, body: { email: ctx.user.email, password: pw } });
    if (!chk.ok) throw fail(400, 'validation', 'Please fix the highlighted fields.', { fields: { password: 'That password is incorrect' } });
    const link = (await rest('billing_links', 'company_id=eq.' + enc(ctx.company.id) + '&select=*'))[0];
    if (link && link.stripe_subscription_id && cfg.stripeKey) { try { await stripe('DELETE', '/v1/subscriptions/' + enc(link.stripe_subscription_id)); } catch (e) { /* already ended */ } }
    const ids = await rest('rpc/delete_workspace', '', { method: 'POST', body: { p_company: ctx.company.id } });
    for (const x of (Array.isArray(ids) ? ids : [])) {
      const uid = typeof x === 'string' ? x : x && (x.delete_workspace || x.user_id); if (!uid) continue;
      await sbCall('/auth/v1/admin/users/' + enc(uid), { method: 'DELETE' });
    }
    return { ok: true };
  };

  /* ---------- Stripe webhook: keeps the company's plan and status in step with payments ---------- */
  function verifySignature(raw, header) {
    if (!cfg.webhookSecret) throw fail(503, 'server', 'Webhook secret is not set.');
    const parts = String(header || '').split(',').map((s) => s.trim().split('=')), t = (parts.filter((p) => p[0] === 't')[0] || [])[1], sigs = parts.filter((p) => p[0] === 'v1').map((p) => p[1]);
    if (!t || !sigs.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) throw fail(400, 'invalid', 'Bad signature.');
    const want = crypto.createHmac('sha256', cfg.webhookSecret).update(t + '.' + raw).digest('hex');
    if (!sigs.some((s) => s.length === want.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want)))) throw fail(400, 'invalid', 'Bad signature.');
  }
  async function companyFor(customerId, hint) {
    if (hint) return hint;
    if (!customerId) return null;
    const l = (await rest('billing_links', 'stripe_customer_id=eq.' + enc(customerId) + '&select=company_id'))[0]; return l ? l.company_id : null;
  }
  async function syncSubscription(subId, hint) {
    const sub = await stripe('GET', '/v1/subscriptions/' + enc(subId), { expand: ['default_payment_method'] });
    const cid = await companyFor(sub.customer, sub.metadata && sub.metadata.company_id || hint); if (!cid) return;
    const item = sub.items && sub.items.data && sub.items.data[0], pl = item && item.price ? planFromPrice(item.price.id) : null;
    const endTs = sub.current_period_end || (item && item.current_period_end), endDate = endTs ? new Date(endTs * 1000).toISOString().slice(0, 10) : null;
    let patch = null;
    if (sub.status === 'canceled') patch = { status: 'expired', ends_on: today(), next_billing: null };
    else if (sub.cancel_at_period_end || sub.cancel_at) patch = { status: 'canceled', ends_on: endDate, next_billing: null };
    else if (sub.status === 'active' || sub.status === 'trialing') patch = { status: 'active', ends_on: null, next_billing: endDate };
    else if (sub.status === 'past_due' || sub.status === 'unpaid') patch = { status: 'past_due', next_billing: endDate };
    if (!patch) return;
    if (pl) { patch.plan = pl.plan; patch.cycle = pl.cycle; }
    const pm = sub.default_payment_method && sub.default_payment_method.card; if (pm) patch.payment_method = { brand: pm.brand ? pm.brand.charAt(0).toUpperCase() + pm.brand.slice(1) : 'Card', last4: pm.last4 };
    await rest('billing_links', 'on_conflict=company_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: { company_id: cid, stripe_customer_id: sub.customer, stripe_subscription_id: sub.id } });
    await rest('companies', 'id=eq.' + enc(cid), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: patch });
  }
  async function handleEvent(ev) {
    const o = ev.data && ev.data.object || {};
    if (ev.type === 'checkout.session.completed') {
      if (o.mode === 'subscription' && o.subscription && o.client_reference_id) {
        await rest('billing_links', 'on_conflict=company_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: { company_id: o.client_reference_id, stripe_customer_id: o.customer, stripe_subscription_id: o.subscription } });
        await syncSubscription(o.subscription, o.client_reference_id);
      }
    } else if (ev.type === 'customer.subscription.created' || ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted') {
      await syncSubscription(o.id);
    } else if (ev.type === 'invoice.paid') {
      const cid = await companyFor(o.customer, o.subscription_details && o.subscription_details.metadata && o.subscription_details.metadata.company_id); if (!cid) return;
      const line = o.lines && o.lines.data && o.lines.data[0], priceId = line && (line.price && line.price.id || line.pricing && line.pricing.price_details && line.pricing.price_details.price);
      let pl = priceId ? planFromPrice(priceId) : null;
      if (!pl) { const c = (await rest('companies', 'id=eq.' + enc(cid) + '&select=plan,cycle'))[0]; pl = c ? { plan: c.plan, cycle: c.cycle } : { plan: 'growth', cycle: 'monthly' }; }
      await rest('invoices', 'on_conflict=stripe_invoice_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: { company_id: cid, date: today(), amount: (o.amount_paid || 0) / 100, plan: pl.plan, cycle: pl.cycle, status: 'paid', stripe_invoice_id: o.id } });
    } else if (ev.type === 'invoice.payment_failed') {
      const cid = await companyFor(o.customer); if (cid) await rest('companies', 'id=eq.' + enc(cid) + '&status=eq.active', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { status: 'past_due' } });
    }
  }

  /* ---------- http plumbing ---------- */
  function parsedBody(req) {                       /* only used if the platform already consumed the stream */
    const b = req.body; if (b === undefined || b === null) return '';
    if (typeof b === 'string') return b; if (Buffer.isBuffer(b)) return b.toString('utf8'); return JSON.stringify(b);
  }
  function readBody(req, max) {
    if (req.readableEnded) return Promise.resolve(parsedBody(req));
    return new Promise((resolve, reject) => {
      const chunks = []; let n = 0;
      req.on('data', (c) => { n += c.length; if (n > max) { reject(fail(413, 'validation', 'That request is too large.')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); req.on('error', reject);
    });
  }
  function send(res, status, obj, headers) {
    const body = JSON.stringify(obj);
    res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }, headers || {}));
    res.end(body);
  }
  const handle = async (req, res) => {
    const origin = req.headers.origin, cors = {};
    if (origin && cfg.origins.indexOf(origin) >= 0) Object.assign(cors, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' });
    try {
      if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
      let path = new URL(req.url, 'http://x').pathname;
      if (path.indexOf('/api/') !== 0 && path !== '/api') {          /* some hosts hand a catch-all function the route in req.query */
        const q = req.query && (req.query.path || req.query.slug); path = '/api/' + [].concat(q || []).join('/');
      }
      if (req.method === 'GET' && path === '/api/health') return send(res, 200, { ok: true }, cors);
      limit(req, 'all', 240, 60000);
      if (req.method === 'POST' && path === '/api/stripe/webhook') {
        const raw = await readBody(req, 1e6); verifySignature(raw, req.headers['stripe-signature']);
        let ev; try { ev = JSON.parse(raw); } catch (e) { throw fail(400, 'invalid', 'Bad payload.'); }
        await handleEvent(ev); return send(res, 200, { received: true });
      }
      const h = routes[req.method + ' ' + path]; if (!h) throw fail(404, 'not_found', 'Not found.');
      const text = await readBody(req, 100000); let body = {}; if (text) { try { body = JSON.parse(text); } catch (e) { throw fail(400, 'validation', 'Bad request.'); } }
      if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
      return send(res, 200, await h(req, body), cors);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, Object.assign({ code: e.code, message: e.message }, e.extra), cors);
      console.error('Unexpected error:', e); return send(res, 500, { code: 'server', message: 'Something went wrong. Please try again.' }, cors);
    }
  };
  const server = http.createServer(handle); server.handle = handle;
  return server;
}

module.exports = { createApp, readConfig };

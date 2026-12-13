'use strict';
const test = require('node:test'), assert = require('node:assert'), crypto = require('crypto');
const { createApp, readConfig } = require('../../api/_lib/app.js');
const { fakeSupabase, fakeStripe } = require('./stubs');

const SECRET = 'whsec_test', SITE = 'https://cashpro.test';
let sb, stp, app, base;
const plus = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const call = async (path, body, token, headers) => { const r = await fetch(base + path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}, headers || {}), body: JSON.stringify(body || {}) }); let j = {}; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; };
function seed(id, plan, role, status, extra) {
  const cid = 'c_' + id; sb.st.tables.companies.push(Object.assign({ id: cid, name: 'Co ' + id, plan, cycle: 'monthly', status: status || 'trial', trial_ends_at: plus(10), ends_on: null }, extra || {}));
  sb.st.tables.members.push({ id: 'm_' + id, company_id: cid, user_id: 'u_' + id, name: 'P ' + id, email: id + '@x.dev', role });
  sb.st.tokens['tok_' + id] = { id: 'u_' + id, email: id + '@x.dev' }; sb.st.passwords[id + '@x.dev'] = 'Passw0rd!'; return cid;
}
function webhook(ev, secret, ts) {
  const raw = JSON.stringify(ev), t = ts || Math.floor(Date.now() / 1000), sig = crypto.createHmac('sha256', secret || SECRET).update(t + '.' + raw).digest('hex');
  return fetch(base + '/api/stripe/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': 't=' + t + ',v1=' + sig }, body: raw });
}
test.before(async () => {
  sb = fakeSupabase(); stp = fakeStripe(); const sp = await sb.start(), tp = await stp.start();
  const cfg = readConfig({ SUPABASE_URL: 'http://127.0.0.1:' + sp, SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_API_BASE: 'http://127.0.0.1:' + tp, STRIPE_WEBHOOK_SECRET: SECRET, SITE_URL: SITE,
    STRIPE_PRICE_GROWTH_MONTHLY: 'price_g_m', STRIPE_PRICE_GROWTH_YEARLY: 'price_g_y', STRIPE_PRICE_PREMIUM_MONTHLY: 'price_p_m', STRIPE_PRICE_STARTER_MONTHLY: 'price_s_m' });
  app = createApp(cfg); await new Promise((r) => app.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + app.address().port;
});
test.after(() => { app.closeAllConnections(); app.close(); sb.stop(); stp.stop(); });

test('health and CORS', async () => {
  assert.equal((await fetch(base + '/api/health')).status, 200);
  const ok = await fetch(base + '/api/contact', { method: 'OPTIONS', headers: { Origin: SITE } }); assert.equal(ok.status, 204); assert.equal(ok.headers.get('access-control-allow-origin'), SITE);
  const bad = await fetch(base + '/api/contact', { method: 'OPTIONS', headers: { Origin: 'https://evil.test' } }); assert.equal(bad.headers.get('access-control-allow-origin'), null);
});
test('public config says whether Stripe is in test mode', async () => {
  const r = await fetch(base + '/api/config'); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { stripe: 'test' });
});
test('endpoints need a valid login', async () => {
  assert.equal((await call('/api/team/invite', { email: 'a@b.co', role: 'viewer' })).status, 401);
  assert.equal((await call('/api/billing/portal', {}, 'wrong')).status, 401);
  assert.equal((await call('/api/nope', {}, 'x')).status, 404);
});
test('invite: owner on Premium', async () => {
  const cid = seed('own', 'premium', 'owner');
  const r = await call('/api/team/invite', { email: 'New.Person@X.dev', role: 'accountant' }, 'tok_own');
  assert.equal(r.status, 200); assert.equal(r.body.member.email, 'new.person@x.dev'); assert.equal(r.body.member.status, 'invited');
  assert.ok(sb.st.tables.members.find((m) => m.email === 'new.person@x.dev' && m.company_id === cid && m.status === 'invited'));
  assert.equal(sb.st.invites[0].redirect, SITE + '/pages/reset-password.html');
  const dup = await call('/api/team/invite', { email: 'new.person@x.dev', role: 'viewer' }, 'tok_own'); assert.equal(dup.status, 400); assert.ok(dup.body.fields.email);
  assert.equal((await call('/api/team/invite', { email: 'nope', role: 'boss' }, 'tok_own')).body.fields.role, 'Choose a role');
});
test('invite: rolled back when the email already has a login', async () => {
  sb.st.registered.add('taken@x.dev'); const before = sb.st.tables.members.length;
  const r = await call('/api/team/invite', { email: 'taken@x.dev', role: 'viewer' }, 'tok_own');
  assert.equal(r.status, 400); assert.ok(r.body.fields.email); assert.equal(sb.st.tables.members.length, before);
});
test('invite: plan and role are enforced', async () => {
  seed('gro', 'growth', 'owner'); seed('adm', 'premium', 'accountant'); seed('exp', 'premium', 'owner', 'trial', { trial_ends_at: plus(-2) });
  assert.equal((await call('/api/team/invite', { email: 'a@b.co', role: 'viewer' }, 'tok_gro')).status, 402);
  assert.equal((await call('/api/team/invite', { email: 'a@b.co', role: 'viewer' }, 'tok_adm')).status, 403);
  const e = await call('/api/team/invite', { email: 'a@b.co', role: 'viewer' }, 'tok_exp'); assert.equal(e.status, 403); assert.equal(e.body.code, 'trial_expired');
});
test('checkout: creates customer, link and a Stripe session', async () => {
  const cid = seed('chk', 'growth', 'owner');
  const r = await call('/api/billing/checkout', { plan: 'growth', cycle: 'yearly' }, 'tok_chk');
  assert.equal(r.status, 200); assert.match(r.body.url, /^https:\/\/checkout\.stripe\.test/);
  const s = stp.st.sessions.at(-1).params; assert.equal(s['line_items[0][price]'], 'price_g_y'); assert.equal(s.client_reference_id, cid); assert.equal(s['subscription_data[metadata][company_id]'], cid);
  assert.equal(s.success_url, SITE + '/app/billing.html?checkout=success');
  assert.equal(sb.st.tables.billing_links.find((l) => l.company_id === cid).stripe_customer_id, stp.st.customers.at(-1).id);
  assert.equal((await call('/api/billing/checkout', { plan: 'starter', cycle: 'yearly' }, 'tok_chk')).status, 503);   /* no price configured */
  assert.equal((await call('/api/billing/checkout', { plan: 'gold' }, 'tok_chk')).status, 400);
  assert.equal((await call('/api/billing/checkout', { plan: 'growth' }, 'tok_adm')).status, 403);
});
test('plan switch is free only during the trial; portal needs a billing account', async () => {
  const cid = seed('pln', 'starter', 'admin');
  assert.equal((await call('/api/billing/plan', { plan: 'premium', cycle: 'yearly' }, 'tok_pln')).status, 200);
  const co = sb.st.tables.companies.find((c) => c.id === cid); assert.equal(co.plan, 'premium'); assert.equal(co.cycle, 'yearly');
  assert.equal((await call('/api/billing/portal', {}, 'tok_pln')).status, 409);
  co.status = 'active'; assert.equal((await call('/api/billing/plan', { plan: 'growth' }, 'tok_pln')).status, 409);
  sb.st.tables.billing_links.push({ company_id: cid, stripe_customer_id: 'cus_x', stripe_subscription_id: 'sub_x' });
  assert.match((await call('/api/billing/portal', {}, 'tok_pln')).body.url, /billing\.stripe\.test/);
  assert.match((await call('/api/billing/checkout', { plan: 'growth', cycle: 'monthly' }, 'tok_pln')).body.url, /billing\.stripe\.test/);   /* already paying: goes to the portal */
});
test('contact form: validation, honeypot, rate limit', async () => {
  assert.equal((await call('/api/contact', { type: 'contact', payload: { name: 'A', email: 'bad', message: 'short' } })).body.fields.email, 'Enter a valid email address');
  assert.equal((await call('/api/contact', { type: 'demo', payload: { name: 'Ann Lee', email: 'ann@x.co', company: 'Acme' } })).status, 200);
  assert.equal((await call('/api/contact', { type: 'contact', payload: { name: 'Bot Bot', email: 'b@x.co', message: 'hello there friend', website: 'spam' } })).status, 200);
  assert.equal(sb.st.tables.submissions.length, 1);
  assert.equal(sb.st.tables.submissions[0].payload.company, 'Acme');
  assert.equal((await call('/api/contact', { type: 'weird', payload: {} })).status, 400);
  let last; for (let i = 0; i < 6; i++) last = await call('/api/contact', { type: 'weird', payload: {} }); assert.equal(last.status, 429);
});
test('delete workspace: owner only, password checked, users removed, subscription cancelled', async () => {
  const cid = seed('del', 'premium', 'owner'); sb.st.tables.members.push({ id: 'm_del2', company_id: cid, user_id: 'u_del2', email: 'd2@x.dev', role: 'viewer' });
  sb.st.tables.billing_links.push({ company_id: cid, stripe_customer_id: 'cus_d', stripe_subscription_id: 'sub_d' });
  assert.equal((await call('/api/workspace/delete', { password: 'Passw0rd!' }, 'tok_adm')).status, 403);
  assert.equal((await call('/api/workspace/delete', { password: 'wrong' }, 'tok_del')).body.fields.password, 'That password is incorrect');
  assert.equal(sb.st.rpc.length, 0);
  assert.equal((await call('/api/workspace/delete', { password: 'Passw0rd!' }, 'tok_del')).status, 200);
  assert.deepEqual(sb.st.rpc, [cid]); assert.deepEqual(sb.st.deletedUsers.sort(), ['u_del', 'u_del2']); assert.deepEqual(stp.st.canceled, ['sub_d']);
});

test('webhook: signature is required', async () => {
  const ev = { type: 'invoice.paid', data: { object: {} } };
  assert.equal((await webhook(ev, 'wrong_secret')).status, 400);
  assert.equal((await webhook(ev, SECRET, Math.floor(Date.now() / 1000) - 3600)).status, 400);
  assert.equal((await fetch(base + '/api/stripe/webhook', { method: 'POST', body: '{}' })).status, 400);
  assert.equal((await webhook(ev)).status, 200);
});
test('webhook: checkout, subscription changes, invoices, failed payment', async () => {
  const cid = seed('wh', 'growth', 'owner'), end = Math.floor(Date.now() / 1000) + 30 * 864e2, endDate = new Date(end * 1000).toISOString().slice(0, 10);
  const sub = (o) => Object.assign({ id: 'sub_wh', customer: 'cus_wh', status: 'active', cancel_at_period_end: false, current_period_end: end, metadata: { company_id: cid }, items: { data: [{ price: { id: 'price_p_m' } }] },
    default_payment_method: { card: { brand: 'visa', last4: '4242' } } }, o || {});
  stp.st.subs.sub_wh = sub();
  await webhook({ type: 'checkout.session.completed', data: { object: { mode: 'subscription', customer: 'cus_wh', subscription: 'sub_wh', client_reference_id: cid } } });
  let co = sb.st.tables.companies.find((c) => c.id === cid);
  assert.deepEqual([co.status, co.plan, co.cycle, co.next_billing, co.ends_on], ['active', 'premium', 'monthly', endDate, null]); assert.deepEqual(co.payment_method, { brand: 'Visa', last4: '4242' });
  assert.equal(sb.st.tables.billing_links.find((l) => l.company_id === cid).stripe_subscription_id, 'sub_wh');
  stp.st.subs.sub_wh = sub({ cancel_at_period_end: true });
  await webhook({ type: 'customer.subscription.updated', data: { object: { id: 'sub_wh' } } });
  assert.deepEqual([co.status, co.ends_on, co.next_billing], ['canceled', endDate, null]);
  stp.st.subs.sub_wh = sub();
  await webhook({ type: 'customer.subscription.updated', data: { object: { id: 'sub_wh' } } });
  assert.deepEqual([co.status, co.ends_on], ['active', null]);
  const inv = { type: 'invoice.paid', data: { object: { id: 'in_1', customer: 'cus_wh', amount_paid: 7900, lines: { data: [{ price: { id: 'price_p_m' } }] } } } };
  await webhook(inv); await webhook(inv);
  const invs = sb.st.tables.invoices.filter((i) => i.company_id === cid); assert.equal(invs.length, 1); assert.deepEqual([invs[0].amount, invs[0].plan, invs[0].status], [79, 'premium', 'paid']);
  await webhook({ type: 'invoice.payment_failed', data: { object: { customer: 'cus_wh' } } }); assert.equal(co.status, 'past_due');
  stp.st.subs.sub_wh = sub({ status: 'canceled' });
  await webhook({ type: 'customer.subscription.deleted', data: { object: { id: 'sub_wh' } } }); assert.equal(co.status, 'expired');
});

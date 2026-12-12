'use strict';
/* Calls the Vercel entry file (api/[...path].js) the way Vercel does, against the same stand-ins. */
const test = require('node:test'), assert = require('node:assert'), http = require('http'), crypto = require('crypto'), path = require('path');
const { fakeSupabase, fakeStripe } = require('./stubs');
const ENTRY = path.join(__dirname, '..', '..', 'api', '[...path].js'), SECRET = 'whsec_v', SITE = 'https://cashpro.test';
let sb, stp, wrap, base, mode = 'normal';
const fresh = () => { delete require.cache[require.resolve(ENTRY)]; delete require.cache[require.resolve('../../api/_lib/app.js')]; return require(ENTRY); };

test.before(async () => {
  sb = fakeSupabase(); stp = fakeStripe(); const sp = await sb.start(), tp = await stp.start();
  Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:' + sp, SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_API_BASE: 'http://127.0.0.1:' + tp,
    STRIPE_WEBHOOK_SECRET: SECRET, SITE_URL: SITE, STRIPE_PRICE_GROWTH_MONTHLY: 'price_g_m', TRUST_PROXY: '1' });
  let handler = fresh();
  wrap = http.createServer(async (req, res) => {
    if (mode === 'query') { const p = new URL(req.url, 'http://x').pathname.replace(/^\/api\//, ''); req.query = { path: p.split('/') }; req.url = '/'; }          /* route handed over in req.query */
    if (mode === 'preparsed') { const chunks = []; for await (const c of req) chunks.push(c); req.body = Buffer.concat(chunks); Object.defineProperty(req, 'readableEnded', { value: true }); }   /* platform already read the body */
    if (mode === 'missing') handler = fresh();
    return handler(req, res);
  });
  await new Promise((r) => wrap.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + wrap.address().port;
});
test.after(() => { wrap.closeAllConnections(); wrap.close(); sb.stop(); stp.stop(); });

test('entry answers /api/health', async () => { mode = 'normal'; const r = await fetch(base + '/api/health'); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true }); });
test('route can arrive in req.query', async () => { mode = 'query'; const r = await fetch(base + '/api/health'); assert.equal(r.status, 200); mode = 'normal'; });
test('missing settings give a clear 503, not a crash', async () => {
  const keep = process.env.SUPABASE_URL; delete process.env.SUPABASE_URL; mode = 'missing';
  const r = await fetch(base + '/api/health'); assert.equal(r.status, 503); assert.equal((await r.json()).code, 'server');
  process.env.SUPABASE_URL = keep; mode = 'normal';
});
test('contact form works when the platform already read the body', async () => {
  mode = 'preparsed';
  const r = await fetch(base + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '9.9.9.1' }, body: JSON.stringify({ type: 'demo', payload: { name: 'Ann Lee', email: 'ann@x.co', company: 'Acme' } }) });
  assert.equal(r.status, 200); assert.equal(sb.st.tables.submissions.length, 1);
});
test('Stripe signature still verifies on a pre-read body', async () => {
  mode = 'preparsed'; const raw = JSON.stringify({ type: 'invoice.paid', data: { object: {} } }), t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', SECRET).update(t + '.' + raw).digest('hex');
  const ok = await fetch(base + '/api/stripe/webhook', { method: 'POST', headers: { 'Stripe-Signature': 't=' + t + ',v1=' + sig }, body: raw }); assert.equal(ok.status, 200);
  const bad = await fetch(base + '/api/stripe/webhook', { method: 'POST', headers: { 'Stripe-Signature': 't=' + t + ',v1=' + sig.replace(/.$/, '0') }, body: raw }); assert.equal(bad.status, 400);
});
test('contact form has a shared spam cap that works across serverless instances', async () => {
  mode = 'normal'; sb.st.tables.submissions = Array.from({ length: 30 }, (_, i) => ({ id: 's' + i, type: 'contact', payload: {} }));
  const r = await fetch(base + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '9.9.9.2' }, body: JSON.stringify({ type: 'demo', payload: { name: 'Ann Lee', email: 'ann@x.co', company: 'Acme' } }) });
  assert.equal(r.status, 429); assert.equal((await r.json()).code, 'locked');
});

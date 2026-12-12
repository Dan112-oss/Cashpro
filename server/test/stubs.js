/* Stand-ins for Supabase (auth + REST) and Stripe, so the server can be tested without internet. They copy only the parts the server uses. */
'use strict';
const http = require('http'), crypto = require('crypto');
const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const readAll = (req) => new Promise((r) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => r(s)); });
const json = (res, status, obj) => { const b = obj === undefined ? '' : JSON.stringify(obj); res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(b); };

function fakeSupabase() {
  const st = { tables: { members: [], companies: [], billing_links: [], invoices: [], submissions: [] }, tokens: {}, passwords: {}, registered: new Set(), invites: [], deletedUsers: [], rpc: [], calls: [] };
  const match = (row, params) => { for (const [k, v] of params) { if (['select', 'on_conflict', 'order', 'limit'].includes(k)) continue; const m = /^eq\.(.*)$/.exec(v); if (m && String(row[k]) !== m[1]) return false; } return true; };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), body = await readAll(req), j = body ? JSON.parse(body) : undefined; st.calls.push(req.method + ' ' + u.pathname);
    if (u.pathname === '/auth/v1/user') { const t = (req.headers.authorization || '').replace('Bearer ', ''), user = st.tokens[t]; return user ? json(res, 200, user) : json(res, 401, { msg: 'bad jwt' }); }
    if (u.pathname === '/auth/v1/invite') { if (st.registered.has(j.email)) return json(res, 422, { msg: 'A user with this email address has already been registered' }); st.invites.push({ email: j.email, redirect: u.searchParams.get('redirect_to') }); return json(res, 200, { id: 'u_' + j.email }); }
    if (u.pathname === '/auth/v1/token') { return st.passwords[j.email] === j.password ? json(res, 200, { access_token: 'x' }) : json(res, 400, { msg: 'Invalid login credentials' }); }
    const du = /^\/auth\/v1\/admin\/users\/(.+)$/.exec(u.pathname); if (du && req.method === 'DELETE') { st.deletedUsers.push(du[1]); return json(res, 200, {}); }
    if (u.pathname === '/rest/v1/rpc/delete_workspace') { const cid = j.p_company; st.rpc.push(cid); const ids = st.tables.members.filter((m) => m.company_id === cid && m.user_id).map((m) => m.user_id);
      st.tables.members = st.tables.members.filter((m) => m.company_id !== cid); st.tables.companies = st.tables.companies.filter((c) => c.id !== cid); return json(res, 200, ids); }
    const t = /^\/rest\/v1\/(\w+)$/.exec(u.pathname); if (!t || !st.tables[t[1]]) return json(res, 404, { message: 'no table' });
    const rows = st.tables[t[1]], params = [...u.searchParams], pref = req.headers.prefer || '';
    if (req.method === 'GET') return json(res, 200, rows.filter((r) => match(r, params)));
    if (req.method === 'POST') {
      const list = Array.isArray(j) ? j : [j], out = [], key = u.searchParams.get('on_conflict');
      for (const r of list) {
        const ex = key ? rows.find((x) => x[key] !== undefined && x[key] === r[key]) : null;
        if (ex) { if (pref.includes('merge-duplicates')) Object.assign(ex, r); continue; }
        const row = Object.assign({ id: crypto.randomUUID() }, r); rows.push(row); out.push(row);
      }
      return pref.includes('representation') ? json(res, 201, out) : json(res, 201);
    }
    if (req.method === 'PATCH') { rows.filter((r) => match(r, params)).forEach((r) => Object.assign(r, j)); return json(res, 204); }
    if (req.method === 'DELETE') { st.tables[t[1]] = rows.filter((r) => !match(r, params)); return json(res, 204); }
    json(res, 405, {});
  });
  return { st, start: async () => { st.port = await listen(srv); return st.port; }, stop: () => { srv.closeAllConnections(); srv.close(); } };
}

function fakeStripe() {
  const st = { customers: [], sessions: [], portals: [], subs: {}, canceled: [], calls: [] };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), body = new URLSearchParams(await readAll(req)); st.calls.push(req.method + ' ' + u.pathname);
    if (!(req.headers.authorization || '').startsWith('Bearer sk_test')) return json(res, 401, { error: { message: 'no key' } });
    if (u.pathname === '/v1/customers') { const c = { id: 'cus_' + (st.customers.length + 1), email: body.get('email') }; st.customers.push(c); return json(res, 200, c); }
    if (u.pathname === '/v1/checkout/sessions') { const s = { id: 'cs_1', url: 'https://checkout.stripe.test/pay/cs_1', params: Object.fromEntries(body) }; st.sessions.push(s); return json(res, 200, s); }
    if (u.pathname === '/v1/billing_portal/sessions') { const s = { url: 'https://billing.stripe.test/p/1', params: Object.fromEntries(body) }; st.portals.push(s); return json(res, 200, s); }
    const sm = /^\/v1\/subscriptions\/(.+)$/.exec(u.pathname);
    if (sm && req.method === 'GET') return st.subs[sm[1]] ? json(res, 200, st.subs[sm[1]]) : json(res, 404, { error: { message: 'missing' } });
    if (sm && req.method === 'DELETE') { st.canceled.push(sm[1]); return json(res, 200, {}); }
    json(res, 404, { error: { message: 'unknown' } });
  });
  return { st, start: async () => { st.port = await listen(srv); return st.port; }, stop: () => { srv.closeAllConnections(); srv.close(); } };
}
module.exports = { fakeSupabase, fakeStripe };

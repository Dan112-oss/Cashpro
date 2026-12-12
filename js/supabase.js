/* CashPro Supabase backend  (js/supabase.js)
   Loaded on every page AFTER auth.js and api.js. When js/config.js says backend: 'supabase' it swaps the browser demo for
   your real Supabase project; when it says 'demo' this file does nothing.

   How it works: every API call loads the company's rows into the same in-memory shape the demo uses, runs the SAME tested
   logic (validation, plans, roles, forecasts, insights), then writes back only what changed. The database still re-checks
   every write (supabase/schema.sql), so the browser is never trusted. Things that need secrets (invites, Stripe, contact
   forms, deleting a workspace) go through the Node server in /server. The one-tap demo workspace stays in the browser. */
(function (w, d) {
  'use strict';
  var CP = w.CashPro, cfg = CP && CP.config;
  if (!CP || !cfg || cfg.backend !== 'supabase') return;
  var Err = CP.ApiError, D = CP.date, db = CP.db, auth = CP.auth, api = CP.api, html = d.documentElement;
  var KEY = 'cashpro-sb-auth', SNAP = 'sb-me';
  var demoAuth = {}; Object.keys(auth).forEach(function (k) { demoAuth[k] = auth[k]; });     /* the browser-demo originals */

  /* ids for new rows must be real UUIDs */
  CP.uid = function () {
    if (w.crypto && w.crypto.randomUUID) return w.crypto.randomUUID();
    var b = new Uint8Array(16); w.crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  };
  var fieldErr = function (fields) { return Err('validation', 'Please fix the highlighted fields.', { fields: fields }); };
  var norm = function (e) { return String(e || '').trim().toLowerCase(); };
  var initials = function (n) { var p = String(n || '?').trim().split(/\s+/); return ((p[0][0] || '?') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); };

  /* ---------------------------------------------------------------- Supabase client */
  var libP, clientP;
  function loadLib() {
    if (libP) return libP;
    libP = new Promise(function (res, rej) {
      if (w.supabase && w.supabase.createClient) return res(w.supabase);
      var s = d.createElement('script'); s.src = cfg.supabaseLib; s.onload = function () { res(w.supabase); };
      s.onerror = function () { rej(Err('network', 'Could not load the Supabase library. Check your connection.')); }; d.head.appendChild(s);
    });
    return libP;
  }
  function client() {
    return clientP || (clientP = loadLib().then(function (lib) {
      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) throw Err('config', 'Supabase is not configured yet. Fill in js/config.js.');
      try { if (/type=(recovery|invite)/.test(w.location.hash)) sessionStorage.setItem('cashpro-recovery', '1'); } catch (e) {}     /* the library clears the address, so note it first */
      var c = lib.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: KEY } });
      c.auth.onAuthStateChange(function (ev) {
        if (ev === 'PASSWORD_RECOVERY') try { sessionStorage.setItem('cashpro-recovery', '1'); } catch (e) {}
        if (ev === 'SIGNED_OUT') { setSnap(null); cache = null; }
      });
      return c;
    }));
  }
  function hasSession() { try { var s = JSON.parse(localStorage.getItem(KEY) || 'null'); return !!(s && (s.refresh_token || (s.expires_at && s.expires_at * 1000 > Date.now()))); } catch (e) { return false; } }
  var setSnap = function (me) { if (me) db.set(SNAP, me); else db.remove(SNAP); };
  var demoOn = function () { var u = demoAuth.current(); return !!(u && u.isDemo); };

  /* ---------------------------------------------------------------- errors */
  function mapError(e) {
    if (!e) return Err('server', 'Something went wrong.');
    if (e.name === 'ApiError') return e;
    var msg = String(e.message || ''), code = e.code, det = {}; try { det = JSON.parse(e.details || '{}'); } catch (x) {}
    if (e.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(msg)) return Err('network', 'Could not reach the server. Check your connection and try again.');
    if (code === '42501' || /row-level security|permission denied/i.test(msg)) return Err('forbidden', 'Your role does not allow this.');
    if (msg === 'approval_required') return Err('approval_required', 'Payments above ' + CP.fmt.money(det.threshold || 0) + ' need an approval first.', { threshold: det.threshold });
    if (msg === 'trial_expired') return Err('trial_expired', 'Your trial or plan has ended. Subscribe to keep making changes.');
    var m;
    if ((m = /^plan:(\w[\w-]*):(\w+)/.exec(msg))) return Err('plan', m[1] === 'accounts' ? 'Your plan includes up to ' + (det.limit || 'a limited number of') + ' accounts.' : 'This is part of the ' + CP.plans.get(m[2]).short + ' plan.', { feature: m[1], requiredPlan: m[2] });
    if ((m = /^conflict:(.*)/.exec(msg))) return Err('conflict', m[1]);
    if ((m = /^validation:(\w+):(.*)/.exec(msg))) { var f = {}; f[m[1]] = m[2]; return fieldErr(f); }
    if (code === '23503') return Err('conflict', 'This item is still in use by other records.');
    if (code === '23505') return Err('conflict', 'That already exists.');
    return Err('server', msg || 'Something went wrong. Please try again.');
  }
  function mapAuthError(e) {
    var msg = String(e && e.message || '');
    if (e && (e.name === 'TypeError' || /failed to fetch|network/i.test(msg))) return Err('network', 'Could not reach the server. Check your connection and try again.');
    if (/invalid login credentials/i.test(msg)) return Err('invalid', 'Incorrect email or password.');
    if (/email not confirmed/i.test(msg)) return Err('invalid', 'Please confirm your email address first. Check your inbox for the link.');
    if (/already registered|already been registered/i.test(msg)) return fieldErr({ email: 'An account with this email already exists. Log in instead.' });
    if (/password should|weak password/i.test(msg)) return fieldErr({ password: msg });
    if (e && (e.status === 429 || /rate limit|too many/i.test(msg))) return Err('locked', 'Too many attempts. Please wait a minute and try again.', { retryAfter: 60 });
    if (/expired|invalid.*(token|otp)|jwt/i.test(msg)) return Err('invalid', 'This link has expired. Request a new one.');
    return Err('invalid', msg || 'Something went wrong. Please try again.');
  }

  /* ---------------------------------------------------------------- who is signed in */
  function buildMe(user, m, co) {
    var status = co.status === 'past_due' ? 'active' : co.status;
    if (status === 'trial' && co.trial_ends_at && D.today() > co.trial_ends_at) status = 'expired';
    if (status === 'canceled' && co.ends_on && D.today() > co.ends_on) status = 'expired';
    CP.currency = (co.settings && co.settings.currency) || 'USD';
    return { id: user.id, name: m.name || user.email, email: user.email, role: m.role, initials: initials(m.name || user.email), companyId: co.id, companyName: co.name, plan: co.plan, status: status, isDemo: false };
  }
  async function loadMe(c, user) {
    var m = await c.from('members').select('*').eq('user_id', user.id).maybeSingle(); if (m.error) throw mapError(m.error); if (!m.data) return { me: null };
    var co = await c.from('companies').select('*').eq('id', m.data.company_id).single(); if (co.error) throw mapError(co.error);
    return { me: buildMe(user, m.data, co.data), member: m.data, company: co.data };
  }
  function goLogin() {
    var here = w.location.href.indexOf(CP.root) === 0 ? w.location.href.slice(CP.root.length) : '';
    w.location.replace(CP.url('pages/login.html') + (here ? '?next=' + encodeURIComponent(here) : ''));
  }
  function afterReady(me) {
    var mode = html.getAttribute('data-guard');
    if (mode === 'app') {
      if (!me) return goLogin();
      var roles = (html.getAttribute('data-roles') || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      if (roles.length && roles.indexOf(me.role) < 0) return w.location.replace(CP.url('app/dashboard.html') + '?denied=1');
      html.classList.add('cp-ok');
    } else if (mode === 'guest' && me) w.location.replace(CP.url('app/dashboard.html'));
  }
  async function sbReady() {
    var c = await client(), r = await c.auth.getSession(), s = r.data && r.data.session;
    if (s && localStorage.getItem('cashpro-sb-remember') === '0' && !sessionStorage.getItem('cashpro-sb-tab')) { await c.auth.signOut(); s = null; }
    if (!s) { setSnap(null); cache = null; afterReady(null); return null; }
    var l = await loadMe(c, s.user); setSnap(l.me); afterReady(l.me); return l.me;
  }

  /* ---------------------------------------------------------------- dataset <-> rows */
  var dropNulls = function (o) { Object.keys(o).forEach(function (k) { if (o[k] === null || o[k] === undefined) delete o[k]; }); return o; };      /* the demo leaves unset fields out */
  var num = function (v) { return v === null || v === undefined ? v : Number(v); };
  var SPEC = {
    accounts: { t: 'accounts', fromRow: function (r) { return { id: r.id, name: r.name, type: r.type, openingBalance: num(r.opening_balance) }; },
      toRow: function (a, cid) { return { id: a.id, company_id: cid, name: a.name, type: a.type, opening_balance: a.openingBalance }; }, keep: [] },
    transactions: { t: 'transactions', fromRow: function (r) { var x = { id: r.id, date: r.date, description: r.description, category: r.category, amount: num(r.amount), account: r.account_id, status: r.status }; if (r.approval_id) x.approvalId = r.approval_id; return x; },
      toRow: function (x, cid) { return { id: x.id, company_id: cid, account_id: x.account, date: x.date, description: x.description, category: x.category, amount: x.amount, status: x.status, approval_id: x.approvalId || null }; }, keep: ['approval_id'] },
    scheduled: { t: 'scheduled_payments', fromRow: function (r) { return dropNulls({ id: r.id, name: r.name, amount: num(r.amount), dueDate: r.due_date, category: r.category, recurring: r.recurring, status: r.status, paidOn: r.paid_on, lastTxnId: r.last_txn_id, prevDue: r.prev_due }); },
      toRow: function (s, cid) { return { id: s.id, company_id: cid, name: s.name, amount: s.amount, due_date: s.dueDate, category: s.category, recurring: s.recurring, status: s.status, paid_on: s.paidOn || null, last_txn_id: s.lastTxnId || null, prev_due: s.prevDue || null }; }, keep: [] },
    team: { t: 'members', fromRow: function (r) { return { id: r.id, userId: r.user_id, name: r.name, email: r.email, role: r.role, status: r.status, joinedAt: r.joined_at }; },
      toRow: function (m, cid) { return { id: m.id, company_id: cid, user_id: m.userId || null, name: m.name, email: m.email, role: m.role, status: m.status, joined_at: m.joinedAt || null }; }, keep: ['user_id', 'email', 'status', 'joined_at'], noInsert: true },
    approvals: { t: 'approvals', fromRow: function (r) { return { id: r.id, title: r.title, amount: num(r.amount), category: r.category, requestedBy: r.requested_by, requestedAt: r.requested_at, status: r.status, decidedBy: r.decided_by, decidedAt: r.decided_at, recorded: r.recorded_txn }; },
      toRow: function (a, cid) { return { id: a.id, company_id: cid, title: a.title, amount: a.amount, category: a.category, requested_by: a.requestedBy, requested_at: a.requestedAt, status: a.status, decided_by: a.decidedBy || null, decided_at: a.decidedAt || null }; }, keep: ['requested_by', 'requested_at', 'recorded_txn'] }
  };
  var ORDER = { ins: ['accounts', 'transactions', 'scheduled', 'approvals'], upd: ['accounts', 'transactions', 'scheduled', 'team', 'approvals'], del: ['scheduled', 'approvals', 'transactions', 'team', 'accounts'] };

  var cache = null, active = null;
  async function fetchAll(make) {
    var rows = [], from = 0;
    for (;;) { var r = await make().range(from, from + 999); if (r.error) throw mapError(r.error); rows = rows.concat(r.data || []); if (!r.data || r.data.length < 1000) return rows; from += 1000; }
  }
  async function prepare() {
    if (cache && Date.now() - cache.ts < 4000) return cache.ds;
    var c = await client(), s = (await c.auth.getSession()).data.session; if (!s) throw Err('unauthorized', 'Please sign in.');
    var l = await loadMe(c, s.user); if (!l.me) throw Err('unauthorized', 'This account is not part of a workspace.');
    var q = function (t, order) { return function () { var b = c.from(t).select('*'); order.forEach(function (o) { b = b.order(o[0], { ascending: o[1] }); }); return b; }; };
    var r = await Promise.all([fetchAll(q('accounts', [['created_at', true]])), fetchAll(q('transactions', [['date', false], ['id', true]])), fetchAll(q('scheduled_payments', [['due_date', true]])),
      fetchAll(q('members', [['created_at', true]])), fetchAll(q('approvals', [['created_at', true]])), fetchAll(q('invoices', [['date', true]])), fetchAll(q('chat_messages', [['created_at', true]]))]);
    var co = l.company, set = Object.assign({ currency: 'USD', timezone: 'UTC', approvalThreshold: 5000, lowBalanceAlert: 20000 }, co.settings || {});
    set.notifications = Object.assign({ weeklySummary: true, lowBalance: true, paymentsDue: true, productNews: false }, set.notifications || {});
    var data = {
      company: { id: co.id, name: co.name, plan: co.plan, cycle: co.cycle, status: co.status, trialEndsAt: co.trial_ends_at, endsOn: co.ends_on, nextBilling: co.next_billing, paymentMethod: co.payment_method, isDemo: false, createdAt: co.created_at },
      settings: set, accounts: r[0].map(SPEC.accounts.fromRow), transactions: r[1].map(SPEC.transactions.fromRow), scheduled: r[2].map(SPEC.scheduled.fromRow), team: r[3].map(SPEC.team.fromRow),
      approvals: r[4].map(SPEC.approvals.fromRow), invoices: r[5].map(function (i) { return { id: i.id, date: i.date, amount: num(i.amount), plan: i.plan, cycle: i.cycle, status: i.status }; }), chats: {}
    };
    data.chats[l.me.id] = r[6].map(function (m) { return { id: m.id, role: m.role, text: m.text, at: m.created_at }; });
    var ds = { me: l.me, data: data, before: JSON.parse(JSON.stringify(data)) }; cache = { ts: Date.now(), ds: ds }; return ds;
  }

  /* write back only what changed */
  var same = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
  async function flush(ds) {
    var c = await client(), cid = ds.me.companyId, B = ds.before, A = ds.data, ops = { ins: [], upd: [], del: [] }, changed = false;
    function run(r) { if (r.error) throw mapError(r.error); }
    var co = {}; if (A.company.name !== B.company.name) co.name = A.company.name; if (!same(A.settings, B.settings)) co.settings = A.settings;
    Object.keys(SPEC).forEach(function (k) {
      var S = SPEC[k], was = {}, now = {}; (B[k] || []).forEach(function (x) { was[x.id] = x; }); (A[k] || []).forEach(function (x) { now[x.id] = x; });
      var ins = (A[k] || []).filter(function (x) { return !was[x.id]; }), del = (B[k] || []).filter(function (x) { return !now[x.id]; }).map(function (x) { return x.id; }), upd = [];
      (A[k] || []).forEach(function (x) {
        if (!was[x.id]) return; var a = S.toRow(was[x.id], cid), b = S.toRow(x, cid), patch = {}, any = false;
        Object.keys(b).forEach(function (col) { if (col === 'id' || col === 'company_id' || S.keep.indexOf(col) >= 0) return;      /* keep = columns the database owns */ if (!same(a[col], b[col])) { patch[col] = b[col]; any = true; } });
        if (any) upd.push({ id: x.id, patch: patch });
      });
      if (S.noInsert) ins = [];
      if (ins.length) ops.ins.push([k, ins.map(function (x) { return S.toRow(x, cid); })]); if (upd.length) ops.upd.push([k, upd]); if (del.length) ops.del.push([k, del]);
    });
    var cb = A.chats[ds.me.id] || [], cw = B.chats[ds.me.id] || [], cNow = {}; cb.forEach(function (m) { if (m.id) cNow[m.id] = 1; });
    var cIns = cb.filter(function (m) { return !m.id; }).map(function (m) { return { company_id: cid, user_id: ds.me.id, role: m.role, text: m.text }; }), cDel = cw.filter(function (m) { return !cNow[m.id]; }).map(function (m) { return m.id; });
    if (!Object.keys(co).length && !ops.ins.length && !ops.upd.length && !ops.del.length && !cIns.length && !cDel.length) return;
    cache = null; ds.stale = true;
    for (var i = 0; i < ORDER.ins.length; i++) { var ent = ops.ins.filter(function (o) { return o[0] === ORDER.ins[i]; })[0]; if (ent) for (var j = 0; j < ent[1].length; j += 200) run(await c.from(SPEC[ent[0]].t).insert(ent[1].slice(j, j + 200))); }
    if (Object.keys(co).length) run(await c.from('companies').update(co).eq('id', cid));
    for (i = 0; i < ORDER.upd.length; i++) { ent = ops.upd.filter(function (o) { return o[0] === ORDER.upd[i]; })[0]; if (ent) for (j = 0; j < ent[1].length; j++) { if (Object.keys(ent[1][j].patch).length) run(await c.from(SPEC[ent[0]].t).update(ent[1][j].patch).eq('id', ent[1][j].id)); } }
    if (cIns.length) run(await c.from('chat_messages').insert(cIns));
    for (i = 0; i < ORDER.del.length; i++) { ent = ops.del.filter(function (o) { return o[0] === ORDER.del[i]; })[0]; if (ent) for (j = 0; j < ent[1].length; j += 100) run(await c.from(SPEC[ent[0]].t).delete().in('id', ent[1].slice(j, j + 100))); }
    if (cDel.length) run(await c.from('chat_messages').delete().in('id', cDel));
  }

  /* run every api call: load, run the shared logic, save the changes */
  var chain = Promise.resolve();
  function runSb(fn, self, args) { var p = chain.then(function () { return runOne(fn, self, args); }); chain = p.catch(function () {}); return p; }
  async function runOne(fn, self, args) {
    var ds; try { ds = await prepare(); } catch (e) { throw mapError(e); }
    var res; active = ds; try { res = fn.apply(self, args); } finally { active = null; }
    try { await flush(ds); } catch (e) { cache = null; throw mapError(e); }
    return res;
  }
  if (api) {
    var lat = function () { return api.latency || 0; };
    api._runner = function (fn, self, args) {
      if (demoOn()) return new Promise(function (res, rej) { setTimeout(function () { try { res(fn.apply(self, args)); } catch (e) { rej(e); } }, lat()); });
      return runSb(fn, self, args);
    };
    CP._backend = { ctx: function () { return demoOn() || !active ? null : { me: active.me, data: active.data, save: function () {} }; } };
  }

  /* ---------------------------------------------------------------- the Node server (secrets live there) */
  async function post(path, body, token) {
    var r; try { r = await fetch((cfg.apiBase || '') + path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(body || {}) }); }
    catch (e) { throw Err('network', 'Could not reach the server. Check your connection and try again.'); }
    var j = {}; try { j = await r.json(); } catch (e) {}
    if (!r.ok) { var extra = j.fields ? { fields: j.fields } : {}; if (j.retryAfter) extra.retryAfter = j.retryAfter; if (j.requiredPlan) extra.requiredPlan = j.requiredPlan; throw Err(j.code || 'server', j.message || 'Something went wrong. Please try again.', extra); }
    return j;
  }
  async function server(path, body) { var c = await client(), s = (await c.auth.getSession()).data.session; if (!s) throw Err('unauthorized', 'Please sign in.'); var j = await post(path, body, s.access_token); cache = null; return j; }

  /* ---------------------------------------------------------------- sign-in (hybrid: demo session wins, otherwise Supabase) */
  var pickCur = function () { if (demoOn()) return demoAuth.current(); var m = db.get(SNAP); return m && hasSession() ? m : null; };
  var sb = {
    current: pickCur,
    ready: function () { return demoOn() ? demoAuth.ready() : sbReady(); },
    can: function (perm) { var u = pickCur(); return !!u && CP.perms(u.role, perm); },
    signup: async function (f) {
      f = f || {}; var name = String(f.name || '').trim(), email = norm(f.email), company = String(f.company || '').trim(), plan = CP.plans.list[f.plan] ? f.plan : 'growth', fields = {};
      if (name.length < 2) fields.name = 'Enter your full name'; if (!CP.validate.email(email)) fields.email = 'Enter a valid email address';
      var pm = CP.validate.passwordMessage(f.password); if (pm) fields.password = pm; if (company && company.length < 2) fields.company = 'Enter your company name'; if (!f.terms) fields.terms = 'Please accept the terms to continue';
      if (Object.keys(fields).length) throw fieldErr(fields);
      var c = await client(), r = await c.auth.signUp({ email: email, password: f.password, options: { data: { name: name, company: company, plan: plan, cycle: f.cycle === 'yearly' ? 'yearly' : 'monthly' }, emailRedirectTo: CP.url('pages/login.html') } });
      if (r.error) throw mapAuthError(r.error);
      if (r.data.user && r.data.user.identities && r.data.user.identities.length === 0) throw fieldErr({ email: 'An account with this email already exists. Log in instead.' });
      localStorage.setItem('cashpro-sb-remember', '1');
      if (r.data.session) return sbReady();
      return { needsConfirmation: true, email: email };
    },
    login: async function (f) {
      f = f || {}; var email = norm(f.email);
      if (!CP.validate.email(email) || !f.password) throw fieldErr(!CP.validate.email(email) ? { email: 'Enter a valid email address' } : { password: 'Enter your password' });
      var c = await client(), r = await c.auth.signInWithPassword({ email: email, password: f.password }); if (r.error) throw mapAuthError(r.error);
      localStorage.setItem('cashpro-sb-remember', f.remember ? '1' : '0'); try { sessionStorage.setItem('cashpro-sb-tab', '1'); } catch (e) {}
      cache = null; var me = await sbReady(); if (!me) throw Err('invalid', 'This account is not part of a workspace. Ask your owner to invite you again.'); return me;
    },
    logout: function (redirect) {
      demoAuth.logout(false); setSnap(null); cache = null; try { sessionStorage.removeItem('cashpro-sb-tab'); } catch (e) {}
      var done = function () { if (redirect !== false) w.location.href = CP.url(redirect || 'pages/login.html'); };
      client().then(function (c) { return c.auth.signOut(); }).catch(function () { try { localStorage.removeItem(KEY); } catch (e) {} }).then(done);
    },
    requestPasswordReset: async function (email) {
      email = norm(email); if (!CP.validate.email(email)) throw fieldErr({ email: 'Enter a valid email address' });
      var c = await client(), r = await c.auth.resetPasswordForEmail(email, { redirectTo: CP.url('pages/reset-password.html') });
      if (r.error && r.error.status === 429) throw mapAuthError(r.error); return { sent: true };           /* never reveal whether the address exists */
    },
    validateResetToken: function () { var rec = false; try { rec = sessionStorage.getItem('cashpro-recovery') === '1'; } catch (e) {} return /type=(recovery|invite)/.test(w.location.hash) || rec; },
    resetPassword: async function (token, password) {
      var pm = CP.validate.passwordMessage(password); if (pm) throw fieldErr({ password: pm });
      var c = await client(), s = (await c.auth.getSession()).data.session; if (!s) throw Err('invalid', 'This reset link has expired. Request a new one.');
      var r = await c.auth.updateUser({ password: password }); if (r.error) throw mapAuthError(r.error);
      try { sessionStorage.removeItem('cashpro-recovery'); } catch (e) {} await c.auth.signOut(); setSnap(null); return { ok: true };
    },
    updateProfile: async function (f) {
      var me = pickCur(); if (!me) throw Err('unauthorized', 'Please sign in.'); if (me.isDemo) throw Err('forbidden', 'The demo account cannot be edited. Sign up for your own workspace.');
      var name = String(f.name || '').trim(), email = norm(f.email), fields = {}; if (name.length < 2) fields.name = 'Enter your full name'; if (!CP.validate.email(email)) fields.email = 'Enter a valid email address';
      if (Object.keys(fields).length) throw fieldErr(fields);
      var c = await client(), up = { data: { name: name.slice(0, 60) } }; if (email !== me.email) up.email = email;
      var r = await c.auth.updateUser(up); if (r.error) { var e = mapAuthError(r.error); if (/already|registered/i.test(r.error.message)) throw fieldErr({ email: 'That email is already in use' }); throw e; }
      var m = await c.from('members').update({ name: name.slice(0, 60) }).eq('user_id', me.id); if (m.error) throw mapError(m.error);
      cache = null; return sbReady();
    },
    changePassword: async function (current, next) {
      var me = pickCur(); if (!me) throw Err('unauthorized', 'Please sign in.'); if (me.isDemo) throw Err('forbidden', 'The demo account cannot be edited.');
      var pm = CP.validate.passwordMessage(next); var c = await client();
      var re = await c.auth.signInWithPassword({ email: me.email, password: current }); if (re.error) throw fieldErr({ current: 'Current password is incorrect' });
      if (pm) throw fieldErr({ password: pm });
      var r = await c.auth.updateUser({ password: next }); if (r.error) throw mapAuthError(r.error); return { ok: true };
    },
    deleteWorkspace: async function (password) {
      var me = pickCur(); if (!me) throw Err('unauthorized', 'Please sign in.'); if (me.isDemo) throw Err('forbidden', 'The demo workspace cannot be deleted.'); if (me.role !== 'owner') throw Err('forbidden', 'Only the owner can delete the workspace.');
      await server('/api/workspace/delete', { password: password }); setSnap(null); try { var c = await client(); await c.auth.signOut(); } catch (e) {} return { ok: true };
    }
  };
  ['current', 'ready', 'can', 'signup', 'login', 'logout', 'requestPasswordReset', 'validateResetToken', 'resetPassword', 'updateProfile', 'changePassword', 'deleteWorkspace'].forEach(function (k) {
    auth[k] = function () { var useDemo = demoOn() && demoAuth[k] && ['signup', 'login', 'requestPasswordReset', 'validateResetToken', 'resetPassword'].indexOf(k) < 0; return (useDemo ? demoAuth[k] : sb[k]).apply(this, arguments); };
  });
  auth.current = function () { return sb.current(); }; auth.can = sb.can;

  /* ---------------------------------------------------------------- api pieces that need the server */
  if (api) {
    var hy = function (orig, fn) { return function () { return demoOn() ? orig.apply(this, arguments) : fn.apply(this, arguments); }; };
    var ob = {}; ['subscribe', 'changePlan', 'cancel', 'resume'].forEach(function (k) { ob[k] = api.billing[k]; });
    api.billing.subscribe = hy(ob.subscribe, function (plan, cycle) { if (!CP.plans.list[plan]) return Promise.reject(fieldErr({ plan: 'Choose a plan' })); return server('/api/billing/checkout', { plan: plan, cycle: cycle === 'yearly' ? 'yearly' : 'monthly' }); });
    api.billing.changePlan = hy(ob.changePlan, async function (plan, cycle) {
      if (!CP.plans.list[plan]) throw fieldErr({ plan: 'Choose a plan' }); var b = await api.billing.get();
      if (b.status === 'trial') { await server('/api/billing/plan', { plan: plan, cycle: cycle === 'yearly' ? 'yearly' : 'monthly' }); return api.billing.get(); }
      return server('/api/billing/portal', {});
    });
    api.billing.cancel = hy(ob.cancel, function () { return server('/api/billing/portal', {}); });
    api.billing.resume = hy(ob.resume, function () { return server('/api/billing/portal', {}); });
    var oi = api.team.invite;
    api.team.invite = hy(oi, async function (email, role) {
      email = norm(email); if (!CP.validate.email(email)) throw fieldErr({ email: 'Enter a valid email address' }); if (['admin', 'accountant', 'viewer'].indexOf(role) < 0) throw fieldErr({ role: 'Choose a role' });
      var m = await server('/api/team/invite', { email: email, role: role }); return m.member || m;
    });
    ['contact', 'demoRequest'].forEach(function (k) { var o = api.submissions[k]; api.submissions[k] = hy(o, function (p) { return post('/api/contact', { type: k === 'contact' ? 'contact' : 'demo', payload: p || {} }); }); });
    api.account = { updateProfile: auth.updateProfile, changePassword: auth.changePassword };
  }

  /* ---------------------------------------------------------------- page guard (this replaces the demo guard in auth.js) */
  var mode = html.getAttribute('data-guard');
  if (mode === 'app') {
    var me0 = pickCur();
    if (me0) { var roles = (html.getAttribute('data-roles') || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); if (roles.length && roles.indexOf(me0.role) < 0) w.location.replace(CP.url('app/dashboard.html') + '?denied=1'); else html.classList.add('cp-ok'); }
    else if (hasSession()) html.classList.add('cp-ok');           /* verified a moment later by auth.ready() */
    else goLogin();
  } else if (mode === 'guest') { if (pickCur()) w.location.replace(CP.url('app/dashboard.html')); else html.classList.add('cp-ok'); }
})(window, document);

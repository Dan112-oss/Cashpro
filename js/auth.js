/* CashPro accounts and sessions  (js/auth.js)
   DEMO ONLY. Accounts live in this browser, so this is a working simulation, not real security:
   anyone with access to the browser can edit its storage. Passwords are never stored as plain text
   (PBKDF2 where the browser allows it), but a real launch needs a server doing this work.
   The function names and error codes are the contract a real backend would keep.

   Guard a page by putting attributes on <html> and loading utils.js, data.js, auth.js in <head>:
     <html data-guard="app">                          signed-in pages
     <html data-guard="app" data-roles="owner,admin">  signed-in pages for some roles only
     <html data-guard="guest">                          login/signup (signed-in people are sent to the dashboard) */
(function (w, d) {
  'use strict';
  var CP = w.CashPro, db = CP.db, D = CP.date, Err = CP.ApiError;
  var SESSION_HOURS = 12, REMEMBER_DAYS = 30, MAX_FAILS = 5, LOCK_SECONDS = 30, RESET_MINUTES = 30, ITER = 100000;

  var PERMS = {
    owner:      ['read', 'write', 'approve', 'team', 'billing', 'settings'],
    admin:      ['read', 'write', 'approve', 'team', 'billing', 'settings'],
    accountant: ['read', 'write', 'approve'],
    viewer:     ['read']
  };
  CP.perms = function (role, perm) { return !!PERMS[role] && PERMS[role].indexOf(perm) >= 0; };

  /* ---------- password hashing ---------- */
  var hex = function (buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); };
  function randHex(n) {
    var a = new Uint8Array(n);
    if (w.crypto && w.crypto.getRandomValues) w.crypto.getRandomValues(a); else for (var i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256);
    return hex(a.buffer);
  }
  function weakHash(s) {   /* only used when the browser has no crypto.subtle (some http pages) */
    var h = 2166136261, i, r;
    for (r = 0; r < 5000; r++) for (i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) + r; h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }
  async function hashPw(pw, salt) {
    if (w.crypto && w.crypto.subtle && w.TextEncoder) {
      try {
        var key = await w.crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
        var bits = await w.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: ITER, hash: 'SHA-256' }, key, 256);
        return 'pbkdf2$' + ITER + '$' + salt + '$' + hex(bits);
      } catch (e) { /* fall through */ }
    }
    return 'weak$0$' + salt + '$' + weakHash(pw + salt);
  }
  async function makePw(pw) { return hashPw(pw, randHex(16)); }
  async function checkPw(pw, stored) {
    var p = String(stored || '').split('$'); if (p.length !== 4) return false;
    var again = await hashPw(pw, p[2]);
    if (again.split('$')[0] !== p[0]) return false;     /* stored with a method this browser cannot reproduce */
    var a = again, b = stored, diff = a.length ^ b.length;
    for (var i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    return diff === 0;
  }

  /* ---------- stores ---------- */
  var norm = function (e) { return String(e || '').trim().toLowerCase(); };
  var users = function () { return db.get('users', []); };
  var saveUsers = function (u) { db.set('users', u); };
  var loadCompany = function (id) { return db.get('company:' + id); };
  var saveCompany = function (id, data) { db.set('company:' + id, data); };
  var fieldErr = function (fields) { return Err('validation', 'Please fix the highlighted fields.', { fields: fields }); };

  function startSession(user, remember) {
    var s = { uid: user.id, v: user.sv || 0, exp: Date.now() + (remember ? REMEMBER_DAYS * 864e5 : SESSION_HOURS * 36e5) };
    db.session.remove('session'); db.remove('session');
    (remember ? db : db.session).set('session', s);
  }
  function readSession() {
    var s = db.session.get('session') || db.get('session');
    if (!s || !s.exp || s.exp < Date.now()) return null;
    return s;
  }

  /* One call that returns the signed-in user's record and their company's data (the api uses this too) */
  function context() {
    var s = readSession(); if (!s) return null;
    var user = users().filter(function (u) { return u.id === s.uid; })[0];
    if (!user || (user.sv || 0) !== s.v) return null;
    var data = loadCompany(user.companyId); if (!data) return null;
    var member = data.team.filter(function (m) { return m.userId === user.id; })[0];
    if (!member) return null;
    CP.currency = data.settings.currency || 'USD';
    var co = data.company, status = co.status;
    if (!co.isDemo && status === 'trial' && D.today() > co.trialEndsAt) status = 'expired';
    if (!co.isDemo && status === 'canceled' && co.endsOn && D.today() > co.endsOn) status = 'expired';   /* expired = read-only until they subscribe */
    return {
      user: user, data: data, member: member,
      me: {
        id: user.id, name: user.name, email: user.email, role: member.role, initials: initials(user.name),
        companyId: co.id, companyName: co.name, plan: co.plan, status: status, isDemo: !!co.isDemo
      }
    };
  }
  function initials(name) { var p = String(name || '?').trim().split(/\s+/); return ((p[0][0] || '?') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); }

  /* ---------- redirects ---------- */
  function safeNext(next) {
    return /^(app|pages)\/[a-z0-9\-_\/]+\.html(\?[\w=&%.\-]*)?(#[\w\-]*)?$/i.test(next || '') ? next : 'app/dashboard.html';
  }
  function goLogin() {
    var here = w.location.href.indexOf(CP.root) === 0 ? w.location.href.slice(CP.root.length) : '';
    w.location.replace(CP.url('pages/login.html') + (here ? '?next=' + encodeURIComponent(here) : ''));
  }

  var auth = CP.auth = {
    /* The signed-in person, or null.  { id, name, email, role, initials, companyId, companyName, plan, status, isDemo } */
    current: function () { var c = context(); return c ? c.me : null; },
    /* Pages wait on this before drawing: `var me = await CashPro.auth.ready();`
       Here it resolves straight away. With Supabase the session loads asynchronously, so this is where it waits. */
    ready: function () { return Promise.resolve(auth.current()); },
    _context: context,
    can: function (perm) { var u = auth.current(); return !!u && CP.perms(u.role, perm); },
    afterLoginUrl: function () { return CP.url(safeNext(CP.params().get('next'))); },
    safeNext: safeNext,

    /* signup({ name, email, password, company, plan, cycle:'monthly'|'yearly', terms }) -> user.   Throws ApiError('validation', {fields}). */
    signup: async function (f) {
      f = f || {};
      var name = String(f.name || '').trim(), email = norm(f.email), company = String(f.company || '').trim();
      var plan = CP.plans.list[f.plan] ? f.plan : 'growth', fields = {};
      var invite = CP.validate.email(email) ? db.get('invite:' + email) : null;
      if (name.length < 2) fields.name = 'Enter your full name';
      if (!CP.validate.email(email)) fields.email = 'Enter a valid email address';
      fields.password = CP.validate.passwordMessage(f.password); if (!fields.password) delete fields.password;
      if (!invite && company.length < 2) fields.company = 'Enter your company name';
      if (!f.terms) fields.terms = 'Please accept the terms to continue';
      if (Object.keys(fields).length) throw fieldErr(fields);
      if (users().some(function (u) { return u.email === email; })) throw fieldErr({ email: 'An account with this email already exists. Log in instead.' });

      var user = { id: CP.uid('u'), name: name.slice(0, 60), email: email, pw: await makePw(f.password), createdAt: D.today(), sv: 0, companyId: null };
      if (invite && loadCompany(invite.companyId)) {
        var data = loadCompany(invite.companyId), m = data.team.filter(function (x) { return x.id === invite.memberId; })[0];
        if (m) { m.status = 'active'; m.userId = user.id; m.name = user.name; m.joinedAt = D.today(); }
        user.companyId = invite.companyId; saveCompany(invite.companyId, data); db.remove('invite:' + email);
      } else {
        var co = { id: CP.uid('c'), name: company.slice(0, 80), plan: plan, cycle: f.cycle === 'yearly' ? 'yearly' : 'monthly', status: 'trial',
                   trialEndsAt: D.addDays(D.today(), CP.TRIAL_DAYS), createdAt: D.today(), isDemo: false, paymentMethod: null };
        saveCompany(co.id, CP.seed.build({ company: co, owner: { id: user.id, name: user.name, email: email } }));
        user.companyId = co.id;
      }
      var all = users(); all.push(user); saveUsers(all);
      startSession(user, true);
      return auth.current();
    },

    /* login({ email, password, remember }) -> user.  Throws ApiError('invalid' | 'locked' | 'validation'). */
    login: async function (f) {
      f = f || {}; var email = norm(f.email);
      if (!CP.validate.email(email) || !f.password) throw fieldErr(!CP.validate.email(email) ? { email: 'Enter a valid email address' } : { password: 'Enter your password' });
      var key = 'att:' + email, att = db.get(key, { n: 0, until: 0 });
      if (att.until > Date.now()) {
        var secs = Math.ceil((att.until - Date.now()) / 1000);
        throw Err('locked', 'Too many attempts. Try again in ' + secs + ' seconds.', { retryAfter: secs });
      }
      var user = users().filter(function (u) { return u.email === email; })[0];
      var ok = user && user.pw ? await checkPw(f.password, user.pw) : (await checkPw(f.password, 'pbkdf2$0$00$00'), false);   /* same work either way */
      if (!ok) {
        att.n++; if (att.n >= MAX_FAILS) { att.until = Date.now() + LOCK_SECONDS * 1000; att.n = 0; }
        db.set(key, att);
        throw Err('invalid', 'Incorrect email or password.');
      }
      db.remove(key);
      startSession(user, !!f.remember);
      return auth.current();
    },

    /* One-tap demo workspace (no signup). Data persists in this browser until resetDemo(). */
    startDemo: async function () {
      var all = users(), u = all.filter(function (x) { return x.id === 'u_demo'; })[0];
      if (!u || !loadCompany('c_demo')) {
        u = { id: 'u_demo', name: 'Alex Morgan', email: 'demo@cashpro.app', pw: null, createdAt: D.today(), sv: 0, companyId: 'c_demo' };
        all = all.filter(function (x) { return x.id !== 'u_demo'; }); all.push(u); saveUsers(all);
        auth.resetDemo();
      }
      startSession(u, false);
      return auth.current();
    },
    resetDemo: function () {
      var co = { id: 'c_demo', name: 'Northwind Studio', plan: 'premium', cycle: 'monthly', status: 'active', trialEndsAt: null,
                 createdAt: D.today(), isDemo: true, paymentMethod: { brand: 'Visa', last4: '4242', demo: true } };
      saveCompany('c_demo', CP.seed.build({ company: co, owner: { id: 'u_demo', name: 'Alex Morgan', email: 'demo@cashpro.app' }, demo: true }));
    },

    logout: function (redirect) {
      db.session.remove('session'); db.remove('session');
      if (redirect !== false) w.location.href = CP.url(redirect || 'pages/login.html');
    },

    /* Forgot password. In this demo no email can be sent, so the link comes back for the page to show. */
    requestPasswordReset: async function (email) {
      email = norm(email);
      if (!CP.validate.email(email)) throw fieldErr({ email: 'Enter a valid email address' });
      var user = users().filter(function (u) { return u.email === email; })[0], out = { sent: true };
      if (user && user.pw) {
        var resets = db.get('resets', {}), now = Date.now();
        Object.keys(resets).forEach(function (t) { if (resets[t].exp < now) delete resets[t]; });
        var token = randHex(16); resets[token] = { uid: user.id, exp: now + RESET_MINUTES * 60000 };
        db.set('resets', resets);
        out.demoLink = CP.url('pages/reset-password.html') + '?token=' + token;
      }
      return out;
    },
    validateResetToken: function (token) { var r = db.get('resets', {})[token]; return !!r && r.exp > Date.now(); },
    resetPassword: async function (token, password) {
      var pm = CP.validate.passwordMessage(password);
      if (pm) throw fieldErr({ password: pm });
      var resets = db.get('resets', {}), r = resets[token];
      if (!r || r.exp < Date.now()) throw Err('invalid', 'This reset link has expired. Request a new one.');
      var all = users(), u = all.filter(function (x) { return x.id === r.uid; })[0];
      if (!u) throw Err('invalid', 'This reset link is not valid.');
      u.pw = await makePw(password); u.sv = (u.sv || 0) + 1;     /* signs the person out everywhere */
      saveUsers(all); delete resets[token]; db.set('resets', resets); db.remove('att:' + u.email);
      return { ok: true };
    },

    /* Profile and password changes for the signed-in person */
    updateProfile: async function (f) {
      var c = context(); if (!c) throw Err('unauthorized', 'Please sign in.');
      if (c.me.isDemo) throw Err('forbidden', 'The demo account cannot be edited. Sign up for your own workspace.');
      var name = String(f.name || '').trim(), email = norm(f.email), fields = {};
      if (name.length < 2) fields.name = 'Enter your full name';
      if (!CP.validate.email(email)) fields.email = 'Enter a valid email address';
      if (Object.keys(fields).length) throw fieldErr(fields);
      var all = users();
      if (all.some(function (u) { return u.email === email && u.id !== c.user.id; })) throw fieldErr({ email: 'That email is already in use' });
      var u = all.filter(function (x) { return x.id === c.user.id; })[0];
      u.name = name.slice(0, 60); u.email = email; saveUsers(all);
      c.member.name = u.name; c.member.email = email; saveCompany(c.data.company.id, c.data);
      return auth.current();
    },
    /* Owner only. Removes the company, everyone's access to it, and pending invites. Needs the owner's password. */
    deleteWorkspace: async function (password) {
      var c = context(); if (!c) throw Err('unauthorized', 'Please sign in.');
      if (c.me.isDemo) throw Err('forbidden', 'The demo workspace cannot be deleted.');
      if (c.me.role !== 'owner') throw Err('forbidden', 'Only the owner can delete the workspace.');
      if (!(await checkPw(password, c.user.pw))) throw fieldErr({ password: 'Password is incorrect' });
      var cid = c.me.companyId;
      db.keys('invite:').forEach(function (k) { var v = db.get(k); if (v && v.companyId === cid) db.remove(k); });
      saveUsers(users().filter(function (u) { return u.companyId !== cid; })); db.remove('company:' + cid);
      db.session.remove('session'); db.remove('session'); return { ok: true };
    },
    changePassword: async function (current, next) {
      var c = context(); if (!c) throw Err('unauthorized', 'Please sign in.');
      if (c.me.isDemo) throw Err('forbidden', 'The demo account cannot be edited.');
      if (!(await checkPw(current, c.user.pw))) throw fieldErr({ current: 'Current password is incorrect' });
      var pm = CP.validate.passwordMessage(next); if (pm) throw fieldErr({ password: pm });
      var all = users(), u = all.filter(function (x) { return x.id === c.user.id; })[0];
      u.pw = await makePw(next); u.sv = (u.sv || 0) + 1; saveUsers(all);
      startSession(u, !!db.get('session'));     /* keep this browser signed in, end the others */
      return { ok: true };
    }
  };

  /* ---------- page guard (runs as soon as this script loads, before the page shows) ---------- */
  var html = d.documentElement, mode = html.getAttribute('data-guard');
  if (mode && !(CP.config && CP.config.backend === 'supabase')) {
    var me = auth.current();
    if (mode === 'app') {
      if (!me) goLogin();
      else {
        var roles = (html.getAttribute('data-roles') || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
        if (roles.length && roles.indexOf(me.role) < 0) w.location.replace(CP.url('app/dashboard.html') + '?denied=1');
        else html.classList.add('cp-ok');
      }
    } else if (mode === 'guest') {
      if (me) w.location.replace(CP.url('app/dashboard.html')); else html.classList.add('cp-ok');
    }
  }
})(window, document);

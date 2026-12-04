/* ==========================================================
   Cashpro - auth.js
   PART 1  CashproAuth: signup / login / logout / session (front-end demo)
   PART 2  Page behaviour for pages/signup.html and pages/login.html

   IMPORTANT: this stores accounts in the browser (localStorage) so the
   site works with no backend. It is a DEMO. A real backend must replace
   PART 1 before launch: passwords must never be verified in the browser.
   ========================================================== */
(function () {
  'use strict';

  var C = window.CASHPRO;
  var KEY_USERS = 'cashpro_users';
  var KEY_SESSION = 'cashpro_session';
  var mem = {}; /* fallback if the browser blocks storage (private mode, etc.) */

  /* ---------- storage helpers ---------- */
  function read(store, key) {
    try { return window[store].getItem(key); } catch (e) { return mem[store + key] || null; }
  }
  function write(store, key, val) {
    try { window[store].setItem(key, val); } catch (e) { mem[store + key] = val; }
  }
  function remove(store, key) {
    try { window[store].removeItem(key); } catch (e) { delete mem[store + key]; }
  }
  function getUsers() {
    try { return JSON.parse(read('localStorage', KEY_USERS) || '[]'); } catch (e) { return []; }
  }
  function saveUsers(list) { write('localStorage', KEY_USERS, JSON.stringify(list)); }

  /* ---------- hashing (demo-grade) ---------- */
  function randomHex(bytes) {
    var out = '', arr;
    if (window.crypto && crypto.getRandomValues) {
      arr = crypto.getRandomValues(new Uint8Array(bytes));
      for (var i = 0; i < arr.length; i++) out += ('0' + arr[i].toString(16)).slice(-2);
      return out;
    }
    for (var j = 0; j < bytes; j++) out += ('0' + Math.floor(Math.random() * 256).toString(16)).slice(-2);
    return out;
  }
  function hash(text) {
    if (window.crypto && crypto.subtle && window.TextEncoder) {
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      });
    }
    /* crypto.subtle only exists on https / localhost. Plain fallback keeps the demo working elsewhere. */
    return Promise.resolve('x' + btoa(unescape(encodeURIComponent(text))));
  }
  function makeUser(d) {
    var salt = randomHex(8);
    return hash(salt + d.password).then(function (h) {
      return {
        id: 'u_' + Date.now().toString(36) + randomHex(3),
        name: d.name, business: d.business, email: normEmail(d.email),
        plan: d.plan || 'starter', role: d.role || 'owner',
        salt: salt, hash: h, createdAt: new Date().toISOString()
      };
    });
  }
  function normEmail(e) { return String(e || '').trim().toLowerCase(); }

  /* ---------- seed the demo account once ---------- */
  var ready = (function () {
    var d = C.demoUser, list = getUsers();
    if (list.some(function (u) { return u.email === normEmail(d.email); })) return Promise.resolve();
    return makeUser(d).then(function (u) { list.push(u); saveUsers(list); });
  })();

  /* ---------- session ---------- */
  function startSession(u, remember) {
    remove('localStorage', KEY_SESSION);
    remove('sessionStorage', KEY_SESSION);
    var s = { id: u.id, name: u.name, business: u.business, email: u.email, role: u.role, plan: u.plan, at: Date.now() };
    write(remember ? 'localStorage' : 'sessionStorage', KEY_SESSION, JSON.stringify(s));
    return s;
  }
  function current() {
    var raw = read('sessionStorage', KEY_SESSION) || read('localStorage', KEY_SESSION);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function logout(goToLogin) {
    remove('localStorage', KEY_SESSION);
    remove('sessionStorage', KEY_SESSION);
    if (goToLogin !== false) window.location.href = C.routes.login;
  }

  /* Call at the top of every /app/ page */
  function requireAuth() {
    if (current()) return true;
    var m = window.location.pathname.match(/(app|pages)\/[\w-]+\.html$/);
    window.location.replace(C.routes.login + (m ? '?next=' + encodeURIComponent(m[0]) : ''));
    return false;
  }

  /* ---------- account actions ---------- */
  function signup(d) {
    return ready.then(function () {
      var list = getUsers();
      if (list.some(function (u) { return u.email === normEmail(d.email); })) {
        return { ok: false, field: 'email', error: 'An account with this email already exists. Try logging in.' };
      }
      return makeUser(d).then(function (u) {
        list.push(u);
        saveUsers(list);
        return { ok: true, user: startSession(u, true) };
      });
    });
  }
  function login(email, password, remember) {
    var bad = { ok: false, error: 'Incorrect email or password.' };
    return ready.then(function () {
      var u = getUsers().filter(function (x) { return x.email === normEmail(email); })[0];
      if (!u) return bad;
      return hash(u.salt + password).then(function (h) {
        if (h !== u.hash) return bad;
        return { ok: true, user: startSession(u, remember) };
      });
    });
  }

  /* 0-4 score for the strength meter */
  function strength(pw) {
    if (!pw) return 0;
    var s = 0;
    if (pw.length >= 8) s++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
    if (/\d/.test(pw)) s++;
    if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) s++;
    return Math.max(1, s);
  }

  window.CashproAuth = { signup: signup, login: login, logout: logout, current: current, requireAuth: requireAuth, strength: strength };

  /* ==========================================================
     PART 2 - page behaviour (only runs where the forms exist)
     ========================================================== */
  var signupForm = document.getElementById('signupForm');
  var loginForm = document.getElementById('loginForm');
  if (!signupForm && !loginForm) return;

  var params = new URLSearchParams(window.location.search);
  if (params.get('logout') === '1') logout(false); /* handy while the dashboard isn't built: login.html?logout=1 */

  /* Only allow redirects to our own app/pages folders */
  function nextTarget() {
    var n = params.get('next') || '';
    return /^(app|pages)\/[\w-]+\.html$/.test(n) ? '../' + n : C.routes.dashboard;
  }

  if (current()) { window.location.replace(nextTarget()); return; }

  /* ---------- small UI helpers ---------- */
  function $(id) { return document.getElementById(id); }
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function setError(input, msg) {
    var err = $('err-' + input.id);
    if (err) err.textContent = msg || '';
    if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    return !msg;
  }
  function showAlert(msg, kind) {
    var box = $('formAlert');
    box.className = 'form-alert ' + (kind === 'ok' ? 'is-ok' : 'is-error');
    box.textContent = msg;
    box.hidden = false;
  }
  function hideAlert() { var b = $('formAlert'); if (b) b.hidden = true; }

  function setLoading(btn, on, label) {
    if (on) {
      btn.dataset.label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="btn-spin" aria-hidden="true"></span><span>' + label + '</span>';
    } else {
      btn.disabled = false;
      btn.innerHTML = btn.dataset.label || btn.innerHTML;
    }
  }

  /* Show / hide password */
  Array.prototype.forEach.call(document.querySelectorAll('.pw-toggle'), function (t) {
    t.addEventListener('click', function () {
      var input = $(t.dataset.target);
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      t.textContent = show ? 'Hide' : 'Show';
      t.setAttribute('aria-pressed', show ? 'true' : 'false');
      t.setAttribute('aria-label', (show ? 'Hide' : 'Show') + ' password');
    });
  });

  /* Generic validation runner: rules = { fieldId: function(value) -> error string or '' } */
  function wire(rules, extra) {
    function check(id) {
      var el = $(id);
      var v = el.type === 'checkbox' ? el.checked : el.value;
      return setError(el, rules[id](v));
    }
    Object.keys(rules).forEach(function (id) {
      var el = $(id);
      el.addEventListener('blur', function () { if (el.type !== 'checkbox') check(id); });
      el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', function () {
        hideAlert();
        if (el.getAttribute('aria-invalid') === 'true') check(id); /* clear the error as soon as it's fixed */
        if (extra && extra[id]) extra[id](el);
      });
    });
    return function validateAll() {
      var firstBad = null;
      Object.keys(rules).forEach(function (id) { if (!check(id) && !firstBad) firstBad = $(id); });
      if (firstBad) firstBad.focus();
      return !firstBad;
    };
  }

  /* ==================== SIGN UP ==================== */
  if (signupForm) {
    var meter = $('pwMeter'), meterLabel = $('pwLabel');
    var LABELS = ['', 'Weak', 'Fair', 'Good', 'Strong'];

    var validateSignup = wire({
      fullName: function (v) { return v.trim().length < 2 ? 'Please enter your full name.' : ''; },
      business: function (v) { return v.trim().length < 2 ? 'Please enter your business name.' : ''; },
      email: function (v) { return !v.trim() ? 'Please enter your email.' : (EMAIL_RE.test(v.trim()) ? '' : 'Enter a valid email address.'); },
      password: function (v) {
        if (!v) return 'Please create a password.';
        if (v.length < 8) return 'Use at least 8 characters.';
        if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return 'Include at least one letter and one number.';
        return '';
      },
      terms: function (checked) { return checked ? '' : 'Please accept the Terms and Privacy Policy to continue.'; }
    }, {
      password: function (el) {
        var lvl = strength(el.value);
        meter.dataset.level = lvl;
        meterLabel.textContent = LABELS[lvl];
      }
    });

    /* Preselect a plan from ?plan=growth (so pricing buttons can deep-link later) */
    var wanted = params.get('plan');
    var radio = signupForm.querySelector('input[name="plan"][value="' + wanted + '"]');
    if (radio) radio.checked = true;

    signupForm.addEventListener('submit', function (e) {
      e.preventDefault();
      hideAlert();
      if (!validateSignup()) return;

      var btn = $('submitBtn');
      setLoading(btn, true, 'Creating account…');
      signup({
        name: $('fullName').value.trim(),
        business: $('business').value.trim(),
        email: $('email').value,
        password: $('password').value,
        plan: signupForm.querySelector('input[name="plan"]:checked').value,
        role: 'owner'
      }).then(function (res) {
        if (!res.ok) {
          setLoading(btn, false);
          if (res.field) { setError($(res.field), res.error); $(res.field).focus(); } else showAlert(res.error);
          return;
        }
        showAlert('Account created. Taking you to your dashboard…', 'ok');
        setTimeout(function () { window.location.href = nextTarget(); }, 900);
      }).catch(function () {
        setLoading(btn, false);
        showAlert('Something went wrong. Please try again.');
      });
    });
  }

  /* ==================== LOG IN ==================== */
  if (loginForm) {
    var validateLogin = wire({
      email: function (v) { return !v.trim() ? 'Please enter your email.' : (EMAIL_RE.test(v.trim()) ? '' : 'Enter a valid email address.'); },
      password: function (v) { return v ? '' : 'Please enter your password.'; }
    });

    var demoBtn = $('useDemo');
    if (demoBtn) demoBtn.addEventListener('click', function () {
      $('email').value = C.demoUser.email;
      $('password').value = C.demoUser.password;
      setError($('email'), ''); setError($('password'), ''); hideAlert();
      $('submitBtn').focus();
    });

    loginForm.addEventListener('submit', function (e) {
      e.preventDefault();
      hideAlert();
      if (!validateLogin()) return;

      var btn = $('submitBtn');
      setLoading(btn, true, 'Logging in…');
      login($('email').value, $('password').value, $('remember').checked).then(function (res) {
        if (!res.ok) {
          setLoading(btn, false);
          showAlert(res.error);
          $('password').value = '';
          $('password').focus();
          return;
        }
        window.location.href = nextTarget();
      }).catch(function () {
        setLoading(btn, false);
        showAlert('Something went wrong. Please try again.');
      });
    });
  }
})();

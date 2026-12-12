/* CashPro public forms  (js/forms.js)
   Wires every <form data-form="..."> on the public pages: signup, login, forgot, reset, contact, demo-request,
   plus any [data-demo-start] button. All data goes through CashPro.api / CashPro.auth. */
(function (w, d) {
  'use strict';
  var CP = w.CashPro; if (!CP) return;
  var F = CP.form, api = CP.api, auth = CP.auth, P = CP.params(), $ = CP.$;
  var toApp = function (path) { w.location.href = CP.url(path || 'app/dashboard.html'); };

  /* Validate, show a busy button, run the handler, show errors. A handler returns 'keep' when it is redirecting. */
  function bind(form, rules, run, busyText) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = form.querySelector('[type=submit]'), res = F.validate(form, rules);
      if (!res.ok) return;
      F.busy(btn, true, busyText);
      var keep = false;
      Promise.resolve().then(function () { return run(res.values, form, btn); })
        .then(function (r) { keep = r === 'keep'; })
        .catch(function (err) {
          if (err && err.code === 'validation' && err.fields) F.showErrors(form, err.fields);
          else F.alert(form, (err && err.message) || 'Something went wrong. Please try again.');
          if (err && err.code === 'locked' && err.retryAfter) countdown(btn, err.retryAfter);
        })
        .then(function () { if (!keep && !(btn && btn.dataset.locked)) F.busy(btn, false); });
    });
  }
  function countdown(btn, secs) {
    if (!btn) return;
    btn.dataset.locked = '1'; btn.disabled = true;
    var label = btn.dataset.label || btn.textContent;
    (function tick() {
      if (secs <= 0) { delete btn.dataset.locked; btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = label; return; }
      btn.textContent = 'Try again in ' + secs + 's'; secs--; setTimeout(tick, 1000);
    })();
  }
  function meter(form) {
    var pw = form.elements.password, m = $('.meter', form); if (!pw || !m) return;
    pw.addEventListener('input', function () { m.setAttribute('data-level', pw.value ? Math.max(1, CP.validate.strength(pw.value)) : 0); });
  }

  /* ---------- sign up ---------- */
  var su = $('form[data-form="signup"]');
  if (su) {
    var plan = CP.plans.list[P.get('plan')] ? P.get('plan') : 'growth', cycle = P.get('cycle') === 'yearly' ? 'yearly' : 'monthly';
    su.elements.plan.value = plan;
    if (P.get('email') && CP.validate.email(P.get('email'))) su.elements.email.value = P.get('email');
    CP.$$('input[name=cycle]', su).forEach(function (r) { r.checked = r.value === cycle; });
    var note = $('#planNote'), update = function () {
      var p = su.elements.plan.value, c = (CP.$$('input[name=cycle]', su).filter(function (r) { return r.checked; })[0] || {}).value || 'monthly';
      note.textContent = '14-day free trial, then ' + CP.fmt.money(CP.plans.perMonth(p, c)) + '/month' + (c === 'yearly' ? ', billed yearly' : '') + '. Cancel anytime.';
    };
    su.elements.plan.addEventListener('change', update);
    CP.$$('input[name=cycle]', su).forEach(function (r) { r.addEventListener('change', update); });
    update(); meter(su);
    bind(su, {
      name: { required: true, min: 2, max: 60 }, email: { required: true, email: true, max: 120 },
      password: { required: true, password: true }, terms: { required: true, checkbox: true }
    }, function (v) {
      return auth.signup(v).then(function (r) {
        /* a live backend asks people to confirm their email first: show that instead of opening the app */
        if (r && r.needsConfirmation) { confirmNotice(su, r.email); return; }
        toApp('app/dashboard.html'); return 'keep';
      });
    }, 'Creating your account\u2026');
  }

  /* ---------- log in ---------- */
  var li = $('form[data-form="login"]');
  if (li) {
    var notice = $('#loginNotice');
    if (notice) {
      var msg = P.get('reset') ? 'Password updated. Log in with your new password.' : P.get('out') ? 'You have been logged out.' : '';
      if (msg) { notice.textContent = msg; notice.hidden = false; }
    }
    bind(li, { email: { required: true, email: true }, password: { required: true } },
      function (v) { return auth.login(v).then(function () { w.location.href = auth.afterLoginUrl(); return 'keep'; }); }, 'Logging in\u2026');
  }

  /* ---------- forgot password ---------- */
  var fp = $('form[data-form="forgot"]');
  if (fp) bind(fp, { email: { required: true, email: true } }, function (v) {
    return auth.requestPasswordReset(v.email).then(function (r) {
      fp.hidden = true;
      var done = $('#forgotDone'); done.hidden = false;
      $('#forgotEmail').textContent = v.email;
      if (r.demoLink) { var box = $('#demoLink'); box.hidden = false; $('a', box).href = r.demoLink; }
      done.focus();
    });
  }, 'Sending\u2026');

  /* ---------- reset password ---------- */
  var rp = $('form[data-form="reset"]');
  if (rp) {
    var token = P.get('token') || '';
    if (!auth.validateResetToken(token)) { rp.hidden = true; $('#resetInvalid').hidden = false; }
    else {
      meter(rp);
      bind(rp, { password: { required: true, password: true }, confirm: { required: true, match: 'password' } }, function (v) {
        return auth.resetPassword(token, v.password).then(function () { w.location.href = CP.url('pages/login.html?reset=1'); return 'keep'; });
      }, 'Saving\u2026');
    }
  }

  /* ---------- contact ---------- */
  var ct = $('form[data-form="contact"]');
  if (ct) {
    var topic = P.get('topic'); if (topic && ct.elements.topic) { var o = CP.$$('option', ct.elements.topic).filter(function (x) { return x.value === topic; })[0]; if (o) ct.elements.topic.value = topic; }
    bind(ct, { name: { required: true, min: 2, max: 80 }, email: { required: true, email: true }, message: { required: true, min: 10, max: 1000 } }, function (v) {
      return api.submissions.contact(v).then(function () { sent(ct, 'Thanks, we have your message', 'We will reply to ' + v.email + '.'); });
    }, 'Sending\u2026');
  }

  /* ---------- demo walkthrough request ---------- */
  var dr = $('form[data-form="demo-request"]');
  if (dr) bind(dr, { name: { required: true, min: 2, max: 80 }, email: { required: true, email: true }, company: { required: true, min: 2, max: 80 } }, function (v) {
    return api.submissions.demoRequest(v).then(function () { sent(dr, 'Request received', 'We will email ' + v.email + ' to arrange your walkthrough.'); });
  }, 'Sending\u2026');

  function confirmNotice(form, email) {
    var box = d.createElement('div'); box.className = 'sent'; box.setAttribute('tabindex', '-1'); box.setAttribute('role', 'status');
    box.innerHTML = '<h2>Check your email</h2><p class="muted">We sent a confirmation link to <b>' + CP.esc(email) + '</b>. Open it to activate your account, then <a class="link" href="' + CP.url('pages/login.html') + '">log in</a>.</p>' +
      '<p class="muted" style="margin-top:12px">Nothing there after a few minutes? Check your spam folder.</p>';
    var card = form.closest('.auth-card'); if (card) { card.innerHTML = ''; card.appendChild(box); } else form.replaceWith(box);
    box.focus();
  }

  function sent(form, title, text) {
    var box = d.createElement('div'); box.className = 'sent'; box.setAttribute('tabindex', '-1'); box.setAttribute('role', 'status');
    box.innerHTML = '<h2>' + CP.esc(title) + '</h2><p class="muted">' + CP.esc(text) + '</p>';
    form.replaceWith(box); box.focus();
  }

  /* ---------- one-tap demo workspace (any page) ---------- */
  d.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-demo-start]'); if (!b) return;
    e.preventDefault(); F.busy(b, true, 'Opening the demo\u2026');
    auth.startDemo().then(function () { toApp('app/dashboard.html'); }, function () { F.busy(b, false); CP.toast('Could not open the demo. Please try again.', { type: 'error' }); });
  });
})(window, document);

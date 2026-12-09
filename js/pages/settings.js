/* Settings page  (js/pages/settings.js)  Profile for everyone; company, notifications and workspace for owners and admins. */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, api = CP.api, auth = CP.auth, F = CP.form, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  var admin = CP.perms(me.role, 'settings') && me.status !== 'expired';
  var s; try { s = await api.settings.get(); } catch (e) { return ui.handle(e); }
  var done = function (form, msg) { CP.toast(msg, { type: 'success' }); F.clearErrors(form); };
  var fail = function (form, err) { if (err.code === 'validation') F.showErrors(form, err.fields); else if (err.code === 'plan' || err.code === 'trial_expired' || err.code === 'forbidden') F.alert(form, err.message); else ui.handle(err); };
  function run(form, rules, fn, busy) {
    form.addEventListener('submit', async function (e) {
      e.preventDefault(); var r = F.validate(form, rules); if (!r.ok) return; var btn = form.querySelector('[type=submit]'); F.busy(btn, true, busy || 'Saving\u2026');
      try { await fn(r.values, form); } catch (err) { fail(form, err); } F.busy(btn, false);
    });
  }

  /* ----- profile ----- */
  var pf = $('#profileForm'); pf.elements.name.value = me.name; pf.elements.email.value = me.email;
  if (me.isDemo) { CP.$$('input,button[type=submit]', $('#profilePanel')).forEach(function (x) { x.disabled = true; }); $('#demoNote').hidden = false; }
  run(pf, { name: { required: true, min: 2, max: 60 }, email: { required: true, email: true } }, async function (v) { await auth.updateProfile(v); CP.toast('Profile updated', { type: 'success' }); setTimeout(function () { location.reload(); }, 600); });
  var pw = $('#pwForm'); pw.elements.password.addEventListener('input', function () { $('#pwMeter').setAttribute('data-level', pw.elements.password.value ? Math.max(1, CP.validate.strength(pw.elements.password.value)) : 0); });
  run(pw, { current: { required: true }, password: { required: true, password: true }, confirm: { required: true, match: 'password' } }, async function (v, f) { await auth.changePassword(v.current, v.password); f.reset(); $('#pwMeter').setAttribute('data-level', 0); done(f, 'Password changed'); }, 'Changing\u2026');

  /* ----- company ----- */
  var cf = $('#companyForm'), zones = []; try { zones = Intl.supportedValuesOf('timeZone'); } catch (e) {}
  if (!zones.length) zones = ['UTC', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Africa/Lagos', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Australia/Sydney'];
  if (zones.indexOf(s.timezone) < 0) zones.unshift(s.timezone);
  cf.elements.currency.innerHTML = CP.CURRENCIES.map(function (c) { return '<option>' + c + '</option>'; }).join('');
  cf.elements.timezone.innerHTML = zones.map(function (z) { return '<option>' + CP.esc(z) + '</option>'; }).join('');
  cf.elements.companyName.value = s.companyName; cf.elements.currency.value = s.currency; cf.elements.timezone.value = s.timezone; cf.elements.lowBalanceAlert.value = s.lowBalanceAlert; cf.elements.approvalThreshold.value = s.approvalThreshold;
  var nf = $('#notifForm'); Object.keys(s.notifications).forEach(function (k) { if (nf.elements[k]) nf.elements[k].checked = s.notifications[k]; });
  if (!admin) { CP.$$('input,select,button[type=submit]', $('#companyPanel')).concat(CP.$$('input,button[type=submit]', $('#notifPanel'))).forEach(function (x) { x.disabled = true; }); $('#adminNote').hidden = false; $('#notifNote').hidden = false; }
  run(cf, { companyName: { required: true, min: 2, max: 80 }, lowBalanceAlert: { required: true }, approvalThreshold: { required: true } }, async function (v, f) {
    await api.settings.update({ companyName: v.companyName, currency: v.currency, timezone: v.timezone, lowBalanceAlert: v.lowBalanceAlert.replace(/,/g, ''), approvalThreshold: v.approvalThreshold.replace(/,/g, '') });
    CP.toast('Company settings saved', { type: 'success' }); setTimeout(function () { location.reload(); }, 600);
  });
  run(nf, {}, async function (v, f) { var n = {}; Object.keys(s.notifications).forEach(function (k) { n[k] = !!f.elements[k].checked; }); await api.settings.update({ notifications: n }); done(f, 'Notification preferences saved'); });

  /* ----- workspace (owners and admins) ----- */
  var danger = $('#dangerPanel'); danger.hidden = !admin || me.isDemo;
  $('#clearData').addEventListener('click', async function () {
    var ok = await CP.confirm({ title: 'Clear the sample data?', message: 'This removes every transaction, scheduled payment and approval request so you can start with your own numbers. Your account balances reset to zero.', confirmText: 'Clear sample data', danger: true }); if (!ok) return;
    try { await api.settings.clearSampleData(); CP.toast('Workspace cleared', { type: 'success' }); } catch (err) { ui.handle(err); }
  });
  var del = $('#deleteWs'); del.hidden = me.role !== 'owner'; $('#deleteNote').hidden = me.role === 'owner';
  del.addEventListener('click', function () {
    var m = CP.modal.open({ title: 'Delete this workspace?', body: '<form novalidate id="delForm"><p class="muted" style="margin-bottom:14px;font-size:14px">This permanently deletes <b>' + CP.esc(me.companyName) + '</b>, all of its data, and every team member\u2019s access. It cannot be undone.</p><div class="field"><label for="dPw">Your password</label><input class="input" id="dPw" name="password" type="password" autocomplete="current-password" required></div><div class="field is-check"><label class="check" for="dOk"><input type="checkbox" id="dOk" name="ok"><span>I understand this cannot be undone.</span></label></div><div style="display:flex;justify-content:flex-end;gap:10px"><button type="button" class="btn btn-sm btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-sm btn-danger">Delete workspace</button></div></form>' });
    var f = m.body.querySelector('form'); f.querySelector('[data-close]').addEventListener('click', function () { m.close(); });
    f.addEventListener('submit', async function (e) {
      e.preventDefault(); F.clearErrors(f); var v = F.values(f); if (!v.ok) return F.showErrors(f, { ok: 'Please confirm to continue' });
      var btn = f.querySelector('[type=submit]'); F.busy(btn, true, 'Deleting\u2026');
      try { await auth.deleteWorkspace(v.password); location.href = CP.url('index.html'); } catch (err) { F.busy(btn, false); fail(f, err); }
    });
  });
})();

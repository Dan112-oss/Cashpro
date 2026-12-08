/* Accounts page  (js/pages/accounts.js) */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, D = CP.date, M = CP.fmt.money, api = CP.api, F = CP.form, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  var canManage = CP.perms(me.role, 'settings') && me.status !== 'expired';
  if (!canManage) $('#headActions').hidden = true;
  var TYPE = { checking: ['Checking', 'wallet'], savings: ['Savings', 'bolt'], credit: ['Credit', 'billing'], cash: ['Cash', 'wallet'] }, data = null;

  async function load() {
    try { data = await api.accounts.list(); } catch (e) { return ui.handle(e); }
    var hist = await Promise.all(data.accounts.map(function (a) { return api.accounts.history(a.id, 12).catch(function () { return []; }); }));
    var big = data.accounts.slice().sort(function (a, b) { return b.balance - a.balance; })[0];
    $('#stats').innerHTML = ui.stat('wallet', 'Total balance', M(data.total), 'Across all accounts', data.total < 0 ? 'neg' : '') + ui.stat('billing', 'Accounts', data.accounts.length + (data.limit ? ' of ' + data.limit : ''), data.limit ? 'Included in your ' + CP.esc(CP.plans.get(me.plan).short) + ' plan' : 'Unlimited on your plan') + ui.stat('up', 'Largest account', CP.esc(big.name), M(big.balance));
    $('#limitNote').hidden = data.canAdd || !canManage; if (!data.canAdd) $('#limitNote').innerHTML = ui.upgrade({ requiredPlan: CP.plans.order[CP.plans.order.indexOf(me.plan) + 1] || 'premium', message: 'Your plan includes up to ' + data.limit + ' accounts. Upgrade to add more.' });
    $('#accGrid').innerHTML = data.accounts.map(function (a, i) {
      var t = TYPE[a.type] || TYPE.checking, acts = canManage ? '<button type="button" class="icon-btn" data-act="edit" data-id="' + a.id + '" aria-label="Edit ' + CP.esc(a.name) + '">' + ui.icon('edit', 18) + '</button><button type="button" class="icon-btn danger" data-act="del" data-id="' + a.id + '" aria-label="Delete ' + CP.esc(a.name) + '">' + ui.icon('trash', 18) + '</button>' : '';
      return '<article class="dcard acc-card" data-id="' + a.id + '"><div class="dc-head"><span class="dc-ico">' + ui.icon(t[1]) + '</span><h2>' + CP.esc(a.name) + '</h2><span class="badge" style="margin-left:auto">' + t[0] + '</span></div>' +
        '<p class="big num ' + (a.balance < 0 ? 'neg' : '') + '">' + M(a.balance) + '</p><div class="spark" id="sp' + i + '" aria-hidden="true"></div>' +
        (a.share ? '<div class="acc-share" title="' + Math.round(a.share) + '% of your money"><i style="width:' + Math.max(2, Math.round(a.share)) + '%"></i></div><p class="dc-note">' + Math.round(a.share) + '% of your total</p>' : '') +
        '<p class="dc-note">' + a.txnCount + ' transaction' + (a.txnCount === 1 ? '' : 's') + (a.lastActivity ? ' &middot; last ' + D.format(a.lastActivity, 'short') : '') + '</p>' +
        '<div class="acc-foot"><a class="btn btn-sm btn-ghost" href="' + ui.href('transactions') + '?account=' + a.id + '">View transactions</a><span class="row-actions">' + acts + '</span></div></article>';
    }).join('');
    data.accounts.forEach(function (a, i) { if (hist[i].length) CP.charts.spark($('#sp' + i), hist[i].map(function (h) { return h.balance; }), a.balance < 0 ? '#FF5A5A' : '#3DDC84'); });
  }

  function form(a) {
    var editing = !!a;
    var html = '<form novalidate id="accForm"><div class="field"><label for="aName">Account name</label><input class="input" id="aName" name="name" maxlength="60" autocomplete="off" placeholder="e.g. Operating account" value="' + CP.esc(editing ? a.name : '') + '" required></div>' +
      '<div class="row"><div class="field"><label for="aType">Type</label><select class="select" id="aType" name="type">' + api.accounts.types.map(function (k) { return '<option value="' + k + '"' + (editing && a.type === k ? ' selected' : '') + '>' + TYPE[k][0] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="aOpen">Opening balance (' + CP.currency + ')</label><input class="input" id="aOpen" name="openingBalance" inputmode="decimal" autocomplete="off" placeholder="0.00" value="' + (editing ? a.openingBalance : '') + '"><p class="hint">What was in the account before your first transaction here.</p></div></div>' +
      '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:6px"><button type="button" class="btn btn-sm btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-sm">' + (editing ? 'Save changes' : 'Add account') + '</button></div></form>';
    var m = CP.modal.open({ title: editing ? 'Edit account' : 'Add account', body: html }), f = m.body.querySelector('form');
    f.querySelector('[data-close]').addEventListener('click', function () { m.close(); });
    f.addEventListener('submit', async function (e) {
      e.preventDefault(); F.clearErrors(f); var v = F.values(f), btn = f.querySelector('[type=submit]'); F.busy(btn, true, 'Saving\u2026');
      try { if (editing) await api.accounts.update(a.id, v); else await api.accounts.create(v); m.close(); CP.toast(editing ? 'Account updated' : 'Account added', { type: 'success' }); load(); }
      catch (err) { F.busy(btn, false); if (err.code === 'validation') F.showErrors(f, err.fields); else { m.close(); if (err.code === 'plan') CP.toast(err.message + ' Upgrade to add more.', { type: 'error', ms: 5000 }); else ui.handle(err); } }
    });
  }
  $('#addAcc').addEventListener('click', function () { form(); });
  CP.on($('#accGrid'), 'click', '[data-act]', async function (e, b) {
    var a = data.accounts.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0]; if (!a) return;
    if (b.getAttribute('data-act') === 'edit') return form(a);
    var ok = await CP.confirm({ title: 'Delete account?', message: a.name + ' will be removed. This cannot be undone.', confirmText: 'Delete', danger: true }); if (!ok) return;
    try { await api.accounts.remove(a.id); CP.toast('Account deleted', { type: 'success' }); load(); } catch (err) { ui.handle(err); }
  });
  await load();
})();

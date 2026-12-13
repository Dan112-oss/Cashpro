/* Billing page  (js/pages/billing.js)  Owners and admins. DEMO: no real payment is taken. */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, D = CP.date, M = CP.fmt.money, api = CP.api, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  var LABEL = { insights: 'AI insights', expenses: 'Expense breakdown', scheduled: 'Scheduled payments', forecast: 'Cash flow forecast', 'ask-ai': 'Ask AI assistant', reports: 'Detailed reports', export: 'CSV export', team: 'Team roles and approvals', priority: 'Priority support' };
  var bill, invoices, cycle = 'monthly', reload = function () { setTimeout(function () { location.reload(); }, 700); };
  var STATUS = { trial: ['Free trial', 'badge-blue'], active: ['Active', 'badge-green'], canceled: ['Cancelled', 'badge-amber'], expired: ['Ended', 'badge-red'] };

  /* A live backend answers with { url } (Stripe Checkout or the customer portal): follow it. The demo answers with the updated plan. */
  function follow(r) { if (r && typeof r.url === 'string' && /^https:\/\//.test(r.url)) { CP.toast('Opening secure payment page\u2026'); location.href = r.url; return true; } return false; }
  (function backFromStripe() {
    var q = CP.params().get('checkout');
    if (!q) return;
    if (q === 'success') CP.toast('Thank you! Your payment is being confirmed. This page updates in a moment.', { type: 'success', ms: 6000 });
    else if (q === 'cancelled') CP.toast('Checkout was cancelled. Nothing was charged.', { ms: 5000 });
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    if (q === 'success') setTimeout(function () { location.reload(); }, 4000);
  })();

  /* Say clearly what kind of payments this is: simulated (demo), Stripe test mode, or live */
  (async function modeNote() {
    var box = $('#modeNote'); if (!box) return;
    var cfg = CP.config || {}, msg = '';
    if (cfg.backend !== 'supabase') msg = 'This is a demo. Card payments are simulated and no real money is taken. The live version uses Stripe.';
    else {
      try {
        var r = await fetch((cfg.apiBase || '') + '/api/config', { cache: 'no-store' }), j = await r.json();
        if (j.stripe === 'test') msg = 'Test mode: payments run on Stripe\u2019s test system. Pay with card 4242 4242 4242 4242, any future expiry date and any 3-digit code. No real money is taken.';
        else if (j.stripe === 'off') msg = 'Payments are not switched on yet.';
      } catch (e) { /* no note if the server cannot be reached */ }
    }
    if (msg) { box.innerHTML = '<div class="alert alert-info mt"></div>'; box.firstChild.textContent = msg; }
  })();

  async function load() {
    try { var r = await Promise.all([api.billing.get(), api.billing.invoices()]); bill = r[0]; invoices = r[1]; } catch (e) { return ui.handle(e); }
    cycle = bill.cycle; CP.$$('input[name=cyc]').forEach(function (x) { x.checked = x.value === cycle; });
    current(); plans(); invoiceRows();
  }

  function current() {
    var st = STATUS[bill.status] || STATUS.active, line;
    if (bill.status === 'trial') line = 'Your free trial ends on <b>' + D.format(bill.trialEndsAt, 'long') + '</b> (' + bill.daysLeft + ' day' + (bill.daysLeft === 1 ? '' : 's') + ' left).';
    else if (bill.status === 'active') line = 'Renews on <b>' + D.format(bill.nextBilling, 'long') + '</b>.';
    else if (bill.status === 'canceled') line = 'Cancelled. Active until <b>' + D.format(bill.endsOn, 'long') + '</b>.';
    else line = 'Your plan has ended. Your data is read-only until you choose a plan.';
    var btn = bill.status === 'trial' ? '<button type="button" class="btn btn-sm" id="subNow">Subscribe now</button>' : bill.status === 'active' ? '<button type="button" class="btn btn-sm btn-ghost" id="cancelBtn">Cancel plan</button>' : bill.status === 'canceled' && !(bill.endsOn && D.today() > bill.endsOn) ? '<button type="button" class="btn btn-sm" id="resumeBtn">Resume plan</button>' : '<a class="btn btn-sm" href="#plans">Choose a plan</a>';
    $('#curPlan').innerHTML = '<div class="cur-head"><div><h2>' + CP.esc(bill.planName) + '</h2><span class="badge ' + st[1] + '">' + st[0] + '</span></div><div class="cur-price"><b>' + M(bill.perMonth) + '</b><span>/month</span><small>' + (bill.cycle === 'yearly' ? 'billed yearly (' + M(bill.charge) + ')' : 'billed monthly') + '</small></div></div>' +
      '<p class="cur-line">' + line + '</p><p class="cur-line muted">Payment method: ' + (bill.paymentMethod ? CP.esc(bill.paymentMethod.brand) + ' ending ' + CP.esc(bill.paymentMethod.last4) + (bill.paymentMethod.demo ? ' (demo card)' : '') : 'none yet') + '</p><div class="cur-actions">' + btn + '</div>';
  }

  var rank = function (id) { return CP.plans.order.indexOf(id); };
  function plans() {
    $('#planGrid').innerHTML = CP.plans.order.map(function (id) {
      var p = CP.plans.get(id), same = id === bill.plan, perMo = CP.plans.perMonth(id, cycle), usable = bill.status === 'active' || bill.status === 'trial';
      var label, dis = false;
      if (same && cycle === bill.cycle && usable) { label = 'Current plan'; dis = true; }
      else if (same && usable) label = 'Switch to ' + cycle;
      else if (bill.status === 'trial') label = 'Switch to ' + p.short;
      else if (bill.status === 'active') label = rank(id) > rank(bill.plan) ? 'Upgrade' : 'Downgrade';
      else label = 'Subscribe';
      var feats = p.features.map(function (f) { return '<li>' + CP.esc(LABEL[f] || f) + '</li>'; });
      feats.push('<li>' + (p.forecastMonths ? 'Forecast up to ' + p.forecastMonths + ' months' : 'No forecast') + '</li>', '<li>' + (p.accounts ? 'Up to ' + p.accounts + ' accounts' : 'Unlimited accounts') + '</li>');
      return '<article class="plan-pick' + (same ? ' is-current' : '') + '"><h3>' + CP.esc(p.name) + (same ? ' <span class="badge badge-orange">Yours</span>' : '') + '</h3><p class="plan-price"><b>' + M(perMo) + '</b>/month</p><p class="dc-note">' + (cycle === 'yearly' ? 'Billed ' + M(CP.plans.charge(id, 'yearly')) + ' a year' : 'Billed monthly') + '</p><ul class="ticks">' + feats.join('') + '</ul><button type="button" class="btn btn-sm' + (dis || same ? ' btn-ghost' : '') + '" data-plan="' + id + '"' + (dis ? ' disabled' : '') + '>' + label + '</button></article>';
    }).join('');
  }
  CP.$$('input[name=cyc]').forEach(function (r) { r.addEventListener('change', function () { cycle = r.value; plans(); }); });

  function invoiceRows() {
    $('#invRows').innerHTML = invoices.length ? invoices.map(function (i) {
      return '<tr><td>' + D.format(i.date, 'short') + '</td><td>' + CP.esc(CP.plans.get(i.plan).name) + ' (' + (i.cycle || 'monthly') + ')</td><td class="r num">' + M(i.amount) + '</td><td><span class="badge badge-green">Paid</span></td><td class="r"><button type="button" class="btn btn-sm btn-ghost" data-inv="' + i.id + '">View</button></td></tr>';
    }).join('') : '<tr><td colspan="5" class="muted" style="padding:20px 12px">No invoices yet. They appear here after you subscribe.</td></tr>';
  }
  CP.on($('#invRows'), 'click', '[data-inv]', function (e, b) {
    var i = invoices.filter(function (x) { return x.id === b.getAttribute('data-inv'); })[0]; if (!i) return;
    var m = CP.modal.open({ title: 'Invoice', body: '<div class="invoice"><div class="inv-top"><div><b>Cashpro</b><br><span class="muted">Invoice ' + CP.esc(i.id.toUpperCase()) + '</span></div><div class="r"><b>' + D.format(i.date, 'long') + '</b><br><span class="badge badge-green">Paid</span></div></div><p class="muted" style="margin-top:16px">Billed to</p><p><b>' + CP.esc(me.companyName) + '</b></p><table class="table plain" style="margin-top:12px"><thead><tr><th>Description</th><th class="r">Amount</th></tr></thead><tbody><tr><td>' + CP.esc(CP.plans.get(i.plan).name) + ', billed ' + (i.cycle || 'monthly') + '</td><td class="r num">' + M(i.amount) + '</td></tr></tbody><tfoot><tr><td>Total paid</td><td class="r num">' + M(i.amount) + '</td></tr></tfoot></table><p class="dc-note" style="margin-top:14px">Demo invoice. No real payment was taken.</p></div>', actions: [{ label: 'Close', kind: 'ghost', value: false }, { label: 'Print', keepOpen: true, onClick: function () { document.body.classList.add('print-invoice'); window.print(); setTimeout(function () { document.body.classList.remove('print-invoice'); }, 500); } }] });
  });

  /* ----- choosing a plan ----- */
  CP.on($('#planGrid'), 'click', '[data-plan]', function (e, b) {
    var id = b.getAttribute('data-plan'), p = CP.plans.get(id), old = CP.plans.get(bill.plan), lost = old.features.filter(function (f) { return p.features.indexOf(f) < 0; }).map(function (f) { return LABEL[f] || f; });
    var trial = bill.status === 'trial', total = cycle === 'yearly' ? M(CP.plans.charge(id, 'yearly')) + ' a year' : M(CP.plans.charge(id, 'monthly')) + ' a month';
    var warn = lost.length && rank(id) < rank(bill.plan) ? '<div class="alert alert-warning">You will lose access to: ' + lost.map(CP.esc).join(', ') + '.</div>' : '';
    var m = CP.modal.open({ title: (trial ? 'Switch to ' : 'Choose ') + p.short + '?', body: warn + '<p><b>' + CP.esc(p.name) + '</b>, ' + M(CP.plans.perMonth(id, cycle)) + '/month, billed ' + cycle + '.</p><p class="muted" style="margin-top:8px;font-size:14px">' + (trial ? 'You can switch now and keep your free trial, or subscribe straight away.' : 'You will be charged ' + total + '.') + ' Demo: no real payment is taken.</p>',
      actions: trial ? [{ label: 'Cancel', kind: 'ghost', value: null }, { label: 'Switch, keep trial', kind: 'ghost', value: 'switch' }, { label: 'Subscribe now', value: 'pay' }] : [{ label: 'Cancel', kind: 'ghost', value: null }, { label: 'Confirm', value: bill.status === 'active' ? 'change' : 'pay' }] });
    m.closed.then(async function (v) {
      if (!v) return;
      try { var r = (v === 'switch' || v === 'change') ? await api.billing.changePlan(id, cycle) : await api.billing.subscribe(id, cycle); if (follow(r)) return; CP.toast('Plan updated', { type: 'success' }); reload(); } catch (err) { ui.handle(err); }
    });
  });
  CP.on($('#curPlan'), 'click', '#subNow', async function () { try { var r = await api.billing.subscribe(bill.plan, bill.cycle); if (follow(r)) return; CP.toast('Subscribed. Thank you!', { type: 'success' }); reload(); } catch (err) { ui.handle(err); } });
  CP.on($('#curPlan'), 'click', '#cancelBtn', async function () {
    var ok = await CP.confirm({ title: 'Cancel your plan?', message: 'You keep full access until ' + D.format(bill.nextBilling, 'long') + '. After that your data becomes read-only. You can resume any time before then.', confirmText: 'Cancel plan', cancelText: 'Keep plan', danger: true }); if (!ok) return;
    try { var r = await api.billing.cancel(); if (follow(r)) return; CP.toast('Plan cancelled', { type: 'success' }); reload(); } catch (err) { ui.handle(err); }
  });
  CP.on($('#curPlan'), 'click', '#resumeBtn', async function () { try { var r = await api.billing.resume(); if (follow(r)) return; CP.toast('Plan resumed', { type: 'success' }); reload(); } catch (err) { ui.handle(err); } });
  await load();
})();

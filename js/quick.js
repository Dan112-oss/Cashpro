/* CashPro quick forms  (js/quick.js)
   Modal forms shared by the dashboard (Quick Tasks) and the transactions page.
     CashPro.quick.transaction(txnOrNull, onSaved)   add or edit a transaction
     CashPro.quick.schedule(onSaved)                 schedule a payment (Growth and up)
     CashPro.quick.invoice(onSaved)                  create an invoice = an expected payment under Scheduled (Growth and up)
   Needs utils.js, data.js, auth.js, api.js and layout.js (for CashPro.ui). */
(function (w, d) {
  'use strict';
  var CP = w.CashPro, api = CP.api, F = CP.form, D = CP.date, M = CP.fmt.money, ui = CP.ui;
  var out = function (sel) { return CP.categories.filter(function (c) { return c.kind === 'out'; }).map(function (c) { return '<option' + (c.id === sel ? ' selected' : '') + '>' + c.id + '</option>'; }).join(''); };
  var catOptions = function (type, sel) { return type === 'in' ? '<option>Revenue</option>' : out(sel); };
  var foot = function (label) { return '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:6px"><button type="button" class="btn btn-sm btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-sm">' + label + '</button></div>'; };

  /* Opens a modal with a form, runs submit(values) and handles validation / plan / approval errors in one place */
  function open(title, html, submit, ok) {
    var m = CP.modal.open({ title: title, body: html }), form = m.body.querySelector('form');
    form.querySelector('[data-close]').addEventListener('click', function () { m.close(); });
    form.addEventListener('submit', async function (e) {
      e.preventDefault(); F.clearErrors(form);
      var btn = form.querySelector('[type=submit]'); F.busy(btn, true, 'Saving\u2026');
      try { await submit(F.values(form), form); m.close(); CP.toast(ok.msg, { type: 'success' }); if (ok.done) ok.done(); }
      catch (err) {
        F.busy(btn, false);
        if (err.code === 'validation') F.showErrors(form, err.fields);
        else if (err.code === 'approval_required' && ok.approval) ok.approval(err, form, m);
        else if (err.code === 'plan') { m.close(); CP.toast(err.message + ' Upgrade to use it.', { type: 'error', ms: 5000 }); }
        else { m.close(); ui.handle(err); }
      }
    });
    return m;
  }
  var money = function (v) { return String(v).replace(/[,\s]/g, ''); };

  /* transaction(existing|null, onSaved, { prefill:{description,amount,category,type}, approvalId }) */
  async function transaction(t, done, opts) {
    opts = opts || {}; var pre = opts.prefill || {};
    var editing = !!t, type = editing ? (t.amount < 0 ? 'out' : 'in') : (pre.type || 'out'), accounts = [];
    if (!editing) { try { accounts = await api.transactions.accounts(); } catch (e) { return ui.handle(e); } }
    var html = '<form novalidate id="txnForm">' +
      '<div class="field"><span class="label" id="typeL">Type</span><div class="seg" role="radiogroup" aria-labelledby="typeL"><label><input type="radio" name="type" value="out"' + (type === 'out' ? ' checked' : '') + '><span>Money out</span></label><label><input type="radio" name="type" value="in"' + (type === 'in' ? ' checked' : '') + '><span>Money in</span></label></div></div>' +
      '<div class="field"><label for="fDesc">Description</label><input class="input" id="fDesc" name="description" maxlength="120" autocomplete="off" value="' + CP.esc(editing ? t.description : (pre.description || '')) + '" required></div>' +
      '<div class="row"><div class="field"><label for="fAmt">Amount (' + CP.currency + ')</label><input class="input" id="fAmt" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="' + (editing ? Math.abs(t.amount) : (pre.amount || '')) + '" required></div>' +
      '<div class="field"><label for="fDate">Date</label><input class="input" id="fDate" name="date" type="date" value="' + (editing ? t.date : D.today()) + '" required></div></div>' +
      '<div class="row"><div class="field"><label for="fCategory">Category</label><select class="select" id="fCategory" name="category">' + catOptions(type, editing ? t.category : (pre.category || '')) + '</select></div>' +
      '<div class="field"><label for="fSt">Status</label><select class="select" id="fSt" name="status"><option value="cleared"' + (!editing || t.status === 'cleared' ? ' selected' : '') + '>Cleared</option><option value="pending"' + (editing && t.status === 'pending' ? ' selected' : '') + '>Pending</option></select></div></div>' +
      (!editing && accounts.length > 1 ? '<div class="field"><label for="fAcc">Account</label><select class="select" id="fAcc" name="account">' + accounts.map(function (a) { return '<option value="' + a.id + '">' + CP.esc(a.name) + '</option>'; }).join('') + '</select></div>' : '') +
      foot(editing ? 'Save changes' : 'Add transaction') + '</form>';
    var m = open(editing ? 'Edit transaction' : 'Add transaction', html, function (v) {
      var p = { type: v.type, description: v.description, amount: money(v.amount), category: v.category, date: v.date, status: v.status }; if (v.account) p.account = v.account; if (opts.approvalId) p.approvalId = opts.approvalId;
      return editing ? api.transactions.update(t.id, p) : api.transactions.create(p);
    }, { msg: editing ? 'Transaction updated' : 'Transaction added', done: done, approval: async function (err, form, mod) {
      var v = F.values(form), go = await CP.confirm({ title: 'Approval needed', message: 'Payments above ' + M(err.threshold) + ' need an approval first. Request approval now?', confirmText: 'Request approval' });
      if (!go) return;
      try { await api.approvals.request({ title: v.description, amount: money(v.amount), category: v.category }); mod.close(); CP.toast('Approval requested. You can record the payment once it is approved.', { type: 'success', ms: 5000 }); } catch (e2) { ui.handle(e2); }
    } });
    CP.$$('input[name=type]', m.body).forEach(function (r) { r.addEventListener('change', function () { m.body.querySelector('#fCategory').innerHTML = catOptions(r.value, ''); }); });
  }

  /* schedule(done)  or  schedule(done, existingItem) to edit. The direction (money in or out) of an existing item is kept. */
  function schedule(done, s) {
    var editing = !!s, inc = editing && s.amount > 0;
    var html = '<form novalidate id="schedForm"><div class="field"><label for="sName">' + (inc ? 'Name' : 'What is the payment for?') + '</label><input class="input" id="sName" name="name" maxlength="120" autocomplete="off" placeholder="e.g. Office rent" value="' + CP.esc(editing ? s.name : '') + '" required></div>' +
      '<div class="row"><div class="field"><label for="sAmt">Amount (' + CP.currency + ')</label><input class="input" id="sAmt" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="' + (editing ? Math.abs(s.amount) : '') + '" required></div>' +
      '<div class="field"><label for="sDue">Due date</label><input class="input" id="sDue" name="dueDate" type="date" value="' + (editing ? s.dueDate : D.addDays(D.today(), 7)) + '" required></div></div>' +
      '<div class="row"><div class="field"><label for="sCat">Category</label><select class="select" id="sCat" name="category">' + (inc ? '<option>Revenue</option>' : out(editing ? s.category : '')) + '</select></div>' +
      '<div class="field"><label for="sRec">Repeats</label><select class="select" id="sRec" name="recurring">' + [['none', 'Does not repeat'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']].map(function (r) { return '<option value="' + r[0] + '"' + (editing && s.recurring === r[0] ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select></div></div>' + foot(editing ? 'Save changes' : 'Schedule payment') + '</form>';
    open(editing ? 'Edit scheduled payment' : 'Schedule payment', html, function (v) {
      var p = { name: v.name, type: inc ? 'in' : 'out', amount: money(v.amount), category: v.category, dueDate: v.dueDate, recurring: v.recurring };
      return editing ? api.scheduled.update(s.id, p) : api.scheduled.create(p);
    }, { msg: editing ? 'Scheduled payment updated' : 'Payment scheduled', done: done });
  }

  function reschedule(s, done) {
    var html = '<form novalidate id="reForm"><p class="muted" style="margin-bottom:14px;font-size:14px">' + CP.esc(s.name) + ' is due ' + D.format(s.dueDate, 'long') + '.</p>' +
      '<div class="field"><label for="rDue">New due date</label><input class="input" id="rDue" name="dueDate" type="date" value="' + s.dueDate + '" required></div>' +
      '<div class="chips" style="margin:-6px 0 14px"><button type="button" data-add="7">+1 week</button><button type="button" data-add="14">+2 weeks</button><button type="button" data-add="30">+1 month</button></div>' + foot('Reschedule') + '</form>';
    var m = open('Reschedule', html, function (v) { return api.scheduled.reschedule(s.id, v.dueDate); }, { msg: 'Payment rescheduled', done: done });
    CP.$$('[data-add]', m.body).forEach(function (b) { b.addEventListener('click', function () { var i = m.body.querySelector('#rDue'); i.value = D.addDays(i.value && D.valid(i.value) ? i.value : s.dueDate, +b.getAttribute('data-add')); }); });
  }

  function invoice(done) {
    var no = 'INV-' + (1000 + Math.floor(Math.random() * 9000));
    var html = '<form novalidate id="invForm"><p class="muted" style="margin-bottom:14px;font-size:14px">This adds an expected payment to your Scheduled list, so it shows up in your forecast.</p>' +
      '<div class="field"><label for="iCust">Customer</label><input class="input" id="iCust" name="customer" maxlength="80" autocomplete="off" placeholder="e.g. Acme Retail" required></div>' +
      '<div class="row"><div class="field"><label for="iNo">Invoice number</label><input class="input" id="iNo" name="number" maxlength="30" autocomplete="off" value="' + no + '" required></div>' +
      '<div class="field"><label for="iAmt">Amount (' + CP.currency + ')</label><input class="input" id="iAmt" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" required></div></div>' +
      '<div class="field"><label for="iDue">Due date</label><input class="input" id="iDue" name="dueDate" type="date" value="' + D.addDays(D.today(), 14) + '" required></div>' + foot('Create invoice') + '</form>';
    open('Create invoice', html, function (v, form) {
      var fields = {}; if (!v.customer) fields.customer = 'Enter the customer'; if (!v.number) fields.number = 'Enter an invoice number';
      if (Object.keys(fields).length) throw CP.ApiError('validation', 'Please fix the highlighted fields.', { fields: fields });
      return api.scheduled.create({ name: v.number + ' \u00b7 ' + v.customer, type: 'in', amount: money(v.amount), category: 'Revenue', dueDate: v.dueDate, recurring: 'none' });
    }, { msg: 'Invoice created', done: done });
  }
  CP.quick = { transaction: transaction, schedule: schedule, reschedule: reschedule, invoice: invoice };
})(window, document);

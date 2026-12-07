/* Scheduled payments page  (js/pages/scheduled.js) */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, D = CP.date, M = CP.fmt.money, api = CP.api, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  var canWrite = CP.perms(me.role, 'write') && me.status !== 'expired';
  if (!CP.plans.has(me.plan, 'scheduled')) { $('#headActions').hidden = true; $('#schedBody').innerHTML = ui.upgrade({ requiredPlan: 'growth', message: 'Track upcoming and recurring payments, mark them paid and see them in your forecast.' }); return; }
  if (!canWrite) $('#headActions').hidden = true;

  var list = [], filter = 'all', byId = {};
  var today = D.today();
  /* how many times does this item fall due between today and `days` from now? (a late item counts once, today) */
  function times(s, days) {
    var end = D.addDays(today, days); if (s.status === 'paid' && s.recurring === 'none') return 0;
    if (s.recurring === 'none') return (s.dueDate < today ? today : s.dueDate) <= end ? 1 : 0;
    var n = 0, late = false;
    for (var k = 0; k < 400; k++) {
      var dt = s.recurring === 'weekly' ? D.addDays(s.dueDate, 7 * k) : s.recurring === 'yearly' ? D.addMonths(s.dueDate, 12 * k) : D.addMonths(s.dueDate, k);
      if (dt > end) break; if (dt >= today) n++; else if (!late) { n++; late = true; }
    }
    return n;
  }
  function summary() {
    var up = list.filter(function (s) { return s.status === 'upcoming'; }), o7 = 0, c7 = 0, o30 = 0, i30 = 0;
    up.forEach(function (s) { var a = times(s, 7), b = times(s, 30); if (s.amount < 0) { o7 += -s.amount * a; c7 += a; o30 += -s.amount * b; } else i30 += s.amount * b; });
    $('#s7').textContent = c7 ? M(o7) + ' (' + c7 + ')' : '$0'; $('#s30').textContent = M(o30); $('#sIn').textContent = M(i30);
    var over = up.filter(function (s) { return s.overdue; }).length; $('#sOver').textContent = over; $('#sOver').className = over ? 'neg' : '';
  }
  var pass = { all: function (s) { return s.status === 'upcoming'; }, out: function (s) { return s.status === 'upcoming' && s.amount < 0; }, 'in': function (s) { return s.status === 'upcoming' && s.amount > 0; }, overdue: function (s) { return s.status === 'upcoming' && s.overdue; }, paid: function (s) { return s.status === 'paid'; } };
  var REP = { none: 'One-off', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };
  function rel(s) { if (s.status === 'paid') return 'Paid ' + D.format(s.paidOn || s.dueDate, 'short'); var n = s.daysUntil; return n < 0 ? 'overdue by ' + (-n) + ' day' + (n === -1 ? '' : 's') : n === 0 ? 'due today' : n === 1 ? 'due tomorrow' : 'in ' + n + ' days'; }
  function row(s) {
    var inc = s.amount > 0, acts = '';
    if (canWrite) {
      var b = function (act, icon, label, cls) { return '<button type="button" class="icon-btn ' + (cls || '') + '" data-act="' + act + '" data-id="' + s.id + '" aria-label="' + label + ' ' + CP.esc(s.name) + '" title="' + label + '">' + ui.icon(icon, 18) + '</button>'; };
      acts = '<div class="row-actions">' + (s.status === 'upcoming' ? b('paid', 'check', inc ? 'Mark received:' : 'Mark paid:') : '') + (s.undoable ? b('undo', 'undo', 'Undo last payment of') : '') + (s.status === 'upcoming' ? b('resched', 'scheduled', 'Reschedule') + b('edit', 'edit', 'Edit') : '') + b('del', 'trash', 'Delete', 'danger') + '</div>';
    }
    return '<tr class="' + (s.overdue && s.status === 'upcoming' ? 'row-over' : '') + '"><td class="t-date">' + D.format(s.dueDate, 'short') + '<br><span class="due">' + rel(s) + '</span></td><td class="t-desc" title="' + CP.esc(s.name) + '">' + CP.esc(s.name) + '</td><td class="t-cat">' + ui.chip(s.category) + '</td><td class="t-status"><span class="badge ' + (s.recurring === 'none' ? '' : 'badge-blue') + '">' + REP[s.recurring] + '</span></td><td class="t-amt r ' + (inc ? 'pos' : 'neg') + '">' + M(s.amount, { signed: true }) + '</td><td class="t-act">' + acts + '</td></tr>';
  }
  function render() {
    var rows = list.filter(pass[filter]); byId = {}; list.forEach(function (s) { byId[s.id] = s; });
    $('#tblWrap').hidden = !rows.length; $('#empty').hidden = !!rows.length;
    if (!rows.length) $('#empty').innerHTML = filter === 'all' ? ui.empty('Nothing scheduled', canWrite ? 'Schedule a payment or create an invoice to see it here and in your forecast.' : 'Nothing is scheduled yet.', canWrite ? '<button type="button" class="btn btn-sm" id="emptyAdd">Schedule a payment</button>' : '') : ui.empty('Nothing here', { out: 'No upcoming payments out.', 'in': 'No money expected in.', overdue: 'Nothing is overdue.', paid: 'No one-off payments have been marked paid yet.' }[filter]);
    $('#rows').innerHTML = rows.map(row).join('');
    $('#live').textContent = rows.length + ' item' + (rows.length === 1 ? '' : 's') + ' shown';
  }
  async function load() {
    try { list = await api.scheduled.list(); } catch (e) { return ui.handle(e); }
    summary(); render();
  }
  CP.$$('.filters-lite button').forEach(function (b) { b.addEventListener('click', function () { filter = b.getAttribute('data-f'); CP.$$('.filters-lite button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); render(); }); });
  CP.on($('#empty'), 'click', '#emptyAdd', function () { CP.quick.schedule(load); });
  $('#addBtn').addEventListener('click', function () { CP.quick.schedule(load); });
  $('#invBtn').addEventListener('click', function () { CP.quick.invoice(load); });
  CP.on($('#tbl'), 'click', '[data-act]', async function (e, b) {
    var s = byId[b.getAttribute('data-id')]; if (!s) return; var act = b.getAttribute('data-act');
    try {
      if (act === 'paid') { await api.scheduled.markPaid(s.id); CP.toast((s.amount < 0 ? 'Marked as paid' : 'Marked as received') + ' and added to your transactions', { type: 'success' }); await load(); }
      else if (act === 'undo') { await api.scheduled.undoPaid(s.id); CP.toast('Payment undone', { type: 'success' }); await load(); }
      else if (act === 'resched') CP.quick.reschedule(s, load);
      else if (act === 'edit') CP.quick.schedule(load, s);
      else if (act === 'del') { var ok = await CP.confirm({ title: 'Delete scheduled payment?', message: s.name + (s.recurring !== 'none' ? ' repeats ' + REP[s.recurring].toLowerCase() + '. All future payments will be removed.' : ' will be removed.'), confirmText: 'Delete', danger: true }); if (ok) { await api.scheduled.remove(s.id); CP.toast('Deleted', { type: 'success' }); await load(); } }
    } catch (err) { ui.handle(err); }
  });
  await load();
})();

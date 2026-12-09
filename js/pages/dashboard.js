/* Dashboard page  (js/pages/dashboard.js)  Layout follows the Figma dashboard. */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, D = CP.date, M = CP.fmt.money, api = CP.api, F = CP.form, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  if (CP.params().get('denied')) CP.toast('Your role does not have access to that page.', { type: 'error', ms: 5000 });
  var canWrite = CP.perms(me.role, 'write') && me.status !== 'expired', hasSched = CP.plans.has(me.plan, 'scheduled'), hasAI = CP.plans.has(me.plan, 'ask-ai');
  var state = { period: 'month', status: '', range: '12m' };
  var plan = function (err) { return err && err.code === 'plan' ? ui.upgrade(err) : '<p class="dc-note">' + CP.esc((err && err.message) || 'Could not load this.') + '</p>'; };
  var arrow = function (pct, label) {
    if (pct === null) return '<span class="dc-note">No data for the previous period</span>';
    return '<span class="chg ' + (pct >= 0 ? 'up' : 'down') + '">' + ui.icon(pct >= 0 ? 'up' : 'down', 14) + (pct >= 0 ? '+' : '') + CP.fmt.pct(Math.abs(pct)).replace('\u2212', '') + '</span>' + (label ? ' <span class="dc-note">' + label + '</span>' : '');
  };

  /* ---------- period helpers ---------- */
  function range() {
    var t = D.today(), y = +t.slice(0, 4), r;
    if (state.period === 'month') r = { from: D.startOfMonth(t), to: t, pf: D.startOfMonth(D.addMonths(t, -1)), pt: D.endOfMonth(D.addMonths(t, -1)), vs: 'vs last month' };
    else if (state.period === 'last') { var f = D.startOfMonth(D.addMonths(t, -1)); r = { from: f, to: D.endOfMonth(f), pf: D.startOfMonth(D.addMonths(f, -1)), pt: D.endOfMonth(D.addMonths(f, -1)), vs: 'vs the month before' }; }
    else if (state.period === '3m') { var f3 = D.startOfMonth(D.addMonths(t, -2)); r = { from: f3, to: t, pf: D.startOfMonth(D.addMonths(f3, -3)), pt: D.addDays(f3, -1), vs: 'vs the previous 3 months' }; }
    else r = { from: y + '-01-01', to: t, pf: (y - 1) + '-01-01', pt: D.addMonths(t, -12), vs: 'vs the same period last year' };
    return r;
  }
  var pct = function (now, before) { return before ? (now - before) / Math.abs(before) * 100 : null; };

  /* ---------- top row ---------- */
  async function top() {
    var r = range(), L = function (o) { return api.transactions.list(Object.assign({ pageSize: 1 }, o)); };
    var res = await Promise.allSettled([api.dashboard.summary(), L({ type: 'in', from: r.from, to: r.to, status: state.status }), L({ type: 'in', from: r.pf, to: r.pt, status: state.status }), L({ from: r.from, to: r.to }), L({ from: r.from }), api.expenses.breakdown({ from: r.from, to: r.to }), api.cashflow.monthly(7)]);
    var v = function (i) { return res[i].status === 'fulfilled' ? res[i].value : null; };
    if (res[0].status === 'rejected') { if (res[0].reason && res[0].reason.code === 'unauthorized') return ui.handle(res[0].reason); $('#balVal').textContent = '\u2013'; $('#balChg').innerHTML = plan(res[0].reason); }
    var s = v(0), cur = v(1), prev = v(2), net = v(3), toNow = v(4);
    if (s) {
      $('#balVal').textContent = M(s.balance);
      var start = net && toNow ? s.balance - toNow.totals.net : null;
      $('#balChg').innerHTML = net && start > 0 ? arrow(net.totals.net / start * 100) + ' <span class="dc-note">balance change</span>' : '';
      feed(s);
    }
    if (cur) { $('#revVal').textContent = M(cur.totals.inflow); $('#revChg').innerHTML = prev ? arrow(pct(cur.totals.inflow, prev.totals.inflow)) : ''; $('#revNote').textContent = r.vs; }
    var ms = v(6); if (ms) CP.charts.spark($('#spark'), ms.map(function (m) { return m.inflow; }), '#3DDC84');
    var bd = res[5]; $('#catLegend').innerHTML = '';
    if (bd.status === 'rejected') { $('#donut').innerHTML = ''; $('#expBody').innerHTML = plan(bd.reason); }
    else {
      var items = bd.value.categories.map(function (c) { return { label: c.category, value: c.amount, color: c.color }; });
      $('#catLegend').innerHTML = items.map(function (c, i) { return '<li data-i="' + i + '"><i style="background:' + c.color + '"></i><span>' + CP.esc(c.label) + '</span><b>' + M(c.value) + '</b></li>'; }).join('');
      CP.charts.donut($('#donut'), items, { legend: $('#catLegend') });
    }
  }

  /* ---------- cash flow overview (smooth lines, month chips) ---------- */
  var overview = null;
  async function overviewChart() {
    var box = $('#cfLine'), chips = $('#monthChips'), ms;
    try { ms = await api.cashflow.monthly(12); } catch (e) { box.innerHTML = plan(e); chips.innerHTML = ''; return; }
    var t = D.today(), cur = D.monthKey(t), months;
    if (state.range === 'year') {
      var y = t.slice(0, 4); months = [];
      for (var k = 1; k <= 12; k++) { var key = y + '-' + (k < 10 ? '0' : '') + k, f = ms.filter(function (m) { return m.key === key; })[0]; months.push(f || { key: key, label: CP.MONTHS[k - 1].slice(0, 3), month: CP.MONTHS[k - 1], year: +y, inflow: 0, outflow: 0, net: 0, none: true }); }
      months.forEach(function (m) { if (m.key > cur) m.none = true; });
    } else months = ms;
    var sel = Math.max(0, months.map(function (m) { return m.key; }).indexOf(cur));
    if (overview) overview.destroy();
    var paint = function (i) { CP.$$('button', chips).forEach(function (b, k) { b.setAttribute('aria-pressed', String(k === i)); }); var b = chips.children[i]; if (b && chips.scrollWidth > chips.clientWidth) chips.scrollLeft = b.offsetLeft - (chips.clientWidth - b.offsetWidth) / 2; };   /* scroll the chip row only, never the page */
    chips.innerHTML = months.map(function (m, i) { return '<button type="button" aria-pressed="' + (i === sel) + '" aria-label="' + m.month + ' ' + m.year + '">' + m.label + '</button>'; }).join('');
    overview = CP.charts.trend(box, { title: 'Cash inflow and outflow by month', labels: months.map(function (m) { return m.label; }), selected: sel, height: 190, onSelect: paint,
      series: [{ name: 'Cash Inflow', color: '#FE4A00', values: months.map(function (m) { return m.none ? null : m.inflow; }) }, { name: 'Cash Outflow', color: '#E9E9EE', values: months.map(function (m) { return m.none ? null : m.outflow; }) }],
      tip: function (i) { var m = months[i]; if (m.none) return '<b>' + m.month + ' ' + m.year + '</b><div><span>No data yet</span></div>';
        return '<b>' + m.month + ' ' + m.year + '</b><div><span><i style="display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:6px;background:#FE4A00"></i>Cash Inflow</span><span>' + M(m.inflow) + '</span></div><div><span><i style="display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:6px;background:#E9E9EE"></i>Cash Outflow</span><span>' + M(m.outflow) + '</span></div><div class="tip-net"><span>Net</span><span class="' + (m.net < 0 ? 'neg' : 'pos') + '">' + M(m.net, { signed: true }) + '</span></div>'; } });
    chips.onclick = function (e) { var b = e.target.closest('button'); if (!b) return; overview.select(CP.$$('button', chips).indexOf(b)); };
    paint(sel);
  }

  /* ---------- cash flow projection (area, week chips) ---------- */
  async function projection() {
    var box = $('#projChart'), chips = $('#weekChips');
    if (!hasSched) { box.innerHTML = ui.upgrade({ requiredPlan: 'growth', message: 'See where your balance is heading over the next four weeks.' }); chips.innerHTML = ''; return; }
    var p; try { p = await api.cashflow.projection(28); } catch (e) { box.innerHTML = plan(e); chips.innerHTML = ''; return; }
    var days = p.days, wk = function (i) { return Math.max(1, Math.ceil(i / 7)); };
    var minI = days.map(function (x) { return x.date; }).indexOf(p.min.date), sel = Math.max(1, minI);
    var paint = function (i) { CP.$$('button', chips).forEach(function (b, k) { b.setAttribute('aria-pressed', String(k + 1 === wk(i))); }); };
    chips.innerHTML = ['1st', '2nd', '3rd', '4th'].map(function (n, k) { return '<button type="button" aria-pressed="false" data-w="' + (k + 1) + '">' + n + ' Week</button>'; }).join('');
    var chart = CP.charts.trend(box, { title: 'Projected balance for the next four weeks', labels: days.map(function (x) { return D.format(x.date, 'dayMonth'); }), selected: sel, fill: true, floor: 'min', height: 190, onSelect: paint,
      series: [{ name: 'Projected balance', color: '#FE4A00', values: days.map(function (x) { return x.balance; }) }],
      tip: function (i) { var w = wk(i), a = days[7 * (w - 1)].balance, b = days[Math.min(7 * w, days.length - 1)].balance, n = b - a;
        return '<b>' + M(days[i].balance) + '</b><div><span>' + D.format(days[i].date, 'dayMonth') + '</span></div><div class="tip-net"><span>Net week ' + w + '</span><span class="' + (n < 0 ? 'neg' : 'pos') + '">' + M(n, { signed: true }) + '</span></div>'; } });
    chips.onclick = function (e) { var b = e.target.closest('button'); if (b) chart.select(7 * (+b.getAttribute('data-w'))); };
    paint(sel);
  }

  /* ---------- scheduled, AI, quick tasks ---------- */
  async function scheduled() {
    var box = $('#sched');
    if (!hasSched) { box.innerHTML = ui.upgrade({ requiredPlan: 'growth', message: 'Track upcoming and recurring payments so nothing catches you out.' }); return; }
    try {
      var list = (await api.scheduled.list({ status: 'upcoming' })).slice(0, 5);
      box.innerHTML = list.length ? '<ul class="sched">' + list.map(function (u) { return '<li class="' + (u.amount > 0 ? 'inc' : '') + '"><span class="nm">' + CP.esc(u.name) + ' <b>' + M(Math.abs(u.amount)) + '</b></span><span>' + (u.overdue ? 'Overdue &middot; ' : '') + D.format(u.dueDate, 'long') + '</span></li>'; }).join('') + '</ul>' : '<p class="dc-note">Nothing scheduled yet.</p>';
    } catch (e) { box.innerHTML = plan(e); }
  }
  function feed(s) {
    var f = $('#aiFeed'); if (f.dataset.ready) return; f.dataset.ready = '1';
    f.innerHTML = s.insights.slice(0, 2).map(function (i) { return '<div class="bubble"><b>' + CP.esc(i.title) + '</b><small>' + CP.esc(i.body) + '</small></div>'; }).join('') || '<div class="bubble">Insights will appear here as your activity grows.</div>';
  }
  function ai() {
    var form = $('#aiForm'), input = $('#aiQ'), f = $('#aiFeed');
    if (!hasAI) { input.disabled = true; input.placeholder = 'Ask AI (Growth plan)'; form.querySelector('button').disabled = true; return; }
    var busy = false;
    form.addEventListener('submit', async function (e) {
      e.preventDefault(); var q = input.value.trim(); if (!q || busy) return; busy = true; input.value = '';
      f.insertAdjacentHTML('beforeend', '<div class="bubble me">' + CP.esc(q) + '</div><div class="bubble" id="aiWait"><span class="ai-dots"><i></i><i></i><i></i></span></div>'); f.scrollTop = f.scrollHeight;
      try { var r = await api.insights.ask(q); await CP.sleep(450); $('#aiWait').outerHTML = '<div class="bubble">' + CP.esc(r.answer) + '</div>'; api.insights.remember([{ role: 'me', text: q }, { role: 'ai', text: r.answer }]).catch(function () {}); }
      catch (err) { var w = $('#aiWait'); if (w) w.outerHTML = '<div class="bubble">' + CP.esc(err.code === 'validation' ? (err.fields.question || err.message) : err.message) + '</div>'; }
      busy = false; f.scrollTop = f.scrollHeight; input.focus();
    });
  }
  function quick() {
    CP.$$('.qt').forEach(function (b) {
      var k = b.getAttribute('data-qt'); if (!canWrite || (k !== 'transaction' && !hasSched)) { b.disabled = true; b.title = !canWrite ? 'Your role cannot make changes' : 'Part of the Growth plan'; }
      b.addEventListener('click', function () { if (k === 'transaction') CP.quick.transaction(null, refresh); else CP.quick[k](refresh); });
    });
  }
  async function refresh() { await Promise.all([top(), overviewChart(), projection(), scheduled()]); }

  /* ---------- controls ---------- */
  $('#period').addEventListener('change', function () { state.period = this.value; top(); });
  $('#revStatus').addEventListener('change', function () { state.status = this.value; top(); });
  $('#cfRange').addEventListener('change', function () { state.range = this.value; overviewChart(); });
  $('#exportBtn').addEventListener('click', async function () {
    var b = this; b.disabled = true;
    try { var rows = await api.reports.exportRows({}); CP.csv('cashpro-transactions-' + D.today() + '.csv', rows); CP.toast('Exported ' + (rows.length - 1) + ' transactions', { type: 'success' }); }
    catch (err) { if (err.code === 'plan') CP.toast('CSV export is part of the ' + CP.plans.get(err.requiredPlan).short + ' plan.', { type: 'error', ms: 5000 }); else ui.handle(err); }
    b.disabled = false;
  });
  ai(); quick(); await refresh();
})();

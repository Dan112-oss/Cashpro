/* Analytics > Reports  (js/pages/reports.js)  Growth and up. CSV export is Premium. */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, D = CP.date, M = CP.fmt.money, api = CP.api, F = CP.form, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  if (!CP.plans.has(me.plan, 'reports')) { $('#headActions').hidden = true; $('#rangeBar').hidden = true; $('#repBody').innerHTML = ui.upgrade({ requiredPlan: 'growth', message: 'Detailed reports: month by month, by category, top customers and largest expenses.' }); return; }
  var chart = null, cur = null, today = D.today();
  var table = function (head, rows, foot, cls) { return '<div class="table-wrap"><table class="table plain ' + (cls || '') + '"><thead><tr>' + head.map(function (h, i) { return '<th scope="col"' + (i ? ' class="r"' : '') + '>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody>' + (foot ? '<tfoot>' + foot + '</tfoot>' : '') + '</table></div>'; };
  var netCell = function (n) { return '<td class="r num ' + (n < 0 ? 'neg' : 'pos') + '">' + M(n, { signed: true }) + '</td>'; };
  function preset() {
    var p = $('#preset').value; $('#customRow').hidden = p !== 'custom';
    if (p === '3') return { from: D.startOfMonth(D.addMonths(today, -2)), to: today };
    if (p === '6') return { from: D.startOfMonth(D.addMonths(today, -5)), to: today };
    if (p === 'year') return { from: today.slice(0, 4) + '-01-01', to: today };
    return { from: $('#from').value, to: $('#to').value };
  }
  async function load() {
    var r = preset(); F.setError($('#from'), ''); F.setError($('#to'), '');
    if (!D.valid(r.from)) return F.setError($('#from'), 'Enter a valid start date'); if (!D.valid(r.to)) return F.setError($('#to'), 'Enter a valid end date');
    if (r.from > r.to) return F.setError($('#to'), 'The end date must be after the start date');
    var s; try { s = await api.reports.summary(r); } catch (e) { $('#repBody').innerHTML = ui.err(e); return ui.handle(e); }
    cur = s; var t = s.totals, margin = t.inflow ? t.net / t.inflow * 100 : null;
    $('#period').textContent = D.format(s.from, 'long') + ' to ' + D.format(s.to, 'long');
    $('#stats').innerHTML = ui.stat('up', 'Money in', M(t.inflow), s.count + ' transaction' + (s.count === 1 ? '' : 's') + ' in total') + ui.stat('down', 'Money out', M(t.outflow), 'Across all categories') +
      ui.stat('net', 'Net', M(t.net, { signed: true }), margin === null ? 'No income in this period' : 'Margin ' + CP.fmt.pct(margin), t.net < 0 ? 'neg' : 'pos') + ui.stat('wallet', 'Average month', M(s.byMonth.length ? t.net / s.byMonth.length : 0, { signed: true }), 'Net, across ' + s.byMonth.length + ' month' + (s.byMonth.length === 1 ? '' : 's'));
    var empty = !s.count; $('#repSections').hidden = empty; $('#repEmpty').hidden = !empty; if (empty) { $('#repEmpty').innerHTML = ui.empty('No transactions in this period', 'Try a longer date range.'); return; }
    if (chart) chart.destroy();
    chart = CP.charts.bars($('#repChart'), { title: 'Money in and money out by month', labels: s.byMonth.map(function (m) { return m.label; }), tipTitle: function (i) { return D.format(s.byMonth[i].key + '-01', 'month'); },
      series: [{ name: 'Money in', color: '#3DDC84', values: s.byMonth.map(function (m) { return m.inflow; }) }, { name: 'Money out', color: '#FE4A00', values: s.byMonth.map(function (m) { return m.outflow; }) }] });
    $('#monthTable').innerHTML = table(['Month', 'Money in', 'Money out', 'Net'], s.byMonth.map(function (m) { return '<tr><td>' + D.format(m.key + '-01', 'month') + '</td><td class="r num">' + M(m.inflow) + '</td><td class="r num">' + M(m.outflow) + '</td>' + netCell(m.net) + '</tr>'; }).join(''), '<tr><td>Total</td><td class="r num">' + M(t.inflow) + '</td><td class="r num">' + M(t.outflow) + '</td>' + netCell(t.net) + '</tr>');
    $('#catTable').innerHTML = table(['Category', 'Amount', 'Share'], s.byCategory.map(function (c) { return '<tr><td class="t-name"><i class="share" style="width:10px;height:10px;border-radius:3px;background:' + c.color + '"></i>' + CP.esc(c.category) + '</td><td class="r num">' + M(c.amount) + '</td><td class="r">' + Math.round(c.pct) + '%</td></tr>'; }).join(''));
    $('#custList').innerHTML = s.topCustomers.length ? s.topCustomers.map(function (c) { return '<li><div class="grow"><b>' + CP.esc(c.name) + '</b></div><span class="amt pos">' + M(c.amount) + '</span></li>'; }).join('') : '<li class="muted">No income in this period.</li>';
    $('#bigList').innerHTML = s.largestExpenses.length ? s.largestExpenses.map(function (x) { return '<li><div class="grow"><b>' + CP.esc(x.description) + '</b><span>' + D.format(x.date, 'short') + ' &middot; ' + CP.esc(x.category) + '</span></div><span class="amt neg">' + M(x.amount, { signed: true }) + '</span></li>'; }).join('') : '<li class="muted">No expenses in this period.</li>';
  }
  $('#preset').addEventListener('change', function () { if (this.value === 'custom' && !$('#from').value) { $('#from').value = D.startOfMonth(D.addMonths(today, -2)); $('#to').value = today; } load(); });
  ['from', 'to'].forEach(function (id) { $('#' + id).addEventListener('change', load); });
  $('#printBtn').addEventListener('click', function () { window.print(); });
  $('#csvBtn').addEventListener('click', function () {
    if (!CP.plans.has(me.plan, 'export')) return CP.toast('Exporting reports is part of the Premium plan.', { type: 'error', ms: 5000 });
    if (!cur) return; var s = cur, rows = [['Cashpro report'], ['Company', me.companyName], ['Period', s.from + ' to ' + s.to], [], ['Month', 'Money in', 'Money out', 'Net']];
    s.byMonth.forEach(function (m) { rows.push([m.key, m.inflow, m.outflow, m.net]); }); rows.push(['Total', s.totals.inflow, s.totals.outflow, s.totals.net], [], ['Category', 'Amount', 'Share %']);
    s.byCategory.forEach(function (c) { rows.push([c.category, c.amount, c.pct]); }); rows.push([], ['Top customers', 'Amount']); s.topCustomers.forEach(function (c) { rows.push([c.name, c.amount]); });
    CP.csv('cashpro-report-' + s.from + '-to-' + s.to + '.csv', rows); CP.toast('Report exported', { type: 'success' });
  });
  await load();
})();

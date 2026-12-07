/* Analytics > Expenses  (js/pages/expenses.js) */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, D = CP.date, M = CP.fmt.money, api = CP.api, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  var state = { period: 'month' }, trendChart = null;
  function range() {
    var t = D.today(), y = +t.slice(0, 4);
    if (state.period === 'month') return { from: D.startOfMonth(t), to: t, pf: D.startOfMonth(D.addMonths(t, -1)), pt: D.endOfMonth(D.addMonths(t, -1)), vs: 'last month' };
    if (state.period === 'last') { var f = D.startOfMonth(D.addMonths(t, -1)); return { from: f, to: D.endOfMonth(f), pf: D.startOfMonth(D.addMonths(f, -1)), pt: D.endOfMonth(D.addMonths(f, -1)), vs: 'the month before' }; }
    if (state.period === '3m') { var f3 = D.startOfMonth(D.addMonths(t, -2)); return { from: f3, to: t, pf: D.startOfMonth(D.addMonths(f3, -3)), pt: D.addDays(f3, -1), vs: 'the previous 3 months' }; }
    return { from: y + '-01-01', to: t, pf: (y - 1) + '-01-01', pt: D.addMonths(t, -12), vs: 'the same period last year' };
  }
  var pct = function (a, b) { return b ? (a - b) / Math.abs(b) * 100 : null; };
  var link = function (r, cat) { return ui.href('transactions') + '?type=out' + (cat ? '&category=' + encodeURIComponent(cat) : '') + '&from=' + r.from + '&to=' + r.to; };

  async function main() {
    var r = range(), res;
    try { res = await Promise.all([api.expenses.breakdown({ from: r.from, to: r.to }), api.expenses.breakdown({ from: r.pf, to: r.pt }), api.transactions.list({ type: 'out', from: r.from, to: r.to, sort: 'amount', dir: 'asc', pageSize: 5 })]); }
    catch (e) { $('#stats').innerHTML = ui.err(e); return ui.handle(e); }
    var cur = res[0], prev = res[1], big = res[2], pm = {}; prev.categories.forEach(function (c) { pm[c.category] = c.amount; });
    var top = cur.categories[0], days = Math.max(1, D.diffDays(r.from, r.to) + 1);
    $('#stats').innerHTML = ui.stat('expenses', 'Total spent', M(cur.total), D.format(r.from, 'short') + ' to ' + D.format(r.to, 'short')) +
      ui.stat('net', 'Compared with ' + r.vs, ui.delta(pct(cur.total, prev.total), false), prev.total ? 'Was ' + M(prev.total) : '') +
      ui.stat('alert', 'Biggest category', cur.total ? CP.esc(top.category) : '\u2013', cur.total ? M(top.amount) + ' (' + Math.round(top.pct) + '% of spending)' : 'No spending in this period') +
      ui.stat('scheduled', 'Daily average', M(cur.total / days), 'Over ' + days + ' day' + (days === 1 ? '' : 's'));
    var items = cur.categories.map(function (c) { return { label: c.category, value: c.amount, color: c.color }; });
    $('#catRows').innerHTML = cur.categories.map(function (c, i) {
      var ch = pct(c.amount, pm[c.category] || 0);
      return '<tr data-i="' + i + '"><td class="t-name"><i class="share" style="width:10px;height:10px;border-radius:3px;background:' + c.color + '"></i><a class="cat-link" href="' + link(r, c.category) + '">' + CP.esc(c.category) + '</a></td><td class="r num">' + M(c.amount) + '</td><td class="r hide-sm"><i class="share" style="width:' + Math.max(2, Math.round(c.pct * 0.9)) + 'px;background:' + c.color + '"></i>' + Math.round(c.pct) + '%</td><td class="r">' + (pm[c.category] ? ui.delta(ch, false) : '<span class="muted">New</span>') + '</td></tr>';
    }).join('');
    $('#catTotal').innerHTML = '<td>Total</td><td class="r num">' + M(cur.total) + '</td><td class="r hide-sm">100%</td><td class="r">' + (prev.total ? ui.delta(pct(cur.total, prev.total), false) : '') + '</td>';
    $('#donutBox').innerHTML = '<div id="donutX"></div>';
    CP.charts.donut($('#donutX'), items, { center: { value: M(cur.total, { compact: true }), label: 'spent' } });
    $('#allLink').href = link(r);
    $('#bigRows').innerHTML = big.items.length ? big.items.map(function (t) { return '<li><div class="grow"><b>' + CP.esc(t.description) + '</b><span>' + D.format(t.date, 'short') + ' &middot; ' + CP.esc(t.category) + '</span></div><span class="amt neg">' + M(t.amount, { signed: true }) + '</span></li>'; }).join('') : '<li class="muted">No spending in this period.</li>';
  }
  async function trend() {
    var n = +$('#trendRange').value, rows;
    try { rows = await api.expenses.trend(n); } catch (e) { $('#trendChart').innerHTML = ui.err(e); return; }
    if (trendChart) trendChart.destroy();
    var cats = CP.categories.filter(function (c) { return c.kind === 'out'; });
    trendChart = CP.charts.stacked($('#trendChart'), { title: 'Spending by category and month', labels: rows.map(function (r) { return r.label; }), tipTitle: function (i) { return rows[i].key.replace('-', ' / '); },
      series: cats.map(function (c) { return { name: c.id, color: c.color, values: rows.map(function (r) { return r.byCategory[c.id] || 0; }) }; }) });
    $('#trendLegend').innerHTML = cats.map(function (c) { return '<span><i style="background:' + c.color + '"></i>' + c.id + '</span>'; }).join('');
  }
  $('#period').addEventListener('change', function () { state.period = this.value; main(); });
  $('#trendRange').addEventListener('change', trend);
  await Promise.all([main(), trend()]);
})();

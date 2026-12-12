/* Analytics > Cash flow  (js/pages/cash-flow.js)
   History (all plans), forecast (Growth and up), daily balance projection (uses scheduled payments on Growth and up). */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, D = CP.date, M = CP.fmt.money, api = CP.api, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  var charts = { hist: null, fc: null, proj: null };
  var netCls = function (n) { return n < 0 ? 'neg' : 'pos'; };
  function drop(k) { if (charts[k] && charts[k].destroy) charts[k].destroy(); charts[k] = null; }
  function table(head, rows) {
    return '<div class="table-wrap"><table class="table plain"><thead><tr>' + head.map(function (h, i) { return '<th scope="col"' + (i ? ' class="r"' : '') + '>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  /* ---------- history ---------- */
  async function history() {
    var n = +$('#histRange').value || 6, rows;
    try { rows = await api.cashflow.monthly(n); } catch (e) { $('#stats').innerHTML = ''; $('#histChart').innerHTML = ui.err(e); return ui.handle(e); }
    var inflow = 0, outflow = 0; rows.forEach(function (r) { inflow += r.inflow; outflow += r.outflow; });
    var net = Math.round((inflow - outflow) * 100) / 100, avg = rows.length ? net / rows.length : 0;
    $('#stats').innerHTML = ui.stat('up', 'Money in', M(inflow), 'Last ' + rows.length + ' months') + ui.stat('down', 'Money out', M(outflow), 'Last ' + rows.length + ' months') +
      ui.stat('net', 'Net cash flow', M(net, { signed: true }), inflow ? 'Margin ' + CP.fmt.pct(net / inflow * 100) : 'No income in this period', netCls(net)) +
      ui.stat('wallet', 'Average month', M(avg, { signed: true }), 'Net, per month', netCls(avg));
    drop('hist');
    charts.hist = CP.charts.bars($('#histChart'), {
      title: 'Money in and money out by month', labels: rows.map(function (r) { return r.label; }),
      tipTitle: function (i) { return D.format(rows[i].key + '-01', 'month'); },
      series: [{ name: 'Money in', color: '#3DDC84', values: rows.map(function (r) { return r.inflow; }) }, { name: 'Money out', color: '#FE4A00', values: rows.map(function (r) { return r.outflow; }) }]
    });
    $('#histTable').innerHTML = table(['Month', 'Money in', 'Money out', 'Net'], rows.slice().reverse().map(function (r) {
      return '<tr><td>' + D.format(r.key + '-01', 'month') + (r.current ? ' <span class="muted">(so far)</span>' : '') + '</td><td class="r num">' + M(r.inflow) + '</td><td class="r num">' + M(r.outflow) +
        '</td><td class="r num ' + netCls(r.net) + '">' + M(r.net, { signed: true }) + '</td></tr>';
    }).join(''));
  }

  /* ---------- forecast ---------- */
  var fcReady = false;
  async function forecast() {
    var box = $('#fcBody');
    if (!CP.plans.has(me.plan, 'forecast')) {
      $('#fcRange').hidden = true; $('label[for="fcRange"]').hidden = true;
      box.innerHTML = ui.upgrade({ requiredPlan: 'growth', message: 'Cash flow forecasts for the months ahead.' }); return;
    }
    if (!fcReady) {
      var max = CP.plans.get(me.plan).forecastMonths, opts = [3]; if (max >= 6) opts.push(6); if (max > 6) opts.push(max);
      $('#fcRange').innerHTML = opts.map(function (v) { return '<option value="' + v + '">Next ' + v + ' months</option>'; }).join(''); fcReady = true;
    }
    var res; try { res = await api.cashflow.forecast(+$('#fcRange').value || 3); } catch (e) { box.innerHTML = ui.err(e); return; }
    var m = res.months, last = m[m.length - 1];
    box.innerHTML = '<div class="chart" id="fcChart"></div><div class="legend"><span><i style="background:#3DDC84"></i>Expected in</span><span><i style="background:#FE4A00"></i>Expected out</span></div>' +
      '<p class="dc-note mt">' + CP.esc(res.basis) + (last ? ' Expected balance at the end of ' + CP.esc(last.month) + ': <b>' + M(last.closingBalance) + '</b>.' : '') + '</p><div id="fcTable" class="mt"></div>';
    drop('fc');
    charts.fc = CP.charts.bars($('#fcChart'), {
      title: 'Forecast money in and money out', labels: m.map(function (r) { return r.label; }),
      tipTitle: function (i) { return D.format(m[i].key + '-01', 'month') + ' (forecast)'; },
      series: [{ name: 'Expected in', color: '#3DDC84', values: m.map(function (r) { return r.inflow; }) }, { name: 'Expected out', color: '#FE4A00', values: m.map(function (r) { return r.outflow; }) }]
    });
    $('#fcTable').innerHTML = table(['Month', 'Expected in', 'Expected out', 'Net', 'Closing balance'], m.map(function (r) {
      return '<tr><td>' + D.format(r.key + '-01', 'month') + '</td><td class="r num">' + M(r.inflow) + '</td><td class="r num">' + M(r.outflow) + '</td><td class="r num ' + netCls(r.net) + '">' + M(r.net, { signed: true }) +
        '</td><td class="r num">' + M(r.closingBalance) + '</td></tr>';
    }).join(''));
  }

  /* ---------- daily balance projection ---------- */
  async function projection() {
    var box = $('#projBody'), res; try { res = await api.cashflow.projection(+$('#projDays').value || 30); } catch (e) { box.innerHTML = ui.err(e); return; }
    var days = res.days, hasSched = CP.plans.has(me.plan, 'scheduled');
    box.innerHTML = '<div class="chart" id="projChart"></div><p class="dc-note mt">' +
      (hasSched ? 'Includes your scheduled payments and income. ' : 'Showing today\u2019s balance. Scheduled payments are part of the Growth plan. ') +
      'Lowest point: <b>' + M(res.min.balance) + '</b> on ' + D.format(res.min.date, 'long') + '. Balance at the end: <b>' + M(res.end) + '</b>.</p>';
    drop('proj');
    var minI = Math.max(0, days.map(function (x) { return x.date; }).indexOf(res.min.date));
    charts.proj = CP.charts.trend($('#projChart'), {
      title: 'Projected daily balance', labels: days.map(function (x) { return D.format(x.date, 'dayMonth'); }), selected: minI, fill: true, floor: 'min', height: 210,
      series: [{ name: 'Projected balance', color: '#FE4A00', values: days.map(function (x) { return x.balance; }) }],
      tip: function (i) { var prev = i ? days[i - 1].balance : days[i].balance, ch = days[i].balance - prev;
        return '<b>' + M(days[i].balance) + '</b><div><span>' + D.format(days[i].date, 'long') + '</span></div>' + (i ? '<div class="tip-net"><span>That day</span><span class="' + netCls(ch) + '">' + M(ch, { signed: true }) + '</span></div>' : ''); }
    });
  }

  $('#histRange').addEventListener('change', history);
  $('#fcRange').addEventListener('change', forecast);
  $('#projDays').addEventListener('change', projection);
  await Promise.all([history(), forecast(), projection()]);
})();

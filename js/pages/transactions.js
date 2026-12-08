/* Transactions page  (js/pages/transactions.js) */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, D = CP.date, M = CP.fmt.money, api = CP.api, F = CP.form, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  var canWrite = CP.perms(me.role, 'write') && me.status !== 'expired';
  if (!canWrite) $('#addBtn').hidden = true;

  var wantNew = CP.params().get('new') === '1';     /* read before load() rewrites the URL */
  var PAGE = 20, DEF = { q: '', type: '', category: '', status: '', account: '', from: '', to: '', sort: 'date', dir: 'desc', page: 1 };
  var KEYS = Object.keys(DEF), state = {}, byId = {}, last = null, token = 0;

  /* ----- state <-> URL ----- */
  (function read() {
    var p = CP.params(); KEYS.forEach(function (k) { state[k] = p.has(k) ? p.get(k) : DEF[k]; });
    state.page = Math.max(1, parseInt(state.page, 10) || 1);
    if (['date', 'amount', 'description', 'category'].indexOf(state.sort) < 0) state.sort = 'date';
    if (state.dir !== 'asc') state.dir = 'desc';
    if (state.from && !D.valid(state.from)) state.from = ''; if (state.to && !D.valid(state.to)) state.to = '';
  })();
  function write() {
    var p = new URLSearchParams(); KEYS.forEach(function (k) { if (String(state[k]) !== String(DEF[k])) p.set(k, state[k]); });
    history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : ''));
  }
  var filtersOn = function () { return !!(state.q || state.type || state.category || state.status || state.account || state.from || state.to); };

  /* ----- controls ----- */
  var catSel = $('#fCat');
  catSel.innerHTML = '<option value="">All categories</option>' + CP.categories.map(function (c) { return '<option>' + c.id + '</option>'; }).join('');
  var accSel = $('#fAcc');
  try { var accs = await api.transactions.accounts(); if (accs.length > 1) { accSel.innerHTML = '<option value="">All accounts</option>' + accs.map(function (a) { return '<option value="' + a.id + '">' + CP.esc(a.name) + '</option>'; }).join(''); if (state.account && !accs.some(function (a) { return a.id === state.account; })) state.account = ''; } else { $('#fAccWrap').hidden = true; state.account = ''; } } catch (e) { $('#fAccWrap').hidden = true; }
  function sync() { accSel.value = state.account; $('#q').value = state.q; $('#fType').value = state.type; catSel.value = state.category; $('#fStatus').value = state.status; $('#fFrom').value = state.from; $('#fTo').value = state.to; $('#fClear').hidden = !filtersOn(); }
  sync();
  var onChange = function () { state.q = $('#q').value.trim(); state.type = $('#fType').value; state.category = catSel.value; state.status = $('#fStatus').value; state.account = accSel.value; state.from = $('#fFrom').value; state.to = $('#fTo').value; state.page = 1; $('#fClear').hidden = !filtersOn(); load(); };
  var debounced = CP.debounce(onChange, 250);
  $('#q').addEventListener('input', debounced);
  ['fType', 'fCat', 'fStatus', 'fAcc', 'fFrom', 'fTo'].forEach(function (id) { $('#' + id).addEventListener('change', onChange); });
  $('#filters').addEventListener('submit', function (e) { e.preventDefault(); });
  $('#fClear').addEventListener('click', function () { KEYS.forEach(function (k) { if (['sort', 'dir'].indexOf(k) < 0) state[k] = DEF[k]; }); state.page = 1; sync(); load(); $('#q').focus(); });
  $('#fToggle').addEventListener('click', function () { var f = $('#filters'), on = !f.classList.contains('open'); f.classList.toggle('open', on); this.setAttribute('aria-expanded', String(on)); this.textContent = on ? 'Fewer filters' : 'More filters'; });
  if (state.category || state.status || state.account || state.from || state.to) { $('#filters').classList.add('open'); $('#fToggle').setAttribute('aria-expanded', 'true'); $('#fToggle').textContent = 'Fewer filters'; }

  /* ----- sorting + paging ----- */
  CP.on($('#tbl'), 'click', '[data-sort]', function (e, b) {
    var f = b.getAttribute('data-sort');
    if (state.sort === f) state.dir = state.dir === 'asc' ? 'desc' : 'asc'; else { state.sort = f; state.dir = (f === 'date' || f === 'amount') ? 'desc' : 'asc'; }
    state.page = 1; load();
  });
  $('#prev').addEventListener('click', function () { state.page--; load(true); });
  $('#next').addEventListener('click', function () { state.page++; load(true); });
  function marks() {
    CP.$$('#tbl th[data-col]').forEach(function (th) {
      var on = th.getAttribute('data-col') === state.sort;
      th.setAttribute('aria-sort', on ? (state.dir === 'asc' ? 'ascending' : 'descending') : 'none');
      th.querySelector('.arr').textContent = on ? (state.dir === 'asc' ? '\u25B2' : '\u25BC') : '\u25BC';
    });
  }

  /* ----- load + render ----- */
  function row(t) {
    var neg = t.amount < 0, acts = canWrite ? '<div class="row-actions"><button type="button" class="icon-btn" data-act="edit" data-id="' + t.id + '" aria-label="Edit ' + CP.esc(t.description) + '">' + ui.icon('edit', 18) + '</button><button type="button" class="icon-btn danger" data-act="del" data-id="' + t.id + '" aria-label="Delete ' + CP.esc(t.description) + '">' + ui.icon('trash', 18) + '</button></div>' : '';
    return '<tr><td class="t-date">' + D.format(t.date, 'short') + '</td><td class="t-desc" title="' + CP.esc(t.description) + '">' + CP.esc(t.description) + '</td><td class="t-cat">' + ui.chip(t.category) + '</td><td class="t-status">' + ui.status(t.status) + '</td><td class="t-amt r ' + (neg ? 'neg' : 'pos') + '">' + M(t.amount, { signed: true }) + '</td><td class="t-act">' + acts + '</td></tr>';
  }
  async function load(focusTop) {
    var my = ++token; marks(); write();
    var slow = setTimeout(function () { if (my === token && !last) $('#rows').innerHTML = '<tr><td colspan="6">' + ui.skeleton(5) + '</td></tr>'; }, 150);
    var res;
    try { res = await api.transactions.list({ q: state.q, type: state.type, category: state.category, status: state.status, account: state.account, from: state.from, to: state.to, sort: state.sort, dir: state.dir, page: state.page, pageSize: PAGE }); }
    catch (e) { clearTimeout(slow); return ui.handle(e); }
    clearTimeout(slow); if (my !== token) return;
    last = res; state.page = res.page; byId = {}; res.items.forEach(function (t) { byId[t.id] = t; });
    var any = res.total > 0;
    $('#tblWrap').hidden = !any; $('#pager').hidden = !any;
    $('#empty').hidden = any;
    if (!any) $('#empty').innerHTML = filtersOn() ? ui.empty('No matching transactions', 'Try a different search, or clear the filters.', '<button type="button" class="btn btn-sm btn-ghost" id="emptyClear">Clear filters</button>')
      : ui.empty('No transactions yet', canWrite ? 'Add your first transaction to start tracking your money.' : 'Nothing has been recorded yet.', canWrite ? '<button type="button" class="btn btn-sm" id="emptyAdd">Add transaction</button>' : '');
    $('#rows').innerHTML = res.items.map(row).join('');
    var from = (res.page - 1) * res.pageSize + 1, to = from + res.items.length - 1;
    $('#range').textContent = any ? 'Showing ' + from + '\u2013' + to + ' of ' + res.total : '';
    $('#pageOf').textContent = 'Page ' + res.page + ' of ' + res.pages;
    $('#prev').disabled = res.page <= 1; $('#next').disabled = res.page >= res.pages;
    $('#sCount').textContent = CP.fmt.num(res.total); $('#sIn').textContent = M(res.totals.inflow); $('#sOut').textContent = M(res.totals.outflow);
    var net = $('#sNet'); net.textContent = M(res.totals.net, { signed: true }); net.className = res.totals.net < 0 ? 'neg' : (res.totals.net > 0 ? 'pos' : '');
    $('#live').textContent = any ? res.total + ' transaction' + (res.total === 1 ? '' : 's') + ' shown, page ' + res.page + ' of ' + res.pages : 'No transactions match';
    if (focusTop) $('#tbl').scrollIntoView({ block: 'nearest' });
  }
  CP.on($('#empty'), 'click', '#emptyClear', function () { $('#fClear').click(); });
  CP.on($('#empty'), 'click', '#emptyAdd', function () { openForm(); });

  /* ----- add / edit (the form lives in js/quick.js) ----- */
  var openForm = function (t) { return CP.quick.transaction(t || null, load); };
  $('#addBtn').addEventListener('click', function () { openForm(); });
  CP.on($('#tbl'), 'click', '[data-act]', async function (e, b) {
    var t = byId[b.getAttribute('data-id')]; if (!t) return;
    if (b.getAttribute('data-act') === 'edit') return openForm(t);
    var ok = await CP.confirm({ title: 'Delete transaction?', message: t.description + ' (' + M(t.amount, { signed: true }) + ') will be removed. This cannot be undone.', confirmText: 'Delete', danger: true });
    if (!ok) return;
    try { await api.transactions.remove(t.id); CP.toast('Transaction deleted', { type: 'success' }); if (last && last.items.length === 1 && state.page > 1) state.page--; load(); } catch (err) { ui.handle(err); }
  });

  /* ----- export ----- */
  $('#exportBtn').addEventListener('click', async function () {
    var b = this; F.busy(b, true, 'Preparing\u2026');
    try { var rows = await api.reports.exportRows({ from: state.from, to: state.to }); CP.csv('cashpro-transactions-' + D.today() + '.csv', rows); CP.toast('Exported ' + (rows.length - 1) + ' transactions', { type: 'success' }); }
    catch (err) { if (err.code === 'plan') CP.toast('CSV export is part of the ' + CP.plans.get(err.requiredPlan).short + ' plan.', { type: 'error', ms: 5000 }); else ui.handle(err); }
    F.busy(b, false); b.innerHTML = ui.icon('download', 16) + ' Export CSV';
  });
  $('#exportBtn').innerHTML = ui.icon('download', 16) + ' Export CSV';

  await load();
  if (wantNew && canWrite) openForm();
})();

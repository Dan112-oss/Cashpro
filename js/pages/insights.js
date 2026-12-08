/* AI Insights page  (js/pages/insights.js)  The insight list is for every plan; the chat needs Growth. */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, M = CP.fmt.money, api = CP.api, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  var hasAI = CP.plans.has(me.plan, 'ask-ai'), list = [], filter = 'all', busy = false;
  var ICON = { warning: ['alert', 'ins-warning'], success: ['check', 'ins-success'], info: ['info', 'ins-info'] };
  var LABEL = { 'app/scheduled.html': 'Review scheduled payments', 'app/expenses.html': 'See expenses', 'app/cash-flow.html': 'Open cash flow', 'app/reports.html': 'View reports', 'app/transactions.html': 'View transactions' };
  var time = function (iso) { var d = iso ? new Date(iso) : new Date(); return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };

  /* ---------- insight cards ---------- */
  function question(i) {
    var m = /shows (\w+) expenses/.exec(i.title);
    return { shortfall: 'Will I run out of cash soon?', healthy: 'Will I run out of cash soon?', 'spend-up': 'Where can I save money?', 'spend-down': 'Where can I save money?', 'net-neg': 'What is my profit?', 'rev-up': 'How is revenue doing?', 'rev-down': 'How is revenue doing?', 'big-bill': 'What payments are coming up?', 'cat-up': m ? 'Why is ' + m[1] + ' spend rising?' : 'Where can I save money?' }[i.id] || null;
  }
  function render() {
    var f = { all: function () { return true; }, warning: function (i) { return i.severity === 'warning'; }, success: function (i) { return i.severity === 'success'; }, info: function (i) { return i.severity === 'info'; } }[filter];
    var rows = list.filter(f); $('#iCount').textContent = list.length + ' insight' + (list.length === 1 ? '' : 's');
    $('#insList').innerHTML = rows.length ? rows.map(function (i, k) {
      var c = ICON[i.severity] || ICON.info, q = hasAI ? question(i) : null, link = i.href && ui.isReady(i.href);
      return '<li class="ins-card"><span class="ins-icon ' + c[1] + '">' + ui.icon(c[0], 18) + '</span><div class="grow"><b>' + CP.esc(i.title) + '</b><p>' + CP.esc(i.body) + '</p><div class="ins-actions">' +
        (link ? '<a class="btn btn-sm btn-ghost" href="' + CP.url(i.href) + '">' + (LABEL[i.href] || 'Open') + '</a>' : '') + (q ? '<button type="button" class="btn btn-sm btn-ghost" data-ask="' + CP.esc(q) + '">Ask AI about this</button>' : '') + '</div></div></li>';
    }).join('') : '<li class="muted" style="padding:12px 0">' + (list.length ? 'Nothing in this view.' : 'No insights yet.') + '</li>';
    $('#live').textContent = rows.length + ' insights shown';
  }
  CP.$$('#insFilters button').forEach(function (b) { b.addEventListener('click', function () { filter = b.getAttribute('data-f'); CP.$$('#insFilters button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); render(); }); });
  try { list = await api.insights.list(); render(); } catch (e) { $('#insList').innerHTML = '<li>' + ui.err(e) + '</li>'; }

  /* ---------- chat ---------- */
  if (!hasAI) { $('#chatPanel').innerHTML = '<div class="panel-head"><h2>Ask AI</h2></div>' + ui.upgrade({ requiredPlan: 'growth', message: 'Ask questions about your cash flow, spending and payments in plain English.' }); $('#clearChat').hidden = true; return; }
  var feed = $('#chatFeed'), input = $('#chatQ');
  var bubble = function (role, text, at) { return '<div class="msg ' + role + '"><div class="bubble' + (role === 'me' ? ' me' : '') + '">' + CP.esc(text) + '</div><span class="msg-time">' + time(at) + '</span></div>'; };
  var scroll = function () { feed.scrollTop = feed.scrollHeight; };
  var hello = function () { feed.innerHTML = bubble('ai', 'Hi ' + me.name.split(' ')[0] + ', ask me about your cash position, spending, revenue or upcoming payments. I answer from your own numbers.'); };
  try { var h = await api.insights.history(); if (h.length) { feed.innerHTML = h.map(function (m) { return bubble(m.role, m.text, m.at); }).join(''); scroll(); } else hello(); } catch (e) { hello(); }
  try { var s = await api.insights.suggestions(); $('#sugg').innerHTML = s.map(function (q) { return '<button type="button" data-ask="' + CP.esc(q) + '">' + CP.esc(q) + '</button>'; }).join(''); } catch (e) {}

  async function ask(q) {
    q = String(q || '').trim(); if (!q || busy) return; busy = true; input.value = ''; input.disabled = true;
    feed.insertAdjacentHTML('beforeend', bubble('me', q)); feed.insertAdjacentHTML('beforeend', '<div class="msg ai" id="wait"><div class="bubble"><span class="ai-dots"><i></i><i></i><i></i></span></div></div>'); scroll();
    var text;
    try { var r = await api.insights.ask(q); await CP.sleep(450); text = r.answer; }
    catch (err) { if (err.code === 'unauthorized') return ui.handle(err); text = err.code === 'validation' ? (err.fields.question || err.message) : err.message; }
    var w = $('#wait'); if (w) w.outerHTML = bubble('ai', text);
    api.insights.remember([{ role: 'me', text: q }, { role: 'ai', text: text }]).catch(function () {});
    busy = false; input.disabled = false; scroll(); input.focus();
  }
  $('#chatForm').addEventListener('submit', function (e) { e.preventDefault(); ask(input.value); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-ask]'); if (!b) return;
    ask(b.getAttribute('data-ask')); if (window.innerWidth <= 960) $('#chatPanel').scrollIntoView({ block: 'start' });
  });
  $('#clearChat').addEventListener('click', async function () {
    var ok = await CP.confirm({ title: 'Clear the conversation?', message: 'This removes your saved questions and answers.', confirmText: 'Clear', danger: true }); if (!ok) return;
    try { await api.insights.clearHistory(); hello(); CP.toast('Conversation cleared', { type: 'success' }); } catch (err) { ui.handle(err); }
  });
})();

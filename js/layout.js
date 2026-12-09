/* CashPro app shell  (js/layout.js)
   Builds the sidebar and top bar on every page in app/ and exposes shared UI helpers (CashPro.ui).
   A page needs:  <body data-page="dashboard">  <div class="app"> <aside class="sidebar" id="sidebar"></aside>
                  <div class="app-main"> <header class="topbar" id="topbar"></header> <div class="scrim" id="scrim"></div>
                  <main id="main" class="content"> <div id="app-banner"></div> ... </main> </div> </div>
   Page scripts wait for the shell:  var me = await CashPro.layout.ready;
   Pages that are not built yet show as "Soon". Add a page's id to READY when it ships. */
(function (w, d) {
  'use strict';
  var CP = w.CashPro; if (!CP) return;
  var READY = ['dashboard', 'transactions', 'scheduled', 'cash-flow', 'expenses', 'reports', 'insights', 'accounts', 'settings', 'team', 'billing'];

  var P = {
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    transactions: '<path d="M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4"/>',
    scheduled: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    cashflow: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    expenses: '<path d="M21 12A9 9 0 1 1 12 3v9z"/>',
    insights: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    reports: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2.2.6 3.5 2.6 3.5 6"/>',
    billing: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',
    settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h0"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h0"/>', check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', logout: '<path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9"/>', wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9H5a2 2 0 0 1-2-2z"/><circle cx="16" cy="14.5" r="1"/>',
    bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>', bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21h4"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>', caret: '<path d="M7 10l5 5 5-5"/>', send: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>', cloud: '<path d="M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1-.5 8.5H7zM12 12v6M9.5 14.5L12 12l2.5 2.5"/>',
    undo: '<path d="M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12h-2"/>', up: '<path d="M7 17L17 7M9 7h8v8"/>', down: '<path d="M7 7l10 10M17 9v8H9"/>', net: '<path d="M4 12h16M12 4v16"/>'
  };
  var ui = CP.ui = {
    icon: function (n, size) { return '<svg class="ic" viewBox="0 0 24 24" width="' + (size || 20) + '" height="' + (size || 20) + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[n] || '') + '</svg>'; },
    chip: function (cat) { var c = CP.category(cat); return '<span class="chip"><i style="background:' + (c ? c.color : '#888') + '"></i>' + CP.esc(cat) + '</span>'; },
    status: function (s) { return s === 'pending' ? '<span class="badge badge-amber">Pending</span>' : '<span class="badge badge-green">Cleared</span>'; },
    skeleton: function (n, cls) { var o = ''; for (var i = 0; i < n; i++) o += '<div class="skeleton skel-row ' + (cls || '') + '" style="width:' + (60 + (i * 13) % 40) + '%"></div>'; return o; },
    empty: function (title, text, action) { return '<div class="empty"><h3>' + CP.esc(title) + '</h3><p>' + CP.esc(text || '') + '</p>' + (action ? '<p style="margin-top:16px">' + action + '</p>' : '') + '</div>'; },
    isReady: function (path) { var m = /(?:app\/)?([a-z-]+)\.html/.exec(path || ''); return !!m && READY.indexOf(m[1].replace('cash-flow', 'cash-flow')) >= 0; },
    href: function (page) { return CP.url('app/' + page + '.html'); },
    /* Where "upgrade" or "choose a plan" should go: the billing page once it exists, otherwise the pricing section */
    upgradeUrl: function () { return READY.indexOf('billing') >= 0 ? ui.href('billing') : CP.url('index.html#pricing'); },
    upgrade: function (err) {
      var plan = err && err.requiredPlan ? CP.plans.get(err.requiredPlan).short : 'a higher';
      var who = CP.auth.current(), can = !who || CP.perms(who.role, 'billing');
      return '<div class="upgrade">' + ui.icon('lock', 22) + '<p><strong>Part of the ' + CP.esc(plan) + ' plan</strong>' + CP.esc((err && err.message) || 'Upgrade to unlock this.') + (can ? '' : ' Ask a workspace owner or admin to upgrade.') + '</p>' + (can ? '<a class="btn btn-sm" href="' + ui.upgradeUrl() + '">See plans</a>' : '') + '</div>';
    },
    /* One place to turn an API error into something the person sees */
    handle: function (err) {
      if (err && err.code === 'unauthorized') { CP.auth.logout('pages/login.html?out=1'); return; }
      CP.toast((err && err.message) || 'Something went wrong. Please try again.', { type: 'error', ms: 5000 });
    },
    /* Tab strip under a page title. group: 'transactions' | 'analytics'; the active tab comes from <body data-page> */
    tabs: function (group, active, me) {
      var T = { transactions: [['transactions', 'All transactions'], ['scheduled', 'Scheduled', 'scheduled']], analytics: [['cash-flow', 'Cash flow'], ['expenses', 'Expenses'], ['reports', 'Reports', 'reports']], settings: [['settings', 'Profile & company'], ['team', 'Team', 'team'], ['billing', 'Billing', null, 'billing']] }[group] || [];
      T = T.filter(function (t) { return !t[3] || (me && CP.perms(me.role, t[3])); });
      return '<nav class="tabs" aria-label="' + ({ analytics: 'Analytics', settings: 'Settings' }[group] || 'Transactions') + ' sections">' + T.map(function (t) {
        var lock = t[2] && me && !CP.plans.has(me.plan, t[2]);
        return '<a href="' + ui.href(t[0]) + '"' + (t[0] === active ? ' aria-current="page"' : '') + '>' + t[1] + (lock ? ' <span class="tab-lock" title="Part of the ' + CP.plans.get(CP.plans.minFor(t[2])).short + ' plan">' + ui.icon('lock', 13) + '</span>' : '') + '</a>';
      }).join('') + '</nav>';
    },
    stat: function (icon, label, value, sub, cls) { return '<div class="stat"><div class="label">' + ui.icon(icon, 18) + CP.esc(label) + '</div><div class="value ' + (cls || '') + '">' + value + '</div><div class="sub">' + (sub || '') + '</div></div>'; },
    err: function (err) { return err && err.code === 'plan' ? ui.upgrade(err) : '<p class="dc-note">' + CP.esc((err && err.message) || 'Could not load this.') + '</p>'; },
    delta: function (pct, goodUp) {
      if (pct === null || pct === undefined) return '<span class="muted">No data for the previous period</span>';
      var up = pct >= 0, good = goodUp ? up : !up;
      return '<span class="delta ' + (good ? 'up' : 'down') + '">' + ui.icon(up ? 'up' : 'down', 14) + CP.fmt.pct(Math.abs(pct)).replace('\u2212', '') + '</span>';
    },
    greeting: function () { var h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
  };

  /* ---------- sidebar (matches the dashboard design) ---------- */
  /* [id, label, icon, page file, other pages that highlight it, permission] */
  var MAIN = [['dashboard', 'Overview', 'dashboard', 'dashboard', []], ['accounts', 'Accounts', 'wallet', 'accounts', []], ['transactions', 'Transactions', 'transactions', 'transactions', ['scheduled']],
    ['analytics', 'Analytics', 'cashflow', 'cash-flow', ['cash-flow', 'expenses', 'reports']], ['insights', 'AI Insights', 'insights', 'insights', []]];
  var FOOT = [['settings', 'Settings', 'settings', 'settings', ['team', 'billing']]];
  function sideItem(it, me, active) {
    if (it[5] && !CP.perms(me.role, it[5])) return '';
    var icon = ui.icon(it[2]), on = it[0] === active || it[4].indexOf(active) >= 0;
    if (READY.indexOf(it[3]) < 0) return '<span class="side-item is-soon" aria-disabled="true">' + icon + it[1] + '<span class="side-tag">Soon</span></span>';
    return '<a class="side-item" href="' + ui.href(it[3]) + '"' + (on ? ' aria-current="page"' : '') + '>' + icon + it[1] + '</a>';
  }
  function upgradeCard(me, bill) {
    var title = 'Upgrade To Pro', sub = 'Unlock all Features on Cashpro', btn = '<a class="btn btn-sm" href="' + ui.upgradeUrl() + '">Upgrade to Pro</a>', note = '', canBill = CP.perms(me.role, 'billing');
    if (me.isDemo) { sub = 'This is a demo workspace with sample data'; btn = '<a class="btn btn-sm" href="' + CP.url('pages/signup.html') + '">Create your account</a>'; }
    else if (me.status === 'expired') { title = 'Plan ended'; sub = 'Your data is read-only until you choose a plan'; btn = '<a class="btn btn-sm" href="' + ui.upgradeUrl() + '">Choose a plan</a>'; }
    else if (me.status === 'canceled') { title = 'Plan cancelled'; sub = 'Active until ' + (bill && bill.endsOn ? CP.date.format(bill.endsOn, 'short') : 'the end of the period'); btn = ''; }
    else if (me.plan === 'premium' && me.status === 'active') { title = CP.plans.get('premium').name; sub = 'You have every feature. Thank you!'; btn = ''; }
    else if (me.status === 'trial' && bill) note = '<small>' + bill.daysLeft + ' day' + (bill.daysLeft === 1 ? '' : 's') + ' left in your free trial</small>';
    if (!canBill && !me.isDemo) { btn = ''; if (title === 'Upgrade To Pro') sub = 'Ask a workspace owner or admin to upgrade.'; }
    return '<div class="upgrade-card"><span class="bolt" aria-hidden="true">' + ui.icon('bolt', 18) + '</span><strong>' + CP.esc(title) + '</strong><p>' + CP.esc(sub) + '</p>' + note + btn + '</div>';
  }
  function sidebar(me, active, bill) {
    return '<a class="logo" href="' + CP.url('index.html') + '" aria-label="Cashpro home"><img src="' + CP.url('assets/logo-icon.png') + '" alt="" width="28" height="28"><span class="logo-text">Cash<span>pro</span></span></a>' +
      '<form class="side-search" id="sideSearch" role="search"><label class="sr-only" for="sideQ">Search transactions</label>' + ui.icon('search', 16) + '<input id="sideQ" type="search" placeholder="Search" autocomplete="off"></form>' +
      '<nav aria-label="Main"><div class="side-group">' + MAIN.map(function (it) { return sideItem(it, me, active); }).join('') + '</div></nav>' +
      '<div class="side-foot"><div class="side-group">' + FOOT.map(function (it) { return sideItem(it, me, active); }).join('') +
      '<a class="side-item" href="' + CP.url('index.html#resource') + '">' + ui.icon('info') + 'Help &amp; Docs</a></div>' + upgradeCard(me, bill) + '</div>';
  }

  /* ---------- top bar: notifications + user ---------- */
  function topbar(me) {
    var settings = READY.indexOf('settings') >= 0 ? '<a href="' + ui.href('settings') + '" role="menuitem">' + ui.icon('settings', 18) + 'Settings</a>' : '';
    return '<button type="button" class="side-toggle" id="sideToggle" aria-label="Open menu" aria-expanded="false" aria-controls="sidebar">' + ui.icon('menu', 24) + '</button>' +
      '<div class="top-right"><div class="user-wrap"><button type="button" class="bell" id="bellBtn" aria-label="Notifications" aria-haspopup="true" aria-expanded="false" aria-controls="bellMenu">' + ui.icon('bell', 20) + '<span class="bell-dot" id="bellDot" hidden></span></button>' +
      '<div class="menu" id="bellMenu" hidden><div class="menu-head"><strong>Notifications</strong></div><ul class="notifs" id="notifs"><li class="muted" style="padding:8px 12px">Checking\u2026</li></ul></div></div>' +
      '<div class="user-wrap"><button type="button" class="user-btn" id="userBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="userMenu"><span class="avatar" aria-hidden="true">' + CP.esc(me.initials) + '</span><span class="user-id"><span class="user-name">' + CP.esc(me.name) + '</span><span class="user-mail">' + CP.esc(me.email) + '</span></span>' + ui.icon('caret', 16) + '</button>' +
      '<div class="menu" id="userMenu" role="menu" hidden><div class="menu-head"><strong>' + CP.esc(me.name) + '</strong><span>' + CP.esc(me.email) + '</span><br><span style="font-size:13px;color:var(--muted)">' + CP.esc(me.companyName) + '</span> <span class="badge badge-orange" style="margin-left:4px">' + CP.esc(me.role) + '</span></div>' + settings +
      '<button type="button" role="menuitem" data-logout>' + ui.icon('logout', 18) + 'Log out</button></div></div></div>';
  }
  function notifications(me) {
    var can = CP.perms(me.role, 'approve') && CP.plans.has(me.plan, 'team');
    Promise.all([CP.api.insights.list().catch(function () { return []; }), can ? CP.api.approvals.list({ status: 'pending' }).catch(function () { return []; }) : []]).then(function (r) {
      var warn = r[0].filter(function (i) { return i.severity === 'warning'; }), appr = r[1], items = [];
      warn.forEach(function (i) { items.push('<li>' + ui.icon('alert', 18) + '<span>' + CP.esc(i.title) + '</span></li>'); });
      appr.forEach(function (a) { items.push('<li>' + ui.icon('info', 18) + '<span>' + CP.esc(a.requestedByName) + ' asked to approve ' + CP.esc(CP.fmt.money(a.amount)) + ' for ' + CP.esc(a.title) + '</span></li>'); });
      var n = warn.length + appr.length, dot = d.getElementById('bellDot'), list = d.getElementById('notifs'), btn = d.getElementById('bellBtn');
      if (dot) { dot.hidden = !n; dot.textContent = n > 9 ? '9+' : n; }
      if (btn) btn.setAttribute('aria-label', n ? 'Notifications, ' + n + ' new' : 'Notifications');
      if (list) list.innerHTML = items.length ? items.join('') : '<li class="muted" style="padding:8px 12px">You are all caught up.</li>';
    });
  }

  /* ---------- banner ---------- */
  function banner(me, bill) {
    var b = '', href = ui.upgradeUrl();
    if (me.isDemo) b = '<div class="banner" style="border-color:rgba(90,162,255,.4);background:rgba(90,162,255,.08);color:#b9d6ff"><span>You are exploring a demo workspace. The data is sample data and stays in this browser.</span><span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-sm btn-ghost" id="resetDemo">Reset demo</button><a class="btn btn-sm" href="' + CP.url('pages/signup.html') + '">Create your account</a></span></div>';
    else if (me.status === 'expired') b = '<div class="banner is-danger"><span>' + (bill && bill.endsOn && bill.status !== 'trial' ? 'Your plan has ended.' : 'Your free trial has ended.') + ' You can still view your data, but changes are paused.</span>' + (CP.perms(me.role, 'billing') ? '<a class="btn btn-sm" href="' + href + '">Choose a plan</a>' : '') + '</div>';
    else if (me.status === 'trial' && bill && bill.daysLeft <= 3) b = '<div class="banner"><span>Your free trial ends ' + (bill.daysLeft === 0 ? 'today' : 'in ' + bill.daysLeft + ' day' + (bill.daysLeft === 1 ? '' : 's')) + '.</span>' + (CP.perms(me.role, 'billing') ? '<a class="btn btn-sm" href="' + href + '">Choose a plan</a>' : '') + '</div>';
    else if (me.status === 'canceled' && bill && bill.endsOn) b = '<div class="banner"><span>Your plan is cancelled and stays active until ' + CP.date.format(bill.endsOn, 'long') + '.</span></div>';
    var el = d.getElementById('app-banner'); if (el) el.innerHTML = b;
    var rd = d.getElementById('resetDemo');
    if (rd) rd.addEventListener('click', function () { CP.confirm({ title: 'Reset the demo?', message: 'This restores the original sample data.', confirmText: 'Reset' }).then(function (ok) { if (ok) { CP.auth.resetDemo(); w.location.reload(); } }); });
  }

  /* ---------- behaviour ---------- */
  function wire() {
    var sb = d.getElementById('sidebar'), tg = d.getElementById('sideToggle'), sc = d.getElementById('scrim');
    function nav(open) { sb.classList.toggle('open', open); sc.classList.toggle('open', open); d.body.classList.toggle('nav-open', open); tg.setAttribute('aria-expanded', String(open)); tg.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); if (open) { var a = sb.querySelector('a.side-item'); if (a) a.focus(); } else tg.focus(); }
    tg.addEventListener('click', function () { nav(!sb.classList.contains('open')); });
    sc.addEventListener('click', function () { nav(false); });
    sb.addEventListener('click', function (e) { if (e.target.closest('a') && sb.classList.contains('open')) nav(false); });
    var pops = [['userBtn', 'userMenu'], ['bellBtn', 'bellMenu']].map(function (p) { return { b: d.getElementById(p[0]), m: d.getElementById(p[1]) }; });
    function closeAll(except) { pops.forEach(function (p) { if (p !== except && !p.m.hidden) { p.m.hidden = true; p.b.setAttribute('aria-expanded', 'false'); } }); }
    pops.forEach(function (p) {
      p.b.addEventListener('click', function () { var open = p.m.hidden; closeAll(p); p.m.hidden = !open; p.b.setAttribute('aria-expanded', String(open)); if (open) { var f = p.m.querySelector('a,button'); if (f) f.focus(); } });
    });
    d.addEventListener('click', function (e) { if (!e.target.closest('.user-wrap')) closeAll(); });
    d.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var o = pops.filter(function (p) { return !p.m.hidden; })[0];
      if (o) { closeAll(); o.b.focus(); } else if (sb.classList.contains('open')) nav(false);
    });
    w.addEventListener('resize', function () { if (w.innerWidth > 960 && sb.classList.contains('open')) nav(false); });
    d.getElementById('sideSearch').addEventListener('submit', function (e) { e.preventDefault(); var q = d.getElementById('sideQ').value.trim(); w.location.href = ui.href('transactions') + (q ? '?q=' + encodeURIComponent(q) : ''); });
    d.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('[data-logout]')) { e.preventDefault(); CP.auth.logout('pages/login.html?out=1'); } });
  }

  var resolve, fail;
  var layout = CP.layout = { READY: READY, ready: new Promise(function (r, j) { resolve = r; fail = j; }) };
  function boot() {
    CP.auth.ready().then(function (me) {
      if (!me) return;                                  /* the page guard is already redirecting */
      return CP.api.billing.get().catch(function () { return null; }).then(function (bill) {
        var active = d.body.getAttribute('data-page') || '';
        d.getElementById('sidebar').innerHTML = sidebar(me, active, bill);
        d.getElementById('topbar').innerHTML = topbar(me);
        wire(); banner(me, bill); notifications(me);
        CP.$$('[data-tabs]').forEach(function (t) { t.innerHTML = ui.tabs(t.getAttribute('data-tabs'), active, me); });
        layout.billing = bill; resolve(me);
      });
    }).catch(fail);
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', boot); else boot();
})(window, document);

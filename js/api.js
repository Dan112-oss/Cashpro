/* CashPro data API  (js/api.js)
   The ONLY file pages use to read or change data. Every call returns a Promise and throws CP.ApiError
   (code: validation | unauthorized | forbidden | plan | not_found | conflict | trial_expired | approval_required).
   DEMO: it reads and writes the browser's storage. To go live, keep these function names and replace
   the bodies with fetch() calls to your server; no page has to change.
   Needs utils.js, data.js, auth.js loaded first. */
(function (w) {
  'use strict';
  var CP = w.CashPro, D = CP.date, db = CP.db, Err = CP.ApiError, auth = CP.auth, fmt = CP.fmt;
  var api = CP.api = { latency: 0 };      /* set CashPro.api.latency = 300 to test loading states */

  /* api._runner(fn, self, args) lets a backend (js/supabase.js) load data before, and save changes after, every call */
  function wrap(fn) {
    return function () {
      var a = arguments, self = this;
      if (api._runner) return api._runner(fn, self, a);
      return new Promise(function (res, rej) { setTimeout(function () { try { res(fn.apply(self, a)); } catch (e) { rej(e); } }, api.latency); });
    };
  }
  var fieldsErr = function (fields) { return Err('validation', 'Please fix the highlighted fields.', { fields: fields }); };

  /* ctx(permission, feature): who is asking, their company's data, and a save() */
  function ctx(perm, feature) {
    var c = (CP._backend && CP._backend.ctx()) || auth._context(); if (!c) throw Err('unauthorized', 'Please sign in.');
    if (perm && !CP.perms(c.me.role, perm)) throw Err('forbidden', 'Your role does not allow this.');
    if (perm && perm !== 'read' && perm !== 'billing' && c.me.status === 'expired')
      throw Err('trial_expired', 'Your trial or plan has ended. Subscribe to keep making changes.');
    if (feature && !CP.plans.has(c.me.plan, feature)) {
      var min = CP.plans.minFor(feature);
      throw Err('plan', 'This is part of the ' + CP.plans.get(min).short + ' plan.', { feature: feature, requiredPlan: min });
    }
    c.save = c.save || function () { db.set('company:' + c.me.companyId, c.data); };
    return c;
  }
  var can = function (c, f) { return CP.plans.has(c.me.plan, f); };
  var ACCOUNT_TYPES = ['checking', 'savings', 'credit', 'cash'];
  /* The account new transactions go to when none is chosen */
  function defaultAccount(c) { return c.data.accounts.some(function (x) { return x.id === 'acc_main'; }) ? 'acc_main' : (c.data.accounts[0] && c.data.accounts[0].id); }

  /* ---------- small calculations ---------- */
  var round2 = function (n) { return Math.round(n * 100) / 100; };
  function totals(list) {
    var i = 0, o = 0; list.forEach(function (t) { if (t.amount > 0) i += t.amount; else o -= t.amount; });
    return { inflow: round2(i), outflow: round2(o), net: round2(i - o) };
  }
  var inMonth = function (c, key) { return c.data.transactions.filter(function (t) { return t.date.slice(0, 7) === key; }); };
  function balances(c) {
    var by = {}; c.data.accounts.forEach(function (a) { by[a.id] = a.openingBalance; });
    c.data.transactions.forEach(function (t) { if (t.account in by) by[t.account] += t.amount; });
    return by;
  }
  function balanceOf(c) { var b = balances(c), s = 0; Object.keys(b).forEach(function (k) { s += b[k]; }); return round2(s); }
  var pctChange = function (now, before) { return before ? round2((now - before) / Math.abs(before) * 100) : null; };
  var byDateDesc = function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.id < b.id ? 1 : -1); };
  var outCats = function () { return CP.categories.filter(function (c) { return c.kind === 'out'; }); };
  function catTotals(list) {
    var m = {}; outCats().forEach(function (c) { m[c.id] = 0; });
    list.forEach(function (t) { if (t.amount < 0 && t.category in m) m[t.category] += -t.amount; });
    return m;
  }

  /* ---------- scheduled items: when do they fall due? ---------- */
  function nthDate(s, k) { return s.recurring === 'weekly' ? D.addDays(s.dueDate, 7 * k) : s.recurring === 'yearly' ? D.addMonths(s.dueDate, 12 * k) : D.addMonths(s.dueDate, k); }
  function occurrences(s, from, to) {
    var out = [];
    if (s.status === 'paid' && s.recurring === 'none') return out;
    if (s.recurring === 'none') { var dd = s.dueDate < from ? from : s.dueDate; if (dd <= to) out.push(dd); return out; }
    var late = false;
    for (var k = 0; k < 400; k++) {
      var d = nthDate(s, k); if (d > to) break;
      if (d >= from) out.push(d); else if (!late) { out.push(from); late = true; }     /* an overdue one is assumed to hit today */
    }
    return out;
  }
  function projection(c, days) {
    var today = D.today(), end = D.addDays(today, days), bal = balanceOf(c), ev = {};
    if (can(c, 'scheduled')) c.data.scheduled.forEach(function (s) { occurrences(s, today, end).forEach(function (d) { ev[d] = (ev[d] || 0) + s.amount; }); });
    var out = [], min = { date: today, balance: bal }, d = today;
    for (var i = 0; i <= days; i++) {
      d = D.addDays(today, i); bal = round2(bal + (ev[d] || 0)); out.push({ date: d, balance: bal });
      if (bal < min.balance) min = { date: d, balance: bal };
    }
    return { days: out, min: min, end: out[out.length - 1].balance };
  }

  /* ---------- monthly series ---------- */
  function monthly(c, n) {
    var key = D.monthKey(D.today()), out = [];
    for (var i = n - 1; i >= 0; i--) {
      var k = D.addMonthKey(key, -i), t = totals(inMonth(c, k)), p = k.split('-');
      out.push({ key: k, label: CP.MONTHS[+p[1] - 1].slice(0, 3), month: CP.MONTHS[+p[1] - 1], year: +p[0], inflow: t.inflow, outflow: t.outflow, net: t.net, current: i === 0 });
    }
    return out;
  }

  /* ---------- insights (computed from the data, nothing is hard-wired) ---------- */
  function lastFull(c) {
    var key = D.monthKey(D.today()), last = D.addMonthKey(key, -1);
    var prior = [2, 3, 4].map(function (i) { return D.addMonthKey(key, -i); });
    var lastL = inMonth(c, last), priorL = prior.map(function (k) { return inMonth(c, k); });
    return { key: last, label: CP.MONTHS[+last.slice(5) - 1], list: lastL, priorLists: priorL, hasPrior: priorL.some(function (l) { return l.length; }) };
  }
  function computeInsights(c) {
    var out = [], today = D.today(), th = c.data.settings.lowBalanceAlert, M = fmt.money;
    if (!c.data.transactions.length) {
      return [{ id: 'empty', severity: 'info', title: 'Add your first transactions', body: 'Insights appear once there is some activity to look at.', href: 'app/transactions.html' }];
    }
    if (can(c, 'scheduled')) {
      var p = projection(c, 60);
      if (p.min.balance < th) {
        var breach = p.days.filter(function (x) { return x.balance < th; })[0], dd = D.diffDays(today, breach.date);
        out.push({ id: 'shortfall', severity: 'warning', title: 'Cash shortfall expected ' + (dd <= 0 ? 'today' : 'in ' + dd + ' day' + (dd === 1 ? '' : 's')),
          body: 'Your balance is projected to fall below your ' + M(th) + ' alert level on ' + D.format(breach.date, 'long') + (p.min.date !== breach.date ? ' and reach ' + M(p.min.balance) + ' by ' + D.format(p.min.date, 'long') : '') + '. Review upcoming payments.', href: 'app/scheduled.html' });
      } else {
        out.push({ id: 'healthy', severity: 'success', title: 'Cash position looks healthy',
          body: 'Your balance stays above ' + M(th) + ' for the next 60 days. The lowest point is ' + M(p.min.balance) + ' on ' + D.format(p.min.date, 'long') + '.', href: 'app/cash-flow.html' });
      }
    }
    var lf = lastFull(c);
    if (lf.list.length && lf.hasPrior) {
      var lastOut = totals(lf.list).outflow, pr = lf.priorLists.map(function (l) { return totals(l).outflow; }).filter(function (x) { return x > 0; });
      var avgOut = pr.length ? pr.reduce(function (a, b) { return a + b; }, 0) / pr.length : 0, ch = pctChange(lastOut, avgOut);
      if (ch !== null && ch >= 10) out.push({ id: 'spend-up', severity: 'warning', title: 'Spending rose ' + fmt.pct(ch) + ' in ' + lf.label,
        body: 'You spent ' + M(lastOut) + ' in ' + lf.label + ', against an average of ' + M(avgOut) + ' over the three months before.', href: 'app/expenses.html' });
      else if (ch !== null && ch <= -10) out.push({ id: 'spend-down', severity: 'success', title: 'Spending fell ' + fmt.pct(Math.abs(ch)) + ' in ' + lf.label,
        body: 'You spent ' + M(lastOut) + ' in ' + lf.label + ', against an average of ' + M(avgOut) + ' over the three months before.', href: 'app/expenses.html' });
      var lc = catTotals(lf.list), pcs = lf.priorLists.map(catTotals), best = null;
      outCats().forEach(function (cat) {
        var vals = pcs.map(function (m) { return m[cat.id]; }).filter(function (x) { return x > 0; });
        if (!vals.length) return;
        var avg = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length, g = pctChange(lc[cat.id], avg);
        if (g !== null && g >= 10 && lc[cat.id] >= 500 && (!best || g > best.g)) best = { cat: cat.id, g: g, now: lc[cat.id], avg: avg };
      });
      if (best) out.push({ id: 'cat-up', severity: 'warning', title: 'Trend analysis shows ' + best.cat.toLowerCase() + ' expenses increasing ' + fmt.pct(best.g) + ' month over month',
        body: best.cat + ' was ' + M(best.now) + ' in ' + lf.label + ', against a ' + M(best.avg) + ' monthly average before that.', href: 'app/expenses.html' });
    }
    if (lf.list.length && totals(lf.list).net < 0) out.push({ id: 'net-neg', severity: 'warning', title: lf.label + ' closed with more money out than in',
      body: 'Net cash flow was ' + M(totals(lf.list).net) + ' for the month.', href: 'app/cash-flow.html' });
    var key = D.monthKey(today), th1 = totals(inMonth(c, key)), lm1 = totals(inMonth(c, D.addMonthKey(key, -1))), rc = pctChange(th1.inflow, lm1.inflow);
    if (rc !== null && rc >= 5) out.push({ id: 'rev-up', severity: 'success', title: 'Revenue is up ' + fmt.pct(rc) + ' on last month', body: M(th1.inflow) + ' so far this month, against ' + M(lm1.inflow) + ' last month.', href: 'app/reports.html' });
    else if (rc !== null && rc <= -5) out.push({ id: 'rev-down', severity: 'warning', title: 'Revenue is down ' + fmt.pct(Math.abs(rc)) + ' on last month', body: M(th1.inflow) + ' so far this month, against ' + M(lm1.inflow) + ' last month.', href: 'app/reports.html' });
    if (can(c, 'scheduled')) {
      var soon = c.data.scheduled.filter(function (s) { return s.amount < 0 && !(s.status === 'paid' && s.recurring === 'none') && D.diffDays(today, s.dueDate) <= 14; })
        .sort(function (a, b) { return a.amount - b.amount; })[0];
      if (soon && -soon.amount >= 3000) out.push({ id: 'big-bill', severity: 'info', title: 'Largest payment due soon: ' + soon.name,
        body: M(-soon.amount) + ' is due ' + D.relative(soon.dueDate < today ? today : soon.dueDate) + ' (' + D.format(soon.dueDate, 'long') + ').', href: 'app/scheduled.html' });
    }
    var pend = c.data.approvals.filter(function (a) { return a.status === 'pending'; }).length;
    if (pend && CP.perms(c.me.role, 'approve') && can(c, 'team')) out.push({ id: 'approvals', severity: 'info', title: pend + ' approval request' + (pend === 1 ? ' is' : 's are') + ' waiting', body: 'Spending above ' + M(c.data.settings.approvalThreshold) + ' needs a sign-off.', href: 'app/team.html' });
    var rank = { warning: 0, info: 1, success: 2 };
    return out.sort(function (a, b) { return rank[a.severity] - rank[b.severity]; });
  }

  /* ---------- "ask the AI": answers are worked out from the person's own numbers ---------- */
  var CAT_WORDS = {
    Marketing: /market|\bads?\b|advert|campaign/, Subscription: /subscri|software|saas|tools?\b/, Payroll: /payroll|salar|wage|staff/,
    Rent: /\brent\b|lease|office space/, Taxes: /\btax|\bvat\b/, Operational: /operation|shipping|supplies|insurance/
  };
  function customerOf(t) { var p = t.description.split('\u00b7'); return (p[p.length - 1] || t.description).trim(); }
  function answer(c, q) {
    q = String(q || '').toLowerCase(); var M = fmt.money, today = D.today(), key = D.monthKey(today);
    var lf = lastFull(c), th = totals(inMonth(c, key)), lm = totals(inMonth(c, D.addMonthKey(key, -1))), bal = balanceOf(c), cat = null;
    Object.keys(CAT_WORDS).forEach(function (k) { if (!cat && CAT_WORDS[k].test(q)) cat = k; });
    var res = function (intent, text) { return { intent: intent, answer: text }; };

    if (/run out|shortfall|runway|cash flow|enough cash|burn|lowest|will i be (ok|okay|fine)/.test(q)) {
      var p = projection(c, 60), t = c.data.settings.lowBalanceAlert;
      if (!can(c, 'scheduled')) return res('runway', 'You have ' + M(bal) + ' today. Upgrade to Growth to project your balance against upcoming payments.');
      var br = p.days.filter(function (x) { return x.balance < t; })[0];
      return res('runway', p.min.balance < t
        ? 'Heads up: your balance is projected to fall below your ' + M(t) + ' alert level on ' + D.format(br.date, 'long') + (p.min.date !== br.date ? ' and reach ' + M(p.min.balance) + ' by ' + D.format(p.min.date, 'long') : '') + '. Moving or splitting a large payment would help.'
        : 'You have ' + M(bal) + ' today and the balance stays above ' + M(t) + ' for the next 60 days, with a low of ' + M(p.min.balance) + ' on ' + D.format(p.min.date, 'long') + '. This month so far is ' + M(th.net, { signed: true }) + ' net.');
    }
    if (/biggest|largest|highest/.test(q)) {
      var big = inMonth(c, key).filter(function (t) { return t.amount < 0; }).sort(function (a, b) { return a.amount - b.amount; })[0];
      return res('biggest', big ? 'Your largest expense this month is ' + big.description + ' at ' + M(-big.amount) + ' (' + big.category + ', ' + D.format(big.date, 'long') + ').' : 'No expenses recorded yet this month.');
    }
    if (cat || /spend|spent|cost|expense|rising|increas|trend|how much/.test(q)) {
      if (!cat) {
        var tc = catTotals(inMonth(c, key)), top = Object.keys(tc).sort(function (a, b) { return tc[b] - tc[a]; })[0];
        return res('spend', 'You have spent ' + M(th.outflow) + ' so far this month. ' + (th.outflow ? top + ' is the biggest category at ' + M(tc[top]) + '.' : ''));
      }
      var now = catTotals(inMonth(c, key))[cat], lastV = catTotals(lf.list)[cat];
      var pv = lf.priorLists.map(function (l) { return catTotals(l)[cat]; }).filter(function (x) { return x > 0; });
      var avg = pv.length ? pv.reduce(function (a, b) { return a + b; }, 0) / pv.length : 0, g = pctChange(lastV, avg);
      var items = inMonth(c, key).filter(function (x) { return x.category === cat && x.amount < 0; }).sort(function (a, b) { return a.amount - b.amount; }).slice(0, 3);
      return res('category', cat + ' is ' + M(now) + ' this month and was ' + M(lastV) + ' in ' + lf.label + (g === null ? '.' : ', ' + (g >= 0 ? 'up ' : 'down ') + fmt.pct(Math.abs(g)) + ' on the previous three-month average (' + M(avg) + ').') +
        (items.length ? ' Biggest items this month: ' + items.map(function (x) { return x.description + ' ' + M(-x.amount); }).join(', ') + '.' : ''));
    }
    if (/revenue|income|sales|customer|earn|inflow|money in/.test(q)) {
      var cust = {}; c.data.transactions.filter(function (t) { return t.amount > 0 && t.date >= D.addDays(today, -90); }).forEach(function (t) { var n = customerOf(t); cust[n] = (cust[n] || 0) + t.amount; });
      var topC = Object.keys(cust).sort(function (a, b) { return cust[b] - cust[a]; })[0], ch = pctChange(th.inflow, lm.inflow);
      return res('revenue', 'Revenue is ' + M(th.inflow) + ' this month' + (ch === null ? '' : ', ' + (ch >= 0 ? 'up ' : 'down ') + fmt.pct(Math.abs(ch)) + ' on last month (' + M(lm.inflow) + ')') + '.' + (topC ? ' Your biggest customer over the last 90 days is ' + topC + ' at ' + M(cust[topC]) + '.' : ''));
    }
    if (/profit|net\b|margin|surplus|deficit/.test(q))
      return res('profit', 'Net cash flow is ' + M(th.net, { signed: true }) + ' this month (' + M(th.inflow) + ' in, ' + M(th.outflow) + ' out) and was ' + M(lm.net, { signed: true }) + ' last month.');
    if (/upcoming|due|schedul|payment|bill|owe|next/.test(q)) {
      if (!can(c, 'scheduled')) return res('upcoming', 'Tracking upcoming payments is part of the Growth plan.');
      var soon = c.data.scheduled.filter(function (s) { return s.amount < 0 && !(s.status === 'paid' && s.recurring === 'none'); })
        .map(function (s) { return { s: s, d: occurrences(s, today, D.addDays(today, 14))[0] }; }).filter(function (x) { return x.d; }).sort(function (a, b) { return a.d < b.d ? -1 : 1; });
      var sum = soon.reduce(function (a, x) { return a + -x.s.amount; }, 0);
      return res('upcoming', soon.length ? 'You have ' + soon.length + ' payment' + (soon.length === 1 ? '' : 's') + ' due in the next 14 days, totalling ' + M(sum) + '. First up: ' + soon[0].s.name + ' (' + M(-soon[0].s.amount) + ') ' + D.relative(soon[0].d) + '.' : 'Nothing is due in the next 14 days.');
    }
    if (/save|saving|cut|reduce|cheaper|trim/.test(q)) {
      var lc2 = catTotals(lf.list), grow = null;
      outCats().forEach(function (k) { var v = lf.priorLists.map(function (l) { return catTotals(l)[k.id]; }).filter(function (x) { return x > 0; }); if (!v.length) return; var a = v.reduce(function (x, y) { return x + y; }, 0) / v.length, g2 = pctChange(lc2[k.id], a); if (g2 !== null && g2 > 0 && (!grow || g2 > grow.g)) grow = { id: k.id, g: g2, extra: lc2[k.id] - a }; });
      return res('savings', grow ? 'The fastest-growing cost is ' + grow.id + ', up ' + fmt.pct(grow.g) + ' (about ' + M(grow.extra) + ' a month more than before). Start by reviewing those items.' : 'Nothing is growing unusually fast, so look at your biggest category for savings.');
    }
    if (/balance|how much (money|cash)/.test(q)) return res('balance', 'Your combined balance is ' + M(bal) + '.');
    return res('fallback', 'I can answer questions about your cash position, spending by category, revenue, profit, upcoming payments and savings. Try "Will I run out of cash soon?" or "Why is marketing spend rising?"');
  }

  /* ---------- validation for transactions and scheduled items ---------- */
  function cleanMoney(t, base, fields) {
    var dir = t.type || null, amt;
    if ('amount' in t) { var raw = Number(t.amount); if (!dir) dir = raw < 0 ? 'out' : (base ? (base.amount < 0 ? 'out' : 'in') : 'in'); amt = Math.abs(raw); }
    else if (base) { dir = dir || (base.amount < 0 ? 'out' : 'in'); amt = Math.abs(base.amount); }
    else amt = NaN;
    if (dir !== 'in' && dir !== 'out') { fields.type = 'Choose money in or money out'; return null; }
    if (!isFinite(amt) || amt <= 0) { fields.amount = 'Enter an amount above zero'; return null; }
    if (amt > 1e9) { fields.amount = 'That amount is too large'; return null; }
    amt = round2(amt); return dir === 'out' ? -amt : amt;
  }
  function cleanCommon(t, base, fields, dateKey) {
    var out = {}, name = 'description' in t ? t.description : (base ? base.description : '');
    if (dateKey === 'dueDate') name = 'name' in t ? t.name : (base ? base.name : '');
    name = String(name || '').trim();
    if (!name) fields[dateKey === 'dueDate' ? 'name' : 'description'] = 'Enter a ' + (dateKey === 'dueDate' ? 'name' : 'description');
    else if (name.length > 120) fields[dateKey === 'dueDate' ? 'name' : 'description'] = 'Keep it under 120 characters';
    out.name = name;
    var cat = CP.category('category' in t ? t.category : (base ? base.category : null));
    if (!cat) fields.category = 'Choose a category'; out.category = cat && cat.id;
    var date = dateKey in t ? t[dateKey] : (base ? base[dateKey] : null);
    if (!D.valid(date)) fields[dateKey] = 'Enter a valid date'; out.date = date;
    var amount = cleanMoney(t, base, fields); out.amount = amount;
    if (cat && amount != null && !fields.category) {
      if (cat.kind === 'in' && amount < 0) fields.category = 'Revenue is money in. Pick an expense category for money out.';
      if (cat.kind === 'out' && amount > 0) fields.category = 'Pick Revenue for money in.';
    }
    return out;
  }

  /* ================= PUBLIC API ================= */
  api.me = wrap(function () { var u = auth.current(); if (!u) throw Err('unauthorized', 'Please sign in.'); return u; });
  api.account = { updateProfile: auth.updateProfile, changePassword: auth.changePassword };

  /* ----- dashboard ----- */
  api.dashboard = {
    summary: wrap(function () {
      var c = ctx('read'), today = D.today(), key = D.monthKey(today), th = totals(inMonth(c, key)), lm = totals(inMonth(c, D.addMonthKey(key, -1))), bals = balances(c);
      var upcoming = [];
      if (can(c, 'scheduled')) upcoming = c.data.scheduled.filter(function (s) { return !(s.status === 'paid' && s.recurring === 'none'); }).sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; }).slice(0, 5);
      return {
        company: { name: c.data.company.name, plan: c.me.plan, status: c.me.status },
        balance: balanceOf(c),
        accounts: c.data.accounts.map(function (a) { return { id: a.id, name: a.name, type: a.type, balance: round2(bals[a.id]) }; }),
        thisMonth: Object.assign({ daysElapsed: +today.slice(8), daysInMonth: D.daysInMonth(key) }, th), lastMonth: lm,
        changes: { revenue: pctChange(th.inflow, lm.inflow), expenses: pctChange(th.outflow, lm.outflow), net: pctChange(th.net, lm.net) },
        recent: c.data.transactions.slice().sort(byDateDesc).slice(0, 6), upcoming: upcoming,
        runway: can(c, 'scheduled') ? projection(c, 30).min : null,
        pendingApprovals: c.data.approvals.filter(function (a) { return a.status === 'pending'; }).length,
        insights: computeInsights(c).slice(0, 3)
      };
    })
  };


  /* ----- accounts (manage: owner/admin; Starter 2, Growth 5, Premium unlimited) ----- */
  function cleanAccount(p, base, c, fields) {
    var name = 'name' in p ? String(p.name || '').trim() : base.name, type = 'type' in p ? p.type : base.type, ob = 'openingBalance' in p ? Number(String(p.openingBalance === '' ? 0 : p.openingBalance).replace(/,/g, '')) : base.openingBalance;
    if (name.length < 2 || name.length > 60) fields.name = 'Enter a name (2 to 60 characters)';
    else if (c.data.accounts.some(function (x) { return x.id !== (base && base.id) && x.name.toLowerCase() === name.toLowerCase(); })) fields.name = 'You already have an account with that name';
    if (ACCOUNT_TYPES.indexOf(type) < 0) fields.type = 'Choose an account type';
    if (!isFinite(ob) || Math.abs(ob) > 1e9) fields.openingBalance = 'Enter a valid amount';
    return { name: name, type: type, openingBalance: round2(ob) };
  }
  api.accounts = {
    types: ACCOUNT_TYPES,
    list: wrap(function () {
      var c = ctx('read'), bal = balances(c), cnt = {}, last = {}, total = 0, limit = CP.plans.get(c.me.plan).accounts;
      c.data.transactions.forEach(function (t) { cnt[t.account] = (cnt[t.account] || 0) + 1; if (!last[t.account] || t.date > last[t.account]) last[t.account] = t.date; });
      c.data.accounts.forEach(function (a) { total += bal[a.id]; });
      var pos = 0; c.data.accounts.forEach(function (a) { if (bal[a.id] > 0) pos += bal[a.id]; });
      return { total: round2(total), limit: limit || null, canAdd: !limit || c.data.accounts.length < limit,
        accounts: c.data.accounts.map(function (a) { return { id: a.id, name: a.name, type: a.type, openingBalance: a.openingBalance, balance: round2(bal[a.id]), txnCount: cnt[a.id] || 0, lastActivity: last[a.id] || null, share: pos && bal[a.id] > 0 ? round2(bal[a.id] / pos * 100) : 0 }; }) };
    }),
    create: wrap(function (p) {
      p = p || {}; var c = ctx('settings'), fields = {}, v = cleanAccount(Object.assign({ type: 'checking' }, p), { name: '', type: 'checking', openingBalance: 0 }, c, fields);
      if (Object.keys(fields).length) throw fieldsErr(fields);
      var limit = CP.plans.get(c.me.plan).accounts;
      if (limit && c.data.accounts.length >= limit) { var next = CP.plans.order[CP.plans.order.indexOf(c.me.plan) + 1] || 'premium'; throw Err('plan', 'Your ' + CP.plans.get(c.me.plan).short + ' plan includes up to ' + limit + ' accounts.', { feature: 'accounts', requiredPlan: next }); }
      var a = { id: CP.uid('acc'), name: v.name, type: v.type, openingBalance: v.openingBalance }; c.data.accounts.push(a); c.save(); return a;
    }),
    update: wrap(function (id, p) {
      p = p || {}; var c = ctx('settings'), a = c.data.accounts.filter(function (x) { return x.id === id; })[0]; if (!a) throw Err('not_found', 'Account not found.');
      var fields = {}, v = cleanAccount(p, a, c, fields); if (Object.keys(fields).length) throw fieldsErr(fields);
      a.name = v.name; a.type = v.type; a.openingBalance = v.openingBalance; c.save(); return a;
    }),
    remove: wrap(function (id) {
      var c = ctx('settings'), a = c.data.accounts.filter(function (x) { return x.id === id; })[0]; if (!a) throw Err('not_found', 'Account not found.');
      if (c.data.accounts.length === 1) throw Err('conflict', 'You need at least one account.');
      var n = c.data.transactions.filter(function (t) { return t.account === id; }).length;
      if (n) throw Err('conflict', a.name + ' has ' + n + ' transaction' + (n === 1 ? '' : 's') + '. Delete or edit them first.', { count: n });
      c.data.accounts = c.data.accounts.filter(function (x) { return x.id !== id; }); c.save(); return { ok: true };
    }),
    /* Month-end balances for one account, or all of them together with id 'all' */
    history: wrap(function (id, months) {
      var c = ctx('read'), n = Math.min(Math.max(parseInt(months, 10) || 12, 2), 36), today = D.today(), key = D.monthKey(today), out = [];
      var accs = id && id !== 'all' ? c.data.accounts.filter(function (x) { return x.id === id; }) : c.data.accounts; if (!accs.length) throw Err('not_found', 'Account not found.');
      var ids = accs.map(function (x) { return x.id; }), open = accs.reduce(function (s, x) { return s + x.openingBalance; }, 0);
      for (var i = n - 1; i >= 0; i--) {
        var k = D.addMonthKey(key, -i), end = i === 0 ? today : D.endOfMonth(k + '-01'), b = open;
        c.data.transactions.forEach(function (t) { if (ids.indexOf(t.account) >= 0 && t.date <= end) b += t.amount; });
        out.push({ key: k, label: CP.MONTHS[+k.slice(5) - 1].slice(0, 3), balance: round2(b) });
      }
      return out;
    })
  };

  /* ----- transactions ----- */
  api.transactions = {
    categories: wrap(function () { ctx('read'); return CP.categories.slice(); }),
    accounts: wrap(function () { var c = ctx('read'), b = balances(c); return c.data.accounts.map(function (a) { return { id: a.id, name: a.name, type: a.type, balance: round2(b[a.id]) }; }); }),
    /* list({ q, type:'in'|'out', category, status, from, to, min, max, sort:'date'|'amount'|'description'|'category', dir:'asc'|'desc', page, pageSize }) */
    list: wrap(function (o) {
      o = o || {}; var c = ctx('read'), q = String(o.q || '').toLowerCase().trim(), cats = o.category ? [].concat(o.category) : null;
      var rows = c.data.transactions.filter(function (t) {
        if (o.type === 'in' && t.amount <= 0) return false;
        if (o.type === 'out' && t.amount >= 0) return false;
        if (cats && cats.length && cats.indexOf(t.category) < 0) return false;
        if (o.status && t.status !== o.status) return false;
        if (o.account && t.account !== o.account) return false;
        if (o.from && t.date < o.from) return false;
        if (o.to && t.date > o.to) return false;
        if (o.min != null && o.min !== '' && Math.abs(t.amount) < Number(o.min)) return false;
        if (o.max != null && o.max !== '' && Math.abs(t.amount) > Number(o.max)) return false;
        if (q && (t.description + ' ' + t.category + ' ' + Math.abs(t.amount)).toLowerCase().indexOf(q) < 0) return false;
        return true;
      });
      var tot = totals(rows), sort = o.sort || 'date', dir = o.dir === 'asc' ? 1 : -1;
      rows.sort(function (a, b) {
        var x = a[sort], y = b[sort];
        if (typeof x === 'string') { x = x.toLowerCase(); y = String(y).toLowerCase(); }
        return x < y ? -dir : x > y ? dir : byDateDesc(a, b);
      });
      var size = Math.min(Math.max(parseInt(o.pageSize, 10) || 20, 1), 200), pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(Math.max(parseInt(o.page, 10) || 1, 1), pages);
      return { items: rows.slice((page - 1) * size, page * size), total: rows.length, page: page, pages: pages, pageSize: size, totals: tot };
    }),
    get: wrap(function (id) { var t = ctx('read').data.transactions.filter(function (x) { return x.id === id; })[0]; if (!t) throw Err('not_found', 'Transaction not found.'); return t; }),
    /* create({ description, category, date, amount, type:'in'|'out', status, account, approvalId }) */
    create: wrap(function (t) {
      t = t || {}; var c = ctx('write'), fields = {}, k = cleanCommon(t, null, fields, 'date');
      var acc = t.account || defaultAccount(c); if (!c.data.accounts.some(function (a) { return a.id === acc; })) fields.account = 'Choose an account';
      var status = t.status === 'pending' ? 'pending' : 'cleared';
      if (Object.keys(fields).length) throw fieldsErr(fields);
      var thr = c.data.settings.approvalThreshold, approval = c.data.approvals.filter(function (a) { return a.id === t.approvalId && a.status === 'approved' && !a.recorded && k.amount < 0 && a.amount >= -k.amount; })[0] || null;
      if (k.amount < 0 && -k.amount > thr && c.me.role !== 'owner' && c.me.role !== 'admin' && !approval) throw Err('approval_required', 'Payments above ' + fmt.money(thr) + ' need an approval first.', { threshold: thr });
      var row = { id: CP.uid('t'), date: k.date, description: k.name, category: k.category, amount: k.amount, account: acc, status: status }; if (approval) row.approvalId = approval.id;
      c.data.transactions.unshift(row); if (approval) approval.recorded = row.id; c.save(); return row;
    }),
    update: wrap(function (id, patch) {
      patch = patch || {}; var c = ctx('write'), t = c.data.transactions.filter(function (x) { return x.id === id; })[0];
      if (!t) throw Err('not_found', 'Transaction not found.');
      var fields = {}, k = cleanCommon(patch, t, fields, 'date');
      if ('status' in patch && patch.status !== 'pending' && patch.status !== 'cleared') fields.status = 'Choose cleared or pending';
      if (Object.keys(fields).length) throw fieldsErr(fields);
      var thr = c.data.settings.approvalThreshold;
      if (k.amount < 0 && -k.amount > thr && -k.amount > -t.amount && c.me.role !== 'owner' && c.me.role !== 'admin')
        throw Err('approval_required', 'Payments above ' + fmt.money(thr) + ' need an approval first.', { threshold: thr });
      t.date = k.date; t.description = k.name; t.category = k.category; t.amount = k.amount; if (patch.status) t.status = patch.status;
      c.save(); return t;
    }),
    remove: wrap(function (id) {
      var c = ctx('write'), i = c.data.transactions.map(function (x) { return x.id; }).indexOf(id);
      if (i < 0) throw Err('not_found', 'Transaction not found.');
      c.data.transactions.splice(i, 1);
      c.data.scheduled.forEach(function (s) { if (s.lastTxnId === id) { s.lastTxnId = null; } });
      c.save(); return { ok: true };
    })
  };

  /* ----- scheduled payments (Growth and up) ----- */
  api.scheduled = {
    list: wrap(function (o) {
      o = o || {}; var c = ctx('read', 'scheduled'), today = D.today();
      return c.data.scheduled.filter(function (s) { return !o.status || s.status === o.status; })
        .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; })
        .map(function (s) { return Object.assign({}, s, { daysUntil: D.diffDays(today, s.dueDate), overdue: s.status === 'upcoming' && s.dueDate < today, undoable: !!s.lastTxnId }); });
    }),
    create: wrap(function (t) {
      t = t || {}; var c = ctx('write', 'scheduled'), fields = {}, k = cleanCommon(t, null, fields, 'dueDate');
      var rec = ['none', 'weekly', 'monthly', 'yearly'].indexOf(t.recurring) >= 0 ? t.recurring : 'none';
      if (Object.keys(fields).length) throw fieldsErr(fields);
      var s = { id: CP.uid('s'), name: k.name, amount: k.amount, dueDate: k.date, category: k.category, recurring: rec, status: 'upcoming' };
      c.data.scheduled.push(s); c.save(); return s;
    }),
    update: wrap(function (id, patch) {
      patch = patch || {}; var c = ctx('write', 'scheduled'), s = c.data.scheduled.filter(function (x) { return x.id === id; })[0];
      if (!s) throw Err('not_found', 'Scheduled payment not found.');
      var fields = {}, k = cleanCommon(patch, s, fields, 'dueDate');
      if ('recurring' in patch && ['none', 'weekly', 'monthly', 'yearly'].indexOf(patch.recurring) < 0) fields.recurring = 'Choose how often it repeats';
      if (Object.keys(fields).length) throw fieldsErr(fields);
      s.name = k.name; s.amount = k.amount; s.dueDate = k.date; s.category = k.category; if (patch.recurring) s.recurring = patch.recurring;
      c.save(); return s;
    }),
    remove: wrap(function (id) {
      var c = ctx('write', 'scheduled'), i = c.data.scheduled.map(function (x) { return x.id; }).indexOf(id);
      if (i < 0) throw Err('not_found', 'Scheduled payment not found.');
      c.data.scheduled.splice(i, 1); c.save(); return { ok: true };
    }),
    reschedule: wrap(function (id, date) {
      var c = ctx('write', 'scheduled'), s = c.data.scheduled.filter(function (x) { return x.id === id; })[0];
      if (!s) throw Err('not_found', 'Scheduled payment not found.');
      if (!D.valid(date)) throw fieldsErr({ dueDate: 'Enter a valid date' });
      s.dueDate = date; c.save(); return s;
    }),
    /* Marking paid records a real transaction. A repeating payment rolls forward; a one-off is closed. */
    markPaid: wrap(function (id) {
      var c = ctx('write', 'scheduled'), s = c.data.scheduled.filter(function (x) { return x.id === id; })[0], today = D.today();
      if (!s) throw Err('not_found', 'Scheduled payment not found.');
      if (s.status === 'paid' && s.recurring === 'none') throw Err('conflict', 'This payment is already marked as paid.');
      var row = { id: CP.uid('t'), date: today, description: s.name, category: s.category, amount: s.amount, account: defaultAccount(c), status: 'cleared' };
      c.data.transactions.unshift(row); s.lastTxnId = row.id;
      if (s.recurring === 'none') { s.status = 'paid'; s.paidOn = today; s.prevDue = null; }
      else { s.prevDue = s.dueDate; s.dueDate = nthDate(s, 1); }
      c.save(); return s;
    }),
    undoPaid: wrap(function (id) {
      var c = ctx('write', 'scheduled'), s = c.data.scheduled.filter(function (x) { return x.id === id; })[0];
      if (!s) throw Err('not_found', 'Scheduled payment not found.');
      if (!s.lastTxnId) throw Err('conflict', 'Nothing to undo.');
      c.data.transactions = c.data.transactions.filter(function (t) { return t.id !== s.lastTxnId; });
      if (s.recurring !== 'none' && s.prevDue) s.dueDate = s.prevDue;
      s.status = 'upcoming'; s.paidOn = null; s.lastTxnId = null; s.prevDue = null;
      c.save(); return s;
    })
  };

  /* ----- cash flow ----- */
  api.cashflow = {
    monthly: wrap(function (n) { var c = ctx('read'); return monthly(c, Math.min(Math.max(parseInt(n, 10) || 7, 1), 24)); }),
    /* Estimate: average of the last three full months, with inflow growth capped at +/-5% a month */
    forecast: wrap(function (n) {
      var c = ctx('read', 'forecast'), max = CP.plans.get(c.me.plan).forecastMonths, count = Math.min(Math.max(parseInt(n, 10) || 6, 1), max);
      var hist = monthly(c, 4).slice(0, 3), avgIn = hist.reduce(function (a, m) { return a + m.inflow; }, 0) / 3, avgOut = hist.reduce(function (a, m) { return a + m.outflow; }, 0) / 3;
      var g = hist[0].inflow ? Math.max(-0.05, Math.min(0.05, Math.pow(hist[2].inflow / hist[0].inflow, 1 / 2) - 1)) : 0;
      var key = D.monthKey(D.today()), bal = balanceOf(c), out = [];
      for (var i = 1; i <= count; i++) {
        var k = D.addMonthKey(key, i), p = k.split('-'), inflow = round2(avgIn * Math.pow(1 + g, i)), outflow = round2(avgOut);
        bal = round2(bal + inflow - outflow);
        out.push({ key: k, label: CP.MONTHS[+p[1] - 1].slice(0, 3), month: CP.MONTHS[+p[1] - 1], year: +p[0], inflow: inflow, outflow: outflow, net: round2(inflow - outflow), closingBalance: bal, projected: true });
      }
      return { months: out, maxMonths: max, basis: 'Average of the last three full months, inflow trend capped at 5% a month.' };
    }),
    projection: wrap(function (days) { var c = ctx('read'); return projection(c, Math.min(Math.max(parseInt(days, 10) || 30, 7), 180)); })
  };

  /* ----- expenses ----- */
  api.expenses = {
    breakdown: wrap(function (o) {
      o = o || {}; var c = ctx('read', 'expenses'), today = D.today(), from = o.from || D.startOfMonth(today), to = o.to || today;
      var list = c.data.transactions.filter(function (t) { return t.date >= from && t.date <= to; }), m = catTotals(list), total = 0;
      Object.keys(m).forEach(function (k) { total += m[k]; });
      var rows = outCats().map(function (cat) { return { category: cat.id, color: cat.color, amount: round2(m[cat.id]), pct: total ? round2(m[cat.id] / total * 100) : 0 }; })
        .sort(function (a, b) { return b.amount - a.amount; });
      return { from: from, to: to, total: round2(total), categories: rows };
    }),
    trend: wrap(function (n) {
      var c = ctx('read', 'expenses'), key = D.monthKey(D.today()), out = [], cnt = Math.min(Math.max(parseInt(n, 10) || 6, 1), 24);
      for (var i = cnt - 1; i >= 0; i--) { var k = D.addMonthKey(key, -i); out.push({ key: k, label: CP.MONTHS[+k.slice(5) - 1].slice(0, 3), byCategory: catTotals(inMonth(c, k)) }); }
      return out;
    })
  };

  /* ----- insights and the AI assistant ----- */
  api.insights = {
    list: wrap(function () { return computeInsights(ctx('read', 'insights')); }),
    ask: wrap(function (q) {
      q = String(q || '').trim();
      if (!q) throw fieldsErr({ question: 'Type a question first' });
      if (q.length > 200) throw fieldsErr({ question: 'Keep the question under 200 characters' });
      return answer(ctx('read', 'ask-ai'), q);
    }),
    /* Saved conversation with the assistant (last 40 messages per person) */
    history: wrap(function () { var c = ctx('read', 'ask-ai'); return ((c.data.chats || {})[c.me.id] || []).slice(); }),
    remember: wrap(function (msgs) {
      var c = ctx('read', 'ask-ai'); c.data.chats = c.data.chats || {}; var h = c.data.chats[c.me.id] = c.data.chats[c.me.id] || [];
      (Array.isArray(msgs) ? msgs : []).forEach(function (m) { if (m && (m.role === 'me' || m.role === 'ai') && typeof m.text === 'string' && m.text) h.push({ role: m.role, text: m.text.slice(0, 1500), at: new Date().toISOString() }); });
      c.data.chats[c.me.id] = h.slice(-40); c.save(); return { ok: true };
    }),
    clearHistory: wrap(function () { var c = ctx('read', 'ask-ai'); if (c.data.chats) delete c.data.chats[c.me.id]; c.save(); return { ok: true }; }),
    suggestions: wrap(function () { ctx('read', 'ask-ai'); return ['Will I run out of cash soon?', 'Why is marketing spend rising?', 'How is revenue doing?', 'What payments are coming up?', 'Where can I save money?']; })
  };

  /* ----- reports (Growth and up; export is Premium) ----- */
  api.reports = {
    summary: wrap(function (o) {
      o = o || {}; var c = ctx('read', 'reports'), today = D.today(), from = o.from || D.startOfMonth(D.addMonths(today, -5)), to = o.to || today;
      var list = c.data.transactions.filter(function (t) { return t.date >= from && t.date <= to; }), cust = {}, months = {};
      list.forEach(function (t) {
        var mk = t.date.slice(0, 7); months[mk] = months[mk] || { key: mk, inflow: 0, outflow: 0 };
        if (t.amount > 0) { months[mk].inflow += t.amount; var n = customerOf(t); cust[n] = (cust[n] || 0) + t.amount; } else months[mk].outflow -= t.amount;
      });
      var tot = totals(list), cats = catTotals(list);
      return {
        from: from, to: to, count: list.length, totals: tot,
        byMonth: Object.keys(months).sort().map(function (k) { var m = months[k]; return { key: k, label: CP.MONTHS[+k.slice(5) - 1].slice(0, 3), inflow: round2(m.inflow), outflow: round2(m.outflow), net: round2(m.inflow - m.outflow) }; }),
        byCategory: outCats().map(function (k) { return { category: k.id, color: k.color, amount: round2(cats[k.id]), pct: tot.outflow ? round2(cats[k.id] / tot.outflow * 100) : 0 }; }).sort(function (a, b) { return b.amount - a.amount; }),
        topCustomers: Object.keys(cust).map(function (k) { return { name: k, amount: round2(cust[k]) }; }).sort(function (a, b) { return b.amount - a.amount; }).slice(0, 5),
        largestExpenses: list.filter(function (t) { return t.amount < 0; }).sort(function (a, b) { return a.amount - b.amount; }).slice(0, 5)
      };
    }),
    exportRows: wrap(function (o) {
      o = o || {}; var c = ctx('read', 'export'), accs = {}; c.data.accounts.forEach(function (a) { accs[a.id] = a.name; });
      var rows = c.data.transactions.filter(function (t) { return (!o.from || t.date >= o.from) && (!o.to || t.date <= o.to); }).sort(byDateDesc)
        .map(function (t) { return [t.date, t.description, t.category, t.amount > 0 ? 'In' : 'Out', Math.abs(t.amount), t.status, accs[t.account] || '']; });
      return [['Date', 'Description', 'Category', 'Type', 'Amount', 'Status', 'Account']].concat(rows);
    })
  };

  /* ----- team and approvals (Premium) ----- */
  api.team = {
    list: wrap(function () {
      var c = ctx('read', 'team');
      return c.data.team.map(function (m) { return Object.assign({}, m, { isYou: m.userId === c.me.id, initials: auth_initials(m.name) }); });
    }),
    invite: wrap(function (email, role) {
      var c = ctx('team', 'team'); email = String(email || '').trim().toLowerCase();
      if (!CP.validate.email(email)) throw fieldsErr({ email: 'Enter a valid email address' });
      if (['admin', 'accountant', 'viewer'].indexOf(role) < 0) throw fieldsErr({ role: 'Choose a role' });
      if (c.data.team.some(function (m) { return m.email.toLowerCase() === email; })) throw fieldsErr({ email: 'That person is already on the team' });
      var other = db.get('invite:' + email); if (other && other.companyId !== c.me.companyId) throw fieldsErr({ email: 'That email has a pending invite elsewhere' });
      var m = { id: CP.uid('m'), userId: null, name: email.split('@')[0], email: email, role: role, status: 'invited', joinedAt: null };
      c.data.team.push(m); db.set('invite:' + email, { companyId: c.me.companyId, memberId: m.id, role: role }); c.save(); return m;
    }),
    setRole: wrap(function (id, role) {
      var c = ctx('team', 'team'), m = c.data.team.filter(function (x) { return x.id === id; })[0];
      if (!m) throw Err('not_found', 'Team member not found.');
      if (m.role === 'owner') throw Err('forbidden', 'The owner\'s role cannot be changed.');
      if (['admin', 'accountant', 'viewer'].indexOf(role) < 0) throw fieldsErr({ role: 'Choose a role' });
      m.role = role; var inv = db.get('invite:' + m.email.toLowerCase()); if (inv && inv.memberId === m.id) { inv.role = role; db.set('invite:' + m.email.toLowerCase(), inv); }
      c.save(); return m;
    }),
    remove: wrap(function (id) {
      var c = ctx('team', 'team'), m = c.data.team.filter(function (x) { return x.id === id; })[0];
      if (!m) throw Err('not_found', 'Team member not found.');
      if (m.role === 'owner') throw Err('forbidden', 'The owner cannot be removed.');
      if (m.userId === c.me.id) throw Err('forbidden', 'You cannot remove yourself.');
      c.data.team = c.data.team.filter(function (x) { return x.id !== id; }); db.remove('invite:' + m.email.toLowerCase());
      if (m.userId) { var us = db.get('users', []); us.forEach(function (u) { if (u.id === m.userId) u.sv = (u.sv || 0) + 1; }); db.set('users', us); }   /* ends their sessions */
      c.save(); return { ok: true };
    })
  };
  function auth_initials(name) { var p = String(name || '?').trim().split(/\s+/); return ((p[0][0] || '?') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); }

  api.approvals = {
    list: wrap(function (o) {
      o = o || {}; var c = ctx('read', 'team'), names = {}; c.data.team.forEach(function (m) { names[m.id] = m.name; });
      return c.data.approvals.filter(function (a) { return !o.status || a.status === o.status; })
        .sort(function (a, b) { return a.requestedAt < b.requestedAt ? 1 : -1; })
        .map(function (a) { return Object.assign({}, a, { requestedByName: names[a.requestedBy] || 'Former member', decidedByName: a.decidedBy ? (names[a.decidedBy] || 'Former member') : null }); });
    }),
    request: wrap(function (r) {
      r = r || {}; var c = ctx('write', 'team'), fields = {}, title = String(r.title || '').trim(), amount = Number(r.amount), cat = CP.category(r.category);
      if (!title) fields.title = 'Describe what the money is for'; else if (title.length > 120) fields.title = 'Keep it under 120 characters';
      if (!isFinite(amount) || amount <= 0) fields.amount = 'Enter an amount above zero';
      if (!cat || cat.kind !== 'out') fields.category = 'Choose a category';
      if (Object.keys(fields).length) throw fieldsErr(fields);
      var me = c.data.team.filter(function (m) { return m.userId === c.me.id; })[0];
      var a = { id: CP.uid('ap'), title: title, amount: round2(amount), category: cat.id, requestedBy: me.id, requestedAt: D.today(), status: 'pending', decidedBy: null, decidedAt: null, recorded: null };
      c.data.approvals.push(a); c.save(); return a;
    }),
    decide: wrap(function (id, decision) {
      var c = ctx('approve', 'team'), a = c.data.approvals.filter(function (x) { return x.id === id; })[0];
      if (!a) throw Err('not_found', 'Request not found.');
      if (decision !== 'approved' && decision !== 'rejected') throw fieldsErr({ decision: 'Choose approve or reject' });
      if (a.status !== 'pending') throw Err('conflict', 'This request has already been decided.');
      var me = c.data.team.filter(function (m) { return m.userId === c.me.id; })[0];
      if (a.requestedBy === me.id) throw Err('forbidden', 'You cannot approve your own request.');
      a.status = decision; a.decidedBy = me.id; a.decidedAt = D.today(); c.save(); return a;
    })
  };

  /* ----- billing (the demo takes no real payment) ----- */
  function billingView(c) {
    var co = c.data.company, today = D.today(), p = CP.plans.get(co.plan);
    return {
      plan: co.plan, planName: p.name, cycle: co.cycle || 'monthly', status: c.me.status, isDemo: !!co.isDemo,
      perMonth: CP.plans.perMonth(co.plan, co.cycle), charge: CP.plans.charge(co.plan, co.cycle),
      trialEndsAt: co.trialEndsAt || null, daysLeft: co.status === 'trial' && co.trialEndsAt ? Math.max(0, D.diffDays(today, co.trialEndsAt)) : null,
      nextBilling: co.nextBilling || null, endsOn: co.endsOn || null, paymentMethod: co.paymentMethod || null
    };
  }
  api.billing = {
    get: wrap(function () { return billingView(ctx('read')); }),
    invoices: wrap(function () { return ctx('read').data.invoices.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }); }),
    /* Start paying (or switch plan). During a free trial, switching only changes the plan until they subscribe. */
    subscribe: wrap(function (plan, cycle) {
      var c = ctx('billing'), co = c.data.company; cycle = cycle === 'yearly' ? 'yearly' : 'monthly';
      if (!CP.plans.list[plan]) throw fieldsErr({ plan: 'Choose a plan' });
      var today = D.today();
      co.plan = plan; co.cycle = cycle; co.status = 'active'; co.endsOn = null; co.trialEndsAt = co.trialEndsAt || null;
      co.nextBilling = D.addMonths(today, cycle === 'yearly' ? 12 : 1); co.paymentMethod = { brand: 'Visa', last4: '4242', demo: true };
      c.data.invoices.push({ id: CP.uid('inv'), date: today, amount: CP.plans.charge(plan, cycle), plan: plan, cycle: cycle, status: 'paid' });
      c.save(); return billingView(Object.assign({}, c, { me: Object.assign({}, c.me, { status: 'active' }) }));
    }),
    changePlan: wrap(function (plan, cycle) {
      var c = ctx('billing'), co = c.data.company; cycle = cycle === 'yearly' ? 'yearly' : 'monthly';
      if (!CP.plans.list[plan]) throw fieldsErr({ plan: 'Choose a plan' });
      if (co.status !== 'trial') return api.billing.subscribe(plan, cycle);
      co.plan = plan; co.cycle = cycle; c.save(); return billingView(Object.assign({}, c, { me: Object.assign({}, c.me, { plan: plan }) }));
    }),
    cancel: wrap(function () {
      var c = ctx('billing'), co = c.data.company; if (co.status === 'canceled') throw Err('conflict', 'Already cancelled.');
      co.endsOn = co.status === 'trial' ? co.trialEndsAt : (co.nextBilling || D.today()); co.status = 'canceled'; c.save();
      return billingView(Object.assign({}, c, { me: Object.assign({}, c.me, { status: 'canceled' }) }));
    }),
    resume: wrap(function () {
      var c = ctx('billing'), co = c.data.company; if (co.status !== 'canceled') throw Err('conflict', 'Nothing to resume.');
      if (co.endsOn && D.today() > co.endsOn) throw Err('conflict', 'This plan has ended. Subscribe again.');
      co.status = co.paymentMethod ? 'active' : 'trial'; co.endsOn = null; c.save();
      return billingView(Object.assign({}, c, { me: Object.assign({}, c.me, { status: co.status }) }));
    })
  };

  /* ----- settings ----- */
  api.settings = {
    get: wrap(function () { var c = ctx('read'); return Object.assign({}, c.data.settings, { companyName: c.data.company.name }); }),
    update: wrap(function (p) {
      p = p || {}; var c = ctx('settings'), s = c.data.settings, fields = {};
      if ('companyName' in p) { var n = String(p.companyName || '').trim(); if (n.length < 2 || n.length > 80) fields.companyName = 'Enter a company name (2 to 80 characters)'; }
      if ('currency' in p && CP.CURRENCIES.indexOf(p.currency) < 0) fields.currency = 'Choose a currency';
      ['approvalThreshold', 'lowBalanceAlert'].forEach(function (k) { if (k in p) { var v = Number(p[k]); if (!isFinite(v) || v < 0 || v > 1e9) fields[k] = 'Enter an amount from 0 up'; } });
      if ('timezone' in p && (!p.timezone || String(p.timezone).length > 60)) fields.timezone = 'Choose a time zone';
      if (Object.keys(fields).length) throw fieldsErr(fields);
      if ('companyName' in p) c.data.company.name = String(p.companyName).trim();
      ['currency', 'timezone'].forEach(function (k) { if (k in p) s[k] = p[k]; });
      ['approvalThreshold', 'lowBalanceAlert'].forEach(function (k) { if (k in p) s[k] = Number(p[k]); });
      if (p.notifications) Object.keys(s.notifications).forEach(function (k) { if (k in p.notifications) s.notifications[k] = !!p.notifications[k]; });
      CP.currency = s.currency; c.save(); return Object.assign({}, s, { companyName: c.data.company.name });
    }),
    /* Remove the sample transactions and payments so the workspace starts blank */
    clearSampleData: wrap(function () {
      var c = ctx('settings'); if (c.me.isDemo) throw Err('forbidden', 'The demo workspace keeps its sample data.');
      c.data.transactions = []; c.data.scheduled = []; c.data.approvals = []; c.data.accounts.forEach(function (a) { a.openingBalance = 0; }); c.save(); return { ok: true };
    })
  };

  /* ----- public forms (no sign-in) ----- */
  function submit(type, p, rules) {
    var fields = {}, last = db.get('sub:last', 0);
    if (p.website) return { id: 'ok' };                                            /* honeypot: bots fill this in, people never see it */
    if (Date.now() - last < 8000) throw Err('locked', 'Please wait a few seconds before sending again.');
    Object.keys(rules).forEach(function (k) { var m = rules[k](String(p[k] || '').trim()); if (m) fields[k] = m; });
    if (Object.keys(fields).length) throw fieldsErr(fields);
    var all = db.get('submissions', []), item = { id: CP.uid('sub'), type: type, at: new Date().toISOString() };
    Object.keys(rules).forEach(function (k) { item[k] = String(p[k] || '').trim().slice(0, 1000); });
    all.push(item); db.set('submissions', all.slice(-200)); db.set('sub:last', Date.now());
    return { id: item.id };
  }
  var req = function (label, min) { return function (v) { return !v ? label + ' is required' : (min && v.length < min ? label + ' must be at least ' + min + ' characters' : ''); }; };
  var email = function (v) { return !v ? 'Email is required' : (CP.validate.email(v) ? '' : 'Enter a valid email address'); };
  api.submissions = {
    contact: wrap(function (p) { return submit('contact', p || {}, { name: req('Name', 2), email: email, topic: function () { return ''; }, message: req('Message', 10) }); }),
    demoRequest: wrap(function (p) { return submit('demo', p || {}, { name: req('Name', 2), email: email, company: req('Company', 2), teamSize: function () { return ''; } }); })
  };
})(window);

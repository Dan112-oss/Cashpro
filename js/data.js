/* CashPro data layer, part 1  (js/data.js)
   Storage, plans, categories and the demo seed data.
   DEMO ONLY: everything lives in this browser (localStorage). Pages never read this directly,
   they go through js/api.js, so swapping in a real server later only changes api.js and auth.js. */
(function (w) {
  'use strict';
  var CP = w.CashPro = w.CashPro || {}, D = CP.date;

  /* ---------- storage: localStorage with an in-memory fallback (private mode, blocked storage) ---------- */
  CP.db = (function () {
    var NS = 'cashpro:v1:', ls = null, ss = null, mem = {}, memS = {};
    try { ls = w.localStorage; ls.setItem(NS + '_t', '1'); ls.removeItem(NS + '_t'); } catch (e) { ls = null; }
    try { ss = w.sessionStorage; ss.setItem(NS + '_t', '1'); ss.removeItem(NS + '_t'); } catch (e) { ss = null; }
    var warned = false;
    function store(kind) {
      var real = kind === 's' ? ss : ls, m = kind === 's' ? memS : mem;
      return {
        /* A value that could not be saved (storage full) lives in memory and wins over the older stored copy */
        get: function (k, fb) {
          var raw; if (k in m) raw = m[k]; else { try { raw = real ? real.getItem(NS + k) : null; } catch (e) { raw = null; } }
          if (raw == null) return fb === undefined ? null : fb;
          try { return JSON.parse(raw); } catch (e) { return fb === undefined ? null : fb; }
        },
        set: function (k, v) {
          var raw = JSON.stringify(v);
          try { if (!real) throw 0; real.setItem(NS + k, raw); delete m[k]; }
          catch (e) {
            m[k] = raw;
            if (real && !warned) { warned = true; try { w.dispatchEvent(new Event('cashpro:storage-full')); } catch (x) {} }
          }
          return v;
        },
        remove: function (k) { try { if (real) real.removeItem(NS + k); } catch (e) {} delete m[k]; },
        keys: function (prefix) {
          var out = [];
          try { if (real) for (var i = 0; i < real.length; i++) { var k = real.key(i); if (k.indexOf(NS + (prefix || '')) === 0) out.push(k.slice(NS.length)); } } catch (e) {}
          Object.keys(m).forEach(function (k) { if (k.indexOf(prefix || '') === 0 && out.indexOf(k) < 0) out.push(k); });
          return out;
        }
      };
    }
    var local = store('l'), db = {
      get: local.get, set: local.set, remove: local.remove, keys: local.keys,
      session: store('s'), persistent: !!ls
    };
    return db;
  })();

  /* ---------- plans (names and prices match the homepage; yearly = monthly less 20%) ---------- */
  CP.TRIAL_DAYS = 14;
  var PLAN_LIST = {
    starter: { id: 'starter', name: 'Starter Plan', short: 'Starter', monthly: 26, yearly: 21, forecastMonths: 0, accounts: 2,
               features: ['insights', 'expenses'] },
    growth:  { id: 'growth', name: 'Growth', short: 'Growth', monthly: 110, yearly: 88, forecastMonths: 6, accounts: 5,
               features: ['insights', 'expenses', 'scheduled', 'forecast', 'ask-ai', 'reports'] },
    premium: { id: 'premium', name: 'Cashpro Premium', short: 'Premium', monthly: 220, yearly: 176, forecastMonths: 12, accounts: 0,   /* 0 = unlimited */
               features: ['insights', 'expenses', 'scheduled', 'forecast', 'ask-ai', 'reports', 'export', 'team', 'priority'] }
  };
  CP.plans = {
    list: PLAN_LIST, order: ['starter', 'growth', 'premium'],
    get: function (id) { return PLAN_LIST[id] || PLAN_LIST.starter; },
    has: function (id, feature) { return PLAN_LIST[id] ? PLAN_LIST[id].features.indexOf(feature) >= 0 : false; },
    minFor: function (feature) {
      for (var i = 0; i < CP.plans.order.length; i++) if (PLAN_LIST[CP.plans.order[i]].features.indexOf(feature) >= 0) return CP.plans.order[i];
      return 'premium';
    },
    /* Price in dollars per month for the cycle, and the total charged per cycle */
    perMonth: function (id, cycle) { return cycle === 'yearly' ? CP.plans.get(id).yearly : CP.plans.get(id).monthly; },
    charge: function (id, cycle) { return cycle === 'yearly' ? CP.plans.get(id).yearly * 12 : CP.plans.get(id).monthly; }
  };

  /* ---------- categories (weights are the share of spending; they match the homepage donut) ---------- */
  CP.categories = [
    { id: 'Revenue',      kind: 'in',  color: '#EA5B24', weight: 0 },
    { id: 'Payroll',      kind: 'out', color: '#D9480F', weight: 35 },
    { id: 'Subscription', kind: 'out', color: '#2F6FB5', weight: 15 },
    { id: 'Taxes',        kind: 'out', color: '#9A6B3F', weight: 14 },
    { id: 'Marketing',    kind: 'out', color: '#6A6FD8', weight: 13 },
    { id: 'Operational',  kind: 'out', color: '#A9AAB0', weight: 14 },
    { id: 'Rent',         kind: 'out', color: '#1F9D2A', weight: 9 }
  ];
  CP.category = function (id) { return CP.categories.filter(function (c) { return c.id === id; })[0] || null; };
  CP.CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NGN'];
  CP.ROLES = ['owner', 'admin', 'accountant', 'viewer'];

  /* ---------- seeded random numbers so one company always gets the same demo data ---------- */
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function prng(seed) {
    var a = seed >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  /* Split a whole-dollar total into n whole parts by weight; the parts always add up exactly */
  function split(total, weights) {
    var sum = weights.reduce(function (a, b) { return a + b; }, 0), out = [], used = 0;
    for (var i = 0; i < weights.length; i++) {
      var v = i === weights.length - 1 ? total - used : Math.round(total * weights[i] / sum);
      out.push(v); used += v;
    }
    return out;
  }

  /* ---------- seed ----------
     CP.seed.build({ company, owner:{id,name,email}, sample:true }) -> one company's whole dataset.
     Twelve months of history ending this month (this month is squeezed into the days so far, so
     the numbers always look like a full month), plus upcoming payments, a team and approvals. */
  var MONTH_IN  = [34000, 36500, 39000, 38000, 40500, 41000, 45000, 52000, 60000, 56000, 49000, 64210];
  var MONTH_OUT = [31000, 33500, 35000, 34500, 36000, 38000, 47000, 41000, 32000, 44000, 51000, 36000];
  var CUSTOMERS = ['Northwind Traders', 'Acme Retail', 'Bluebird Studio', 'Harbor & Co', 'Summit Logistics', 'Greenleaf Market', 'Orbit Labs', 'Pioneer Dental'];
  var VENDORS = {
    Subscription: ['Google Workspace', 'AWS', 'Slack', 'Figma', 'Notion'],
    Marketing: ['Google Ads', 'Meta Ads', 'Mailchimp'],
    Operational: ['Shipping & courier', 'Office supplies', 'Business insurance']
  };

  CP.seed = {
    build: function (o) {
      var company = o.company, owner = o.owner, rnd = prng(hash(company.id)), today = D.today(), n = 0;
      var data = {
        company: company,
        settings: {
          currency: 'USD', timezone: (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } })(),
          approvalThreshold: 5000, lowBalanceAlert: 20000,
          notifications: { weeklySummary: true, lowBalance: true, paymentsDue: true, productNews: false }
        },
        accounts: [
          { id: 'acc_main', name: 'Operating account', type: 'checking', openingBalance: 0 },
          { id: 'acc_sav', name: 'Savings reserve', type: 'savings', openingBalance: 40000 }
        ],
        transactions: [], scheduled: [], approvals: [], invoices: [],
        team: [{ id: 'm_owner', userId: owner.id, name: owner.name, email: owner.email, role: 'owner', status: 'active', joinedAt: today }]
      };
      if (o.sample === false) return data;

      var thisKey = D.monthKey(today), dayToday = parseInt(today.slice(8), 10);
      var txns = data.transactions;
      function add(date, desc, cat, amount, status) {
        txns.push({ id: 't_' + (++n), date: date, description: desc, category: cat, amount: amount, account: 'acc_main', status: status || 'cleared' });
      }
      for (var mi = 0; mi < 12; mi++) {
        var key = D.addMonthKey(thisKey, mi - 11), isNow = mi === 11;
        var maxDay = isNow ? dayToday : D.daysInMonth(key);
        var day = function (d0) { return key + '-' + (Math.min(Math.max(d0, 1), maxDay) < 10 ? '0' : '') + Math.min(Math.max(d0, 1), maxDay); };

        /* money in: 6 to 8 customer payments that add up to the month's target */
        var cnt = 6 + Math.floor(rnd() * 3), w = [], i;
        for (i = 0; i < cnt; i++) w.push(0.5 + rnd());
        split(MONEY_IN(mi), w).forEach(function (amt) {
          add(day(1 + Math.floor(rnd() * maxDay)), 'Invoice #' + (1000 + n + 1) + ' \u00b7 ' + CUSTOMERS[Math.floor(rnd() * CUSTOMERS.length)], 'Revenue', Math.max(amt, 50));
        });

        /* money out: category shares wobble a little, Marketing creeps up month by month */
        var outCats = CP.categories.filter(function (c) { return c.kind === 'out'; });
        var shares = outCats.map(function (c) { return c.weight * (0.92 + rnd() * 0.16) * (c.id === 'Marketing' ? 1 + 0.07 * Math.max(0, mi - 5) : 1); });
        var totals = split(MONEY_OUT(mi), shares);
        outCats.forEach(function (c, ci) {
          var t = totals[ci];
          if (c.id === 'Payroll') { var p = split(t, [1, 1]); add(day(15), 'Payroll \u00b7 mid-month', c.id, -p[0]); add(day(31), 'Payroll \u00b7 month end', c.id, -p[1]); }
          else if (c.id === 'Rent') add(day(1), 'Office rent', c.id, -t);
          else if (c.id === 'Taxes') add(day(20), 'Tax payment', c.id, -t);
          else {
            var names = VENDORS[c.id], parts = split(t, names.map(function () { return 0.5 + rnd(); }));
            names.forEach(function (nm, k) { add(day(2 + Math.floor(rnd() * 26)), nm, c.id, -Math.max(parts[k], 1)); });
          }
        });
      }
      function MONEY_IN(i) { return MONTH_IN[i]; }
      function MONEY_OUT(i) { return MONTH_OUT[i]; }

      txns.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.id < b.id ? 1 : -1); });
      txns.forEach(function (t) { if (t.amount < 0 && D.diffDays(t.date, today) <= 1) t.status = 'pending'; });

      /* Opening balance so the operating account lands on $196,480 today (total with savings: $236,480) */
      var net = txns.reduce(function (a, t) { return a + t.amount; }, 0);
      data.accounts[0].openingBalance = 196480 - net;

      var S = function (name, amount, offset, cat, rec) {
        data.scheduled.push({ id: 's_' + (data.scheduled.length + 1), name: name, amount: amount, dueDate: D.addDays(today, offset),
          category: cat, recurring: rec || 'none', status: 'upcoming' });
      };
      S('Vendor Invoice', -1400, 2, 'Operational');
      S('Shipping Fee', -2000, 6, 'Operational');
      S('Salary', -12000, 9, 'Payroll', 'monthly');
      S('Subscription', -320, 13, 'Subscription', 'monthly');
      S('Office Rent', -3000, 17, 'Rent', 'monthly');
      S('Google Ads', -1800, 11, 'Marketing', 'monthly');
      S('Quarterly tax payment', -6500, 25, 'Taxes');
      S('Acme Retail \u00b7 invoice (expected)', 9500, 8, 'Revenue');
      S('Bluebird Studio retainer', 4200, 15, 'Revenue', 'monthly');

      data.team.push(
        { id: 'm_1', userId: null, name: 'Sara Bello', email: 'sara@example.com', role: 'admin', status: 'active', joinedAt: D.addDays(today, -80) },
        { id: 'm_2', userId: null, name: 'Michael Reed', email: 'michael@example.com', role: 'accountant', status: 'active', joinedAt: D.addDays(today, -45) },
        { id: 'm_3', userId: null, name: 'Desmond Clark', email: 'desmond@example.com', role: 'viewer', status: 'invited', joinedAt: null }
      );
      data.approvals.push(
        { id: 'ap_1', title: 'New laptops for the design team (x4)', amount: 6400, category: 'Operational', requestedBy: 'm_2', requestedAt: D.addDays(today, -1), status: 'pending', decidedBy: null, decidedAt: null, recorded: null },
        { id: 'ap_2', title: 'Annual AWS commitment', amount: 9800, category: 'Subscription', requestedBy: 'm_1', requestedAt: D.addDays(today, -9), status: 'approved', decidedBy: 'm_owner', decidedAt: D.addDays(today, -8), recorded: null },
        { id: 'ap_3', title: 'Conference sponsorship', amount: 7500, category: 'Marketing', requestedBy: 'm_2', requestedAt: D.addDays(today, -15), status: 'rejected', decidedBy: 'm_owner', decidedAt: D.addDays(today, -14), recorded: null }
      );
      if (o.demo) {
        [2, 1, 0].forEach(function (b, i) {
          data.invoices.push({ id: 'inv_' + (3 - i), date: D.addMonths(today, -b).slice(0, 8) + '01', amount: PLAN_LIST.premium.monthly, plan: 'premium', status: 'paid' });
        });
      }
      return data;
    }
  };
})(window);

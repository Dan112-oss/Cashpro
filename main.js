const toggle = document.getElementById('menuToggle');
const links = document.getElementById('navLinks');

toggle.addEventListener('click', () => {
  const open = links.classList.toggle('open');
  toggle.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', open);
});

links.querySelectorAll('a').forEach(a =>
  a.addEventListener('click', () => {
    links.classList.remove('open');
    toggle.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  })
);


/* Scale the desktop dashboard graphic to the available width */
const vizWrap = document.getElementById('vizWrap');
const viz = document.getElementById('viz');
const DESIGN_W = 1470,
  DESIGN_H = 700;
const desktop = window.matchMedia('(min-width: 960px)');

function fitViz() {
  if (!vizWrap || !viz) return;
  if (!desktop.matches) {
    viz.style.transform = '';
    viz.style.left = '';
    vizWrap.style.height = '';
    return;
  }
  const k = Math.min(1, vizWrap.clientWidth / DESIGN_W);
  viz.style.transform = 'scale(' + k + ')';
  viz.style.left = Math.max(0, (vizWrap.clientWidth - DESIGN_W * k) / 2) + 'px';
  vizWrap.style.height = DESIGN_H * k + 'px';
}
window.addEventListener('resize', fitViz);
fitViz();

/* ===== Features mocks: scale each mock down to its column ===== */
(function () {
  const mocks = Array.from(document.querySelectorAll('.fm'));
  function fitMocks() {
    mocks.forEach(function (fm) {
      const inner = fm.firstElementChild;
      const w = Number(fm.dataset.w), h = Number(fm.dataset.h);
      const k = Math.min(1, fm.clientWidth / w);
      inner.style.transform = 'scale(' + k + ')';
      fm.style.height = h * k + 'px';
      fm.style.setProperty('--k', k.toFixed(3));
    });
  }
  window.addEventListener('resize', fitMocks);
  window.addEventListener('load', fitMocks);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitMocks);
  fitMocks();
})();

/* ===== Cash flow forecasting card: live chart + month tabs (demo data) ===== */
(function () {
  const svg = document.getElementById('cfChart');
  const pillsEl = document.getElementById('cfPills');
  if (!svg || !pillsEl) return;

  const inLine = document.getElementById('cfInLine');
  const dot = document.getElementById('cfDot');
  const guide = document.getElementById('cfGuide');
  const monthEl = document.getElementById('cfMonth');
  const inEl = document.getElementById('cfInVal');
  const outEl = document.getElementById('cfOutVal');
  const netEl = document.getElementById('cfNet');
  const tabs = Array.from(pillsEl.querySelectorAll('button'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Demo figures. April matches the design. */
  const MONTHS = [
    { name: 'January',  inflow: 41000, outflow: 38000 },
    { name: 'February', inflow: 45000, outflow: 47000 },
    { name: 'March',    inflow: 52000, outflow: 41000 },
    { name: 'April',    inflow: 60000, outflow: 32000 },
    { name: 'May',      inflow: 56000, outflow: 44000 },
    { name: 'June',     inflow: 49000, outflow: 51000 },
    { name: 'July',     inflow: 58000, outflow: 36000 }
  ];
  const X0 = 16, STEP = 60;                 /* April sits at x = 196, as in the design */
  const W = 415, H = 172;
  const xOf = function (i) { return X0 + STEP * i; };
  const money = function (n) { return '$' + Math.abs(n).toLocaleString('en-US'); };

  /* y on the orange curve at a given x (binary search along the path) */
  const total = inLine.getTotalLength();
  function yAt(x) {
    let lo = 0, hi = total;
    for (let n = 0; n < 24; n++) {
      const mid = (lo + hi) / 2;
      if (inLine.getPointAtLength(mid).x < x) lo = mid; else hi = mid;
    }
    return inLine.getPointAtLength(hi).y;
  }

  let curX = xOf(3), tween = null, current = 3;
  function place(x) {
    curX = x;
    const y = yAt(x);
    dot.setAttribute('cx', x.toFixed(1));
    dot.setAttribute('cy', y.toFixed(1));
    guide.setAttribute('x1', x.toFixed(1));
    guide.setAttribute('x2', x.toFixed(1));
    guide.setAttribute('y1', (y + 6).toFixed(1));
  }
  function moveTo(x) {
    if (tween) cancelAnimationFrame(tween);
    if (reduce) { place(x); return; }
    const from = curX, t0 = performance.now(), dur = 320;
    (function frame(now) {
      const t = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - t, 3);
      place(from + (x - from) * e);
      if (t < 1) tween = requestAnimationFrame(frame);
    })(t0);
  }

  function select(i, opts) {
    opts = opts || {};
    i = Math.max(0, Math.min(MONTHS.length - 1, i));
    const m = MONTHS[i];
    const net = m.inflow - m.outflow;
    tabs.forEach(function (b, k) {
      const on = k === i;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    monthEl.textContent = m.name + '\u00A0 2026';
    inEl.textContent = money(m.inflow);
    outEl.textContent = money(m.outflow);
    netEl.textContent = (net < 0 ? '\u2212 ' : '+ ') + money(net);
    netEl.classList.toggle('is-neg', net < 0);
    if (i !== current || opts.force) moveTo(xOf(i));
    if (i !== current) console.log('[cashflow] selected:', m.name, '| net:', net); /* Temporary diagnostic: remove after we confirm on your phone */
    current = i;
  }

  /* Tabs */
  tabs.forEach(function (b, i) {
    b.addEventListener('click', function () { select(i); });
    b.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const next = Math.max(0, Math.min(tabs.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)));
      tabs[next].focus();
      select(next);
    });
  });

  /* Tap or drag on the chart: pick the nearest month */
  let dragging = false;
  function fromPointer(e) {
    const r = svg.getBoundingClientRect();
    if (!r.width) return;
    const x = (e.clientX - r.left) / r.width * W;
    select(Math.round((x - X0) / STEP));
  }
  svg.addEventListener('pointerdown', function (e) {
    dragging = true;
    try { svg.setPointerCapture(e.pointerId); } catch (_) {}
    fromPointer(e);
  });
  svg.addEventListener('pointermove', function (e) { if (dragging) fromPointer(e); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) {
    svg.addEventListener(t, function () { dragging = false; });
  });

  /* Start on April; draw the curves in the first time the card is seen */
  place(xOf(3));
  select(3, { force: true });
  if (!reduce && 'IntersectionObserver' in window) {
    svg.classList.add('cf-arm');
    const io = new IntersectionObserver(function (entries) {
      if (!entries.some(function (en) { return en.isIntersecting; })) return;
      io.disconnect();
      requestAnimationFrame(function () { svg.classList.add('cf-play'); });
    }, { threshold: 0.35 });
    io.observe(svg);
  }
  console.log('[cashflow] ready. tabs:', tabs.length, '| path length:', Math.round(total)); /* Temporary diagnostic */
})();

/* Pricing: Monthly / Yearly toggle */
(function () {
  const pricing = document.getElementById('pricing');
  if (!pricing) return;
  const opts = pricing.querySelectorAll('.bill-opt');
  opts.forEach(function (btn) {
    btn.addEventListener('click', function () {
      pricing.dataset.billing = btn.dataset.billing;
      opts.forEach(function (o) {
        const on = o === btn;
        o.classList.toggle('is-active', on);
        o.setAttribute('aria-pressed', on);
      });
      /* The plan buttons carry the chosen billing cycle to the sign-up page */
      pricing.querySelectorAll('[data-plan-link]').forEach(function (a) {
        a.href = 'pages/signup.html?plan=' + a.dataset.planLink + (btn.dataset.billing === 'yearly' ? '&cycle=yearly' : '');
      });
    });
  });
})();

/* FAQ accordion: one open at a time */
document.querySelectorAll('.faq-q').forEach(function (q) {
  q.addEventListener('click', function () {
    const item = q.closest('.faq-item');
    const willOpen = !item.classList.contains('is-open');
    document.querySelectorAll('.faq-item.is-open').forEach(function (i) {
      i.classList.remove('is-open');
      i.querySelector('.faq-q').setAttribute('aria-expanded', 'false');
    });
    if (willOpen) {
      item.classList.add('is-open');
      q.setAttribute('aria-expanded', 'true');
    }
  });
});


/* ===== Scroll reveal (step 2) ===== */
(function () {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !('IntersectionObserver' in window)) {
    console.log('[reveal] skipped. reduced motion:', reduce, '| IntersectionObserver:', 'IntersectionObserver' in window);
    return;
  }

  /* Elements that fade up as they scroll into view */
  const SELECTORS = [
    '.problem .tag', '.problem-intro', '.pain', '.fragmented', '.viz-wrap',
    '.solution .tag', '.solution-intro', '.solution-card',
    '.features .tag', '.feature',
    '.stats .metric',
    '.pricing .tag', '.billing', '.plan',
    '.faq .tag', '.faq .sec-head', '.faq-panel',
    '.testimonials .tag', '.testimonials .sec-head', '.t-card',
    '.footer-in'
  ];
  /* Hero fades in on page load, not on scroll */
  const HERO = ['.hero-text > *', '.hero-visual'];

  const STEP = 80;       /* ms between items that appear together */
  const MAX_STEPS = 4;   /* cap so the last item never waits long */

  function prep(el) {
    if (el.classList.contains('reveal')) return false;
    el.classList.add('reveal');
    return true;
  }

  document.documentElement.classList.add('js-reveal');

  /* Remove the reveal classes once finished, so hover effects added later
     are not slowed down by the reveal transition. */
  function cleanup(el) {
    el.classList.remove('reveal', 'is-in');
    el.style.removeProperty('--reveal-delay');
  }
  function show(el, delay) {
    el.style.setProperty('--reveal-delay', delay + 'ms');
    el.classList.add('is-in');
    let done = false;
    function finish() { if (done) return; done = true; cleanup(el); }
    el.addEventListener('transitionend', function (e) {
      if (e.target === el && e.propertyName === 'opacity') finish();
    });
    setTimeout(finish, delay + 1200); /* safety net */
  }

  const counts = {};
  const targets = [];
  SELECTORS.forEach(function (sel) {
    document.querySelectorAll(sel).forEach(function (el) {
      if (prep(el)) { targets.push(el); counts[sel] = (counts[sel] || 0) + 1; }
    });
  });

  const io = new IntersectionObserver(function (entries) {
    let k = 0;
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      io.unobserve(entry.target);
      show(entry.target, Math.min(k, MAX_STEPS) * STEP);
      k++;
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
  targets.forEach(function (el) { io.observe(el); });

  /* Hero on load */
  const heroEls = [];
  HERO.forEach(function (sel) {
    document.querySelectorAll(sel).forEach(function (el) {
      if (prep(el)) { heroEls.push(el); counts[sel] = (counts[sel] || 0) + 1; }
    });
  });
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      heroEls.forEach(function (el, i) { show(el, Math.min(i, 6) * STEP); });
    });
  });

  /* Temporary diagnostic: remove after we confirm on your phone */
  console.log('[reveal] active. viewport width:', window.innerWidth, '| scroll targets:', targets.length, '| hero items:', heroEls.length);
  console.log('[reveal] per selector:', JSON.stringify(counts));
})();


/* Pricing: click/tap a card to select it (none selected on load) */
(function () {
  const cards = document.querySelectorAll('.plans .plan');
  if (!cards.length) return;

  function select(card) {
    cards.forEach(function (c) {
      const on = c === card;
      c.classList.toggle('is-selected', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    /* Temporary diagnostic: remove after we confirm on your phone */
    const nameEl = card.querySelector('.plan-name');
    console.log('[pricing] selected:', nameEl ? nameEl.textContent.trim() : '(unknown)');
  }

  cards.forEach(function (card) {
    card.setAttribute('tabindex', '0');
    card.setAttribute('role', 'button');
    card.setAttribute('aria-pressed', 'false');
    card.addEventListener('click', function () { select(card); });
    card.addEventListener('keydown', function (e) {
      if (e.target !== card) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        select(card);
      }
    });
  });

  /* Placeholder href="#" buttons: stop the jump to top, keep the card click */
  document.querySelectorAll('.plans .plan .btn').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      if (btn.getAttribute('href') === '#') e.preventDefault();
    });
  });
})();


/* ===== Feature demos: cards 1, 3, 4, 5, 6 =====
   Scripted demo behaviour with preset data. Each card starts in (and returns to) the Figma end state. */
(function () {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DEMO_DEBUG = true; /* Temporary diagnostics for these cards. Set to false once confirmed on your phone. */
  const dbg = function () { if (DEMO_DEBUG) console.log.apply(console, arguments); };
  const $ = function (id) { return document.getElementById(id); };
  const money = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  const onKey = function (el, fn) {
    el.addEventListener('keydown', function (e) {
      if (e.target !== el) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(e); }
    });
  };
  function onView(el, cb, th) {
    if (!('IntersectionObserver' in window)) { cb(); return; }
    const io = new IntersectionObserver(function (es) {
      if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); cb(); }
    }, { threshold: th || 0.35 });
    io.observe(el);
  }

  /* "Tap to try" hint fades after the first touch on any feature mock */
  const hint = $('tryHint');
  if (hint) {
    const off = function () { hint.classList.add('is-off'); };
    document.querySelectorAll('.features .fm').forEach(function (fm) {
      fm.addEventListener('pointerdown', off, { capture: true, once: true });
      fm.addEventListener('keydown', off, { capture: true, once: true });
    });
  }

  /* ---------- 1. Real-time overview ---------- */
  (function () {
    const balCard = $('ovBalCard'), revCard = $('ovRevCard');
    if (!balCard || !revCard) return;
    const el = { bal: $('ovBal'), rev: $('ovRev'), balD: $('ovBalD'), revG: $('ovRevG'), balT: $('ovBalT'), revT: $('ovRevT') };
    const DATA = {
      this: { bal: 236480, rev: 64210, balD: '+8.5%', revG: '+12.5%', balT: 'Current Balance', revT: 'Total Revenue' },
      last: { bal: 217953, rev: 57076, balD: '+6.2%', revG: '+9.1%', balT: 'Last Month Balance', revT: 'Last Month Revenue' }
    };
    let period = 'this', started = false, visible = false, raf = 0;
    const shown = { bal: 0, rev: 0 }, drift = { bal: 0, rev: 0 };

    const target = function (k) { return DATA[period][k] * (1 + drift[k]); };
    const paint = function () { el.bal.textContent = money(shown.bal); el.rev.textContent = money(shown.rev); };
    function flash(node, dir) {
      node.classList.add(dir);
      setTimeout(function () { node.classList.remove(dir); }, 700);
    }
    function tweenTo(dur) {
      cancelAnimationFrame(raf);
      const from = { bal: shown.bal, rev: shown.rev }, to = { bal: target('bal'), rev: target('rev') };
      if (reduce || !dur) { shown.bal = to.bal; shown.rev = to.rev; paint(); return; }
      el.bal.classList.add('counting'); el.rev.classList.add('counting');
      const t0 = performance.now();
      (function frame(now) {
        const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
        shown.bal = from.bal + (to.bal - from.bal) * e;
        shown.rev = from.rev + (to.rev - from.rev) * e;
        paint();
        if (t < 1) raf = requestAnimationFrame(frame);
        else { el.bal.classList.remove('counting'); el.rev.classList.remove('counting'); }
      })(t0);
    }

    /* Count up the first time the card is seen */
    const fm = balCard.closest('.fm');
    if (!reduce && 'IntersectionObserver' in window) {
      paint();
      onView(fm, function () { started = true; tweenTo(1300); dbg('[overview] count-up started'); });
    } else {
      started = true; tweenTo(0);
    }

    /* Track whether the cards are on screen so the drift only runs when seen */
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { visible = es.some(function (e) { return e.isIntersecting; }); }).observe(fm);
    } else { visible = true; }

    /* Drift slightly every few seconds, like live data (this month only; last month is history) */
    if (!reduce) {
      setInterval(function () {
        if (!started || !visible || document.hidden || period !== 'this') return;
        ['bal', 'rev'].forEach(function (k) {
          const before = target(k);
          drift[k] = Math.max(-0.004, Math.min(0.004, drift[k] + (Math.random() - 0.5) * 0.0016));
          flash(el[k], target(k) >= before ? 'up' : 'down');
        });
        tweenTo(600);
      }, 3500);
    }

    /* Tap either card to flip both between this month and last month */
    function flip() {
      period = period === 'this' ? 'last' : 'this';
      const d = DATA[period], last = period === 'last';
      drift.bal = 0; drift.rev = 0;
      el.balT.textContent = d.balT; el.revT.textContent = d.revT;
      el.balD.textContent = d.balD; el.revG.textContent = d.revG;
      [balCard, revCard].forEach(function (c) {
        c.classList.toggle('is-last', last);
        c.setAttribute('aria-pressed', String(last));
      });
      tweenTo(700);
      dbg('[overview] showing:', period);
    }
    [balCard, revCard].forEach(function (c) { c.addEventListener('click', flip); onKey(c, flip); });
  })();

  /* ---------- 3. Scheduled transactions ---------- */
  (function () {
    const list = document.querySelector('.tx ul');
    if (!list) return;
    const rows = Array.prototype.slice.call(list.children);
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const TICK = '<svg class="tx-tick" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#1F9D2A"/><path d="M4.5 8.3l2.3 2.3 4.7-4.9" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const pad = function (n) { return n < 10 ? '0' + n : '' + n; };

    function close(li) { li.classList.remove('is-open'); }
    function openRow(li) {
      rows.forEach(function (r) { if (r !== li) close(r); });
      li.classList.add('is-open');
    }
    function label(li) {
      return li.querySelector('span').textContent.trim() + ', ' + li.querySelector('time').textContent.trim() +
        (li._paid ? ', paid' : '') + '. Press Enter for actions.';
    }

    rows.forEach(function (li) {
      const time = li.querySelector('time'), name = li.querySelector('span');
      const p = time.getAttribute('datetime').split('-').map(Number);
      li._date = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
      li._paid = false;
      name.insertAdjacentHTML('afterbegin', TICK);
      li.insertAdjacentHTML('beforeend', '<div class="tx-act"><button type="button" class="tx-b tx-pay hit">Mark as paid</button><button type="button" class="tx-b tx-res hit">Reschedule</button></div>');
      li.setAttribute('tabindex', '0');
      li.setAttribute('aria-label', label(li));
      const pay = li.querySelector('.tx-pay'), res = li.querySelector('.tx-res');

      li.addEventListener('click', function (e) {
        if (e.target.closest('.tx-b')) return;
        if (li.classList.contains('is-open')) close(li); else openRow(li);
      });
      onKey(li, function () { if (li.classList.contains('is-open')) close(li); else openRow(li); });
      li.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(li); });

      pay.addEventListener('click', function (e) {
        e.stopPropagation();
        li._paid = !li._paid;
        li.classList.toggle('is-paid', li._paid);
        pay.textContent = li._paid ? 'Undo' : 'Mark as paid';
        li.setAttribute('aria-label', label(li));
        close(li);
        dbg('[scheduled]', name.textContent.trim(), li._paid ? 'marked paid' : 'unmarked');
      });
      res.addEventListener('click', function (e) {
        e.stopPropagation();
        li._date.setUTCDate(li._date.getUTCDate() + 7);
        const d = li._date;
        time.setAttribute('datetime', d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()));
        time.textContent = d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ', ' + d.getUTCFullYear();
        li.setAttribute('aria-label', label(li));
        close(li);
        li.classList.add('is-flash');
        setTimeout(function () { li.classList.remove('is-flash'); }, 700);
        dbg('[scheduled] rescheduled to', time.textContent);
      });
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.tx')) rows.forEach(close); });
  })();

  /* ---------- 4. Expense categorisation ---------- */
  (function () {
    const donut = document.querySelector('.f-donut'), mock = $('expMock');
    if (!donut || !mock) return;
    const label = donut.querySelector('span');
    /* Same colours and angles as the original CSS donut. Order matches the data-s on the legend rows. */
    const S = [
      { c: '#2F6FB5', deg: 55, name: 'Subscription', txt: '#fff' },
      { c: '#5B3317', deg: 50, name: 'Taxes', txt: '#fff' },
      { c: '#1A1B2E', deg: 45, name: 'Marketing', txt: '#fff' },
      { c: '#A9AAB0', deg: 50, name: 'Operational cost', txt: '#1A1B2E' },
      { c: '#1F9D2A', deg: 34, name: 'Rent', txt: '#fff' },
      { c: '#D9480F', deg: 126, name: 'Payroll', txt: '#5c1d05' }
    ];
    const NS = 'http://www.w3.org/2000/svg', R = 47, DESIGN_IDX = 5;
    let start = 0;
    S.forEach(function (s) { s.pct = Math.round(s.deg / 360 * 100); s.p = s.deg / 360 * 100; s.start = start; s.mid = (start / 100 * 360) + s.deg / 2; start += s.p; });

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 120 120');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<defs><mask id="dnMask" maskUnits="userSpaceOnUse" x="-20" y="-20" width="160" height="160"><circle class="dn-sweep" cx="60" cy="60" r="' + R + '" fill="none" stroke="#fff" stroke-width="90" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="0" transform="rotate(-90 60 60)"/></mask></defs><g mask="url(#dnMask)"></g>';
    const g = svg.querySelector('g'), sweep = svg.querySelector('.dn-sweep');
    const circles = S.map(function (s, i) {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('class', 'dn-s');
      c.setAttribute('cx', 60); c.setAttribute('cy', 60); c.setAttribute('r', R);
      c.setAttribute('pathLength', 100);
      c.setAttribute('stroke', s.c);
      c.setAttribute('stroke-dasharray', (s.p + 0.25) + ' ' + (100 - s.p - 0.25)); /* tiny overlap hides seams */
      c.setAttribute('stroke-dashoffset', -s.start);
      c.setAttribute('transform', 'rotate(-90 60 60)');
      c.setAttribute('tabindex', '0');
      c.setAttribute('role', 'button');
      c.setAttribute('aria-label', s.name + ' ' + s.pct + '%');
      g.appendChild(c);
      return c;
    });
    const hole = document.createElementNS(NS, 'circle');
    hole.setAttribute('class', 'dn-center'); hole.setAttribute('cx', 60); hole.setAttribute('cy', 60); hole.setAttribute('r', 33);
    svg.appendChild(hole);
    donut.insertBefore(svg, label);
    donut.classList.add('is-live');

    const rowEls = Array.prototype.slice.call(mock.querySelectorAll('.lg li'));
    let sel = -1;
    function apply() {
      mock.classList.toggle('has-sel', sel > -1);
      donut.classList.toggle('has-sel', sel > -1);
      circles.forEach(function (c, k) { c.classList.toggle('is-on', k === sel); });
      rowEls.forEach(function (li) { li.classList.toggle('is-on', Number(li.dataset.s) === sel); });
      const i = sel > -1 ? sel : DESIGN_IDX;
      label.textContent = S[i].pct + '%';
      label.style.color = sel > -1 ? S[i].txt : '';
      if (i === DESIGN_IDX) { label.style.left = ''; label.style.top = ''; } /* Figma position */
      else {
        const a = S[i].mid * Math.PI / 180, w = label.offsetWidth || 26, h = label.offsetHeight || 16;
        label.style.left = (60 + R * Math.sin(a) - w / 2) + 'px';
        label.style.top = (60 - R * Math.cos(a) - h / 2) + 'px';
      }
      dbg('[expense] selected:', sel > -1 ? S[sel].name + ' ' + S[sel].pct + '%' : 'none');
    }
    function pick(i) { sel = (i === sel) ? -1 : i; apply(); }
    circles.forEach(function (c, i) { c.addEventListener('click', function () { pick(i); }); onKey(c, function () { pick(i); }); });
    hole.addEventListener('click', function () { if (sel > -1) { sel = -1; apply(); } });
    rowEls.forEach(function (li) {
      li.setAttribute('tabindex', '0'); li.setAttribute('role', 'button');
      li.addEventListener('click', function () { pick(Number(li.dataset.s)); });
      onKey(li, function () { pick(Number(li.dataset.s)); });
    });

    /* Sweep the ring round the first time it is seen */
    if (!reduce && 'IntersectionObserver' in window) {
      sweep.setAttribute('stroke-dashoffset', 100);
      donut.classList.add('dn-arm');
      onView(donut, function () {
        requestAnimationFrame(function () {
          sweep.style.transition = 'stroke-dashoffset 1.1s cubic-bezier(.4,0,.2,1)';
          sweep.setAttribute('stroke-dashoffset', 0);
          donut.classList.add('dn-play');
        });
      }, 0.5);
    }
  })();

  /* ---------- 5. AI-powered insights (preset answers, no backend) ---------- */
  (function () {
    const mock = $('aiMock');
    if (!mock) return;
    const input = mock.querySelector('.ask-in'), send = mock.querySelector('.ask-send');
    const ans = $('aiAns'), txt = ans.querySelector('.ai-txt'), foot = ans.querySelector('.ai-foot'), x = ans.querySelector('.ai-x');
    const QA = [
      { re: /market|spend|expens|cost/i, sample: 'Why is marketing spend rising?', a: 'Marketing spend is up 12% month over month, mostly from ad subscriptions. Pausing your lowest-performing campaign would save roughly $700 a month.' },
      { re: /revenue|income|sales|growth|profit|earn/i, sample: 'How is revenue doing?', a: 'Revenue is up 12.5% this month. Inflow has beaten outflow in 5 of the last 7 months, and April is your strongest month so far.' },
      { re: /pay|invoice|due|upcoming|schedul|rent|salary|bill/i, sample: 'What payments are coming up?', a: 'You have 5 payments scheduled before 4 August, totalling $18,720. The $12,000 salary run on 1 August is the largest.' },
      { re: /cash|short|runway|balance|broke|low|run out/i, sample: 'Will I run out of cash soon?', a: 'Your balance is projected to dip below $20,000 in about 3 weeks, because the $12,000 salary run lands before your next big inflow. Moving it a few days later keeps you clear.' }
    ];
    const FALLBACK = 'I can only answer a few sample questions in this demo, such as cash shortfalls, spending trends, revenue or upcoming payments. Try one of those.';
    const ORDER = [3, 0, 1, 2];
    let run = 0, userTouched = false, nextSample = 1;

    function match(q) { return QA.find(function (item) { return item.re.test(q); }); }
    function reset() { run++; mock.classList.remove('ai-on'); input.value = ''; txt.textContent = ''; foot.hidden = true; }

    async function typeInput(str, my) {
      input.value = '';
      for (let i = 1; i <= str.length; i++) {
        if (my !== run) return false;
        input.value = str.slice(0, i);
        await sleep(36);
      }
      return true;
    }
    async function showAnswer(a, my) {
      mock.classList.add('ai-on');
      foot.hidden = true;
      txt.innerHTML = '<span class="ai-dots"><i></i><i></i><i></i></span>';
      await sleep(reduce ? 0 : 750);
      if (my !== run) return false;
      if (reduce) { txt.textContent = a; }
      else {
        for (let i = 3; i < a.length; i += 3) {
          if (my !== run) return false;
          txt.textContent = a.slice(0, i);
          await sleep(30);
        }
        txt.textContent = a;
      }
      foot.hidden = false;
      return true;
    }
    async function play(q, a, typed) {
      const my = ++run;
      if (typed) {
        if (!(await typeInput(q, my))) return 0;
        await sleep(reduce ? 0 : 350);
        if (my !== run) return 0;
      } else { input.value = ''; }
      return (await showAnswer(a, my)) ? my : 0;
    }
    async function autoplay() {
      const item = QA[ORDER[0]];
      dbg('[ai] auto demo:', item.sample);
      const my = await play(item.sample, item.a, true);
      if (!my) return;
      await sleep(6500);
      if (my === run) reset();        /* back to the Figma end state */
    }
    function sendNow() {
      userTouched = true;
      const q = input.value.trim();
      input.blur();
      if (q) {
        const item = match(q);
        dbg('[ai] asked:', q);
        play(q, item ? item.a : FALLBACK, false);
      } else {
        const item = QA[ORDER[nextSample++ % ORDER.length]];
        dbg('[ai] replay:', item.sample);
        play(item.sample, item.a, true);
      }
    }
    function takeOver() {
      if (userTouched) return;
      userTouched = true;
      reset();                         /* stop the demo so they can type their own */
    }

    send.addEventListener('pointerdown', takeOver);
    send.addEventListener('click', sendNow);
    input.addEventListener('focus', takeOver);
    input.addEventListener('pointerdown', takeOver);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendNow(); } });
    x.addEventListener('click', reset);

    if (!reduce) onView(mock, function () { if (!userTouched) autoplay(); }, 0.6);
  })();

  /* ---------- 6. Quick action controls ---------- */
  (function () {
    const rows = document.querySelectorAll('.qa');
    const DONE = ['Transaction added', 'Payment scheduled', 'Invoice created'];
    const CHK = '<svg class="qa-chk" viewBox="0 0 30 30" width="30" height="30" aria-hidden="true"><circle cx="15" cy="15" r="15" fill="#1F9D2A"/><path d="M8.5 15.5l4.2 4.2 8.8-9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    rows.forEach(function (row, i) {
      const lab = row.querySelector('span'), orig = lab.textContent;
      row.insertAdjacentHTML('beforeend', CHK);
      lab.setAttribute('aria-live', 'polite');
      function fire() {
        if (row.classList.contains('is-done')) return;
        row.classList.add('is-done');
        lab.textContent = DONE[i] || 'Done';
        dbg('[quick] confirmed:', lab.textContent);
        setTimeout(function () { row.classList.remove('is-done'); lab.textContent = orig; }, 1900);
      }
      row.addEventListener('click', fire);
      onKey(row, fire);
    });
  })();
})();

/* Signed-in visitors: the header and hero offer the dashboard instead of sign-up */
(function () {
  const CP = window.CashPro;
  if (!CP || !CP.auth || !CP.auth.current()) return;
  document.querySelectorAll('.nav-cta, .nav-cta-mobile .btn, .hero .btn:not(.btn-ghost)').forEach(function (a) {
    a.textContent = 'Go to Dashboard';
    a.href = CP.url('app/dashboard.html');
  });
  document.querySelectorAll('.nav-login, .nav-login-mobile').forEach(function (el) { el.remove(); });
})();

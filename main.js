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
    });
  }
  window.addEventListener('resize', fitMocks);
  window.addEventListener('load', fitMocks);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitMocks);
  fitMocks();
})();

/* Cash flow month pills: highlight only (the design has data for April only) */
document.querySelectorAll('.pills').forEach(function (group) {
  group.addEventListener('click', function (e) {
    const btn = e.target.closest('button');
    if (!btn) return;
    group.querySelectorAll('button').forEach(function (b) {
      const on = b === btn;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on);
    });
  });
});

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

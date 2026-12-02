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
const desktop = window.matchMedia('(min-width: 1100px)');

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

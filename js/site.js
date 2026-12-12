/* CashPro public site shell  (js/site.js)
   Builds the header and footer on every public page (pages/*.html and 404.html).
   A page needs:  <div id="site-header"></div> ... <div id="site-footer"></div>  then  <script src="js/site.js"></script>
   Add data-variant="minimal" to #site-header for the slim header used on sign-in pages.
   Needs utils.js (and auth.js, to show "Open dashboard" when someone is already signed in). */
(function (w, d) {
  'use strict';
  var CP = w.CashPro; if (!CP) return;
  var esc = CP.esc, url = CP.url;
  var signedIn = false; try { signedIn = !!(CP.auth && CP.auth.current()); } catch (e) {}

  function logo() {
    return '<a href="' + url('index.html') + '" class="logo" aria-label="Cashpro home"><img src="' + url('assets/logo-icon.png') + '" alt="" width="28" height="28"><span class="logo-text">Cash<span>pro</span></span></a>';
  }

  function header(host) {
    var minimal = host.getAttribute('data-variant') === 'minimal', h;
    if (minimal) {
      h = '<div class="site-header is-minimal"><nav class="site-nav container" aria-label="Main">' + logo() +
        '<a class="site-back" href="' + url('index.html') + '">&larr; Back to home</a></nav></div>';
    } else {
      var links = [['Product', 'index.html#product'], ['Features', 'index.html#features'], ['Pricing', 'index.html#pricing'], ['Resource', 'index.html#resource']];
      var acts = signedIn ? '<a class="btn" href="' + url('app/dashboard.html') + '">Open dashboard</a>'
        : '<a class="site-login" href="' + url('pages/login.html') + '">Log in</a><a class="btn" href="' + url('pages/signup.html') + '">Start Free Trial</a>';
      var mob = signedIn ? '<li class="only-mobile"><a class="btn" href="' + url('app/dashboard.html') + '">Open dashboard</a></li>'
        : '<li class="only-mobile"><a href="' + url('pages/login.html') + '">Log in</a></li><li class="only-mobile"><a class="btn" href="' + url('pages/signup.html') + '">Start Free Trial</a></li>';
      h = '<div class="site-header"><nav class="site-nav container" aria-label="Main">' + logo() +
        '<ul class="site-links" id="siteLinks">' + links.map(function (l) { return '<li><a href="' + url(l[1]) + '">' + esc(l[0]) + '</a></li>'; }).join('') + mob + '</ul>' +
        '<div class="site-actions">' + acts + '</div>' +
        '<button type="button" class="menu-btn" id="siteMenu" aria-label="Open menu" aria-expanded="false" aria-controls="siteLinks"><span></span><span></span><span></span></button></nav></div>';
    }
    host.innerHTML = h;
    var btn = d.getElementById('siteMenu'), list = d.getElementById('siteLinks'); if (!btn || !list) return;
    function toggle(open) { btn.classList.toggle('open', open); list.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open)); btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); }
    btn.addEventListener('click', function () { toggle(!list.classList.contains('open')); });
    list.addEventListener('click', function (e) { if (e.target.closest('a')) toggle(false); });
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && list.classList.contains('open')) { toggle(false); btn.focus(); } });
    w.addEventListener('resize', function () { if (w.innerWidth > 860 && list.classList.contains('open')) toggle(false); });
  }

  function footer(host) {
    var col = function (title, items) {
      return '<nav aria-label="' + title + '"><h2>' + title + '</h2><ul>' + items.map(function (i) { return '<li><a href="' + url(i[1]) + '">' + esc(i[0]) + '</a></li>'; }).join('') + '</ul></nav>';
    };
    host.innerHTML = '<footer class="site-footer"><div class="container"><div class="foot-row"><div class="foot-brand">' + logo() + '<p>See where your money is going, and where it is headed.</p></div>' +
      '<div class="foot-cols">' +
      col('Product', [['Overview', 'index.html#product'], ['Features', 'index.html#features'], ['Pricing', 'index.html#pricing'], ['Live demo', 'pages/demo.html']]) +
      col('Company', [['About', 'pages/about.html'], ['Integrations', 'pages/integrations.html'], ['Contact', 'pages/contact.html'], ['Privacy Policy', 'pages/privacy.html'], ['Terms', 'pages/terms.html']]) +
      '</div></div><p class="foot-copy">' + new Date().getFullYear() + ' Cashpro. All rights reserved.</p></div></footer>';
  }

  function boot() {
    var h = d.getElementById('site-header'), f = d.getElementById('site-footer');
    if (h) header(h); if (f) footer(f);
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', boot); else boot();
})(window, document);

/* Custom dropdown menus  (js/select.js)
   Replaces the phone's full-screen picker with a small menu that opens right under the field. Works for every <select> on the site,
   including ones added later (pop-up forms, team rows). The real <select> stays in the page, hidden, so values, forms, labels and
   "change" listeners in the other scripts keep working untouched. Add data-native to a select to keep the browser's own picker. */
(function (w, d) {
  'use strict';
  if (w.__csLoaded) return; w.__csLoaded = true;
  var SEL = 'select:not([multiple]):not([size]):not([data-native])', uid = 0, cur = null;
  var SelProto = w.HTMLSelectElement.prototype;

  function enhance(sel) {
    if (sel.__cs || !sel.matches(SEL) || !sel.parentNode) return;
    var t = d.createElement('button'); t.type = 'button'; t.setAttribute('aria-haspopup', 'listbox'); t.setAttribute('aria-expanded', 'false');
    sel.__cs = t; t.__sel = sel; sel.classList.add('cs-native'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
    sel.parentNode.insertBefore(t, sel);
    if (sel.id) { var lab = d.querySelector('label[for="' + sel.id.replace(/"/g, '\\"') + '"]'); if (lab) { if (!lab.id) lab.id = 'cslab' + (++uid); t.setAttribute('aria-labelledby', lab.id); } }
    t.addEventListener('click', function () { if (cur && cur.sel === sel) closeMenu(); else openMenu(sel); });
    t.addEventListener('keydown', function (e) { keys(sel, e); });
    var mo = new MutationObserver(function () { sync(sel); if (cur && cur.sel === sel) build(); });
    mo.observe(sel, { attributes: true, attributeFilter: ['class', 'disabled', 'hidden', 'style', 'aria-label', 'title'], childList: true, subtree: true, characterData: true });
    sel.__mo = mo; sync(sel);
  }
  function sync(sel) {
    var t = sel.__cs; if (!t) return;
    if (!sel.isConnected) { t.remove(); if (sel.__mo) sel.__mo.disconnect(); sel.__cs = null; return; }
    var o = sel.options[sel.selectedIndex];
    t.textContent = o ? o.text : ''; if (!t.textContent) t.innerHTML = '&nbsp;';
    t.className = sel.className.replace(/\bcs-native\b/g, '').trim() + (/\bselect\b/.test(sel.className) ? '' : ' select') + ' cs-trigger';
    t.disabled = sel.disabled; t.hidden = sel.hidden; t.style.cssText = sel.style.cssText;
    var al = sel.getAttribute('aria-label') || sel.title; if (al && !t.hasAttribute('aria-labelledby')) t.setAttribute('aria-label', al);
    if (t.hidden && cur && cur.sel === sel) closeMenu();
  }

  /* ---------- the menu ---------- */
  function openMenu(sel) {
    closeMenu(); var t = sel.__cs; if (!t || t.disabled) return;
    var m = d.createElement('div'); m.className = 'cs-menu'; m.setAttribute('role', 'listbox'); m.id = 'csm' + (++uid); m.tabIndex = -1;
    m.addEventListener('mousedown', function (e) { e.preventDefault(); });             /* keep focus on the field */
    m.addEventListener('click', function (e) { var it = e.target.closest('.cs-item'); if (it && it.getAttribute('aria-disabled') !== 'true') choose(sel, +it.getAttribute('data-i')); });
    m.addEventListener('mousemove', function (e) { var it = e.target.closest('.cs-item'); if (it && cur) setActive(+it.getAttribute('data-i'), true); });
    cur = { sel: sel, trig: t, menu: m, active: sel.selectedIndex, buf: '', bufAt: 0 };
    t.setAttribute('aria-expanded', 'true'); t.setAttribute('aria-controls', m.id);
    d.body.appendChild(m); build(); place(); scrollToActive();
  }
  function build() {
    if (!cur) return; var sel = cur.sel, m = cur.menu, h = '';
    var item = function (o) { return '<div class="cs-item' + (o.index === cur.active ? ' is-active' : '') + '" role="option" id="' + m.id + 'o' + o.index + '" data-i="' + o.index + '" aria-selected="' + (o.index === sel.selectedIndex) + '"' + (o.disabled ? ' aria-disabled="true"' : '') + '><span>' + esc(o.text) + '</span></div>'; };
    Array.prototype.forEach.call(sel.children, function (c) {
      if (c.tagName === 'OPTGROUP') { h += '<div class="cs-group" role="presentation">' + esc(c.label) + '</div>'; Array.prototype.forEach.call(c.children, function (o) { h += item(o); }); }
      else if (c.tagName === 'OPTION') h += item(c);
    });
    m.innerHTML = h; cur.trig.setAttribute('aria-activedescendant', m.id + 'o' + cur.active); place();
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function place() {
    if (!cur) return; var r = cur.trig.getBoundingClientRect(), m = cur.menu, vw = d.documentElement.clientWidth, vh = w.innerHeight, pad = 8;
    if (!r.width || r.bottom < 0 || r.top > vh) return closeMenu();
    m.style.maxHeight = ''; m.style.minWidth = Math.min(r.width, vw - 2 * pad) + 'px'; m.style.maxWidth = Math.min(360, vw - 2 * pad) + 'px';
    var mw = m.offsetWidth, left = r.left; if (left + mw > vw - pad) left = Math.max(pad, r.right - mw);
    var below = vh - r.bottom - pad, above = r.top - pad, want = Math.min(m.scrollHeight, 320), up = want > below && above > below, room = Math.max(120, Math.min(320, up ? above : below));
    m.style.maxHeight = room + 'px'; var mh = Math.min(m.scrollHeight, room);
    m.style.left = left + 'px'; m.style.top = (up ? Math.max(pad, r.top - mh - 4) : r.bottom + 4) + 'px';
  }
  function scrollToActive() { if (!cur) return; var el = cur.menu.querySelector('[data-i="' + cur.active + '"]'); if (el) cur.menu.scrollTop = Math.max(0, el.offsetTop - cur.menu.clientHeight / 2 + el.offsetHeight / 2); }
  function setActive(i, noScroll) {
    if (!cur) return; var m = cur.menu, old = m.querySelector('.is-active'), el = m.querySelector('[data-i="' + i + '"]'); if (!el) return;
    if (old) old.classList.remove('is-active'); el.classList.add('is-active'); cur.active = i; cur.trig.setAttribute('aria-activedescendant', el.id);
    if (!noScroll) { if (el.offsetTop < m.scrollTop) m.scrollTop = el.offsetTop - 4; else if (el.offsetTop + el.offsetHeight > m.scrollTop + m.clientHeight) m.scrollTop = el.offsetTop + el.offsetHeight - m.clientHeight + 4; }
  }
  function closeMenu() {
    if (!cur) return; var c = cur; cur = null; c.menu.remove(); c.trig.setAttribute('aria-expanded', 'false'); c.trig.removeAttribute('aria-controls'); c.trig.removeAttribute('aria-activedescendant');
  }
  function choose(sel, i) {
    var o = sel.options[i]; if (!o || o.disabled) return; var changed = sel.selectedIndex !== i, t = sel.__cs;
    sel.selectedIndex = i; closeMenu(); sync(sel); if (t && !t.hidden) t.focus();
    if (changed) { sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); }
  }
  function step(from, dir) { var s = cur.sel, n = s.options.length, i = from; for (var k = 0; k < n; k++) { i += dir; if (i < 0 || i >= n) return from; if (!s.options[i].disabled) return i; } return from; }
  function keys(sel, e) {
    var k = e.key, isOpen = cur && cur.sel === sel;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!isOpen) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') { e.preventDefault(); openMenu(sel); }
      else if (k.length === 1) { openMenu(sel); typeAhead(k); e.preventDefault(); }
      return;
    }
    if (k === 'ArrowDown') { e.preventDefault(); setActive(step(cur.active, 1)); }
    else if (k === 'ArrowUp') { e.preventDefault(); setActive(step(cur.active, -1)); }
    else if (k === 'Home') { e.preventDefault(); setActive(step(-1, 1)); }
    else if (k === 'End') { e.preventDefault(); setActive(step(sel.options.length, -1)); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); if (k === ' ' && cur.buf) typeAhead(' '); else choose(sel, cur.active); }
    else if (k === 'Escape') { e.preventDefault(); closeMenu(); }
    else if (k === 'Tab') closeMenu();
    else if (k.length === 1) { e.preventDefault(); typeAhead(k); }
  }
  function typeAhead(ch) {
    var now = Date.now(); cur.buf = (now - cur.bufAt > 700 ? '' : cur.buf) + ch.toLowerCase(); cur.bufAt = now;
    var o = cur.sel.options, n = o.length, from = cur.buf.length === 1 ? cur.active + 1 : cur.active;
    for (var k = 0; k < n; k++) { var i = (from + k) % n; if (!o[i].disabled && o[i].text.trim().toLowerCase().indexOf(cur.buf) === 0) { setActive(i); return; } }
  }

  /* ---------- keep the real <select> and the custom one in step ---------- */
  ['value', 'selectedIndex'].forEach(function (k) {
    var desc = Object.getOwnPropertyDescriptor(SelProto, k); if (!desc || !desc.set) return;
    Object.defineProperty(SelProto, k, { configurable: true, enumerable: desc.enumerable, get: desc.get, set: function (v) { desc.set.call(this, v); if (this.__cs) sync(this); } });
  });
  SelProto.focus = function (o) { if (this.__cs && !this.__cs.hidden) return this.__cs.focus(o); return w.HTMLElement.prototype.focus.call(this, o); };
  d.addEventListener('change', function (e) { if (e.target && e.target.__cs) sync(e.target); }, true);
  d.addEventListener('reset', function () { setTimeout(function () { d.querySelectorAll('select.cs-native').forEach(sync); }, 0); }, true);
  d.addEventListener('click', function (e) {                                           /* tapping a label opens its menu */
    var l = e.target.closest && e.target.closest('label[for]'); if (!l) return;
    var s = d.getElementById(l.htmlFor); if (s && s.__cs && !s.__cs.hidden && !e.target.closest('a, button, input')) { e.preventDefault(); s.__cs.focus(); }
  });
  d.addEventListener('pointerdown', function (e) { if (cur && !cur.menu.contains(e.target) && !cur.trig.contains(e.target)) closeMenu(); }, true);
  w.addEventListener('scroll', function (e) { if (cur && !(e.target.nodeType === 1 && cur.menu.contains(e.target))) place(); }, true);
  w.addEventListener('resize', function () { place(); });
  w.addEventListener('blur', closeMenu);
  w.addEventListener('pagehide', closeMenu);

  function scan(root) {
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    if (root.matches && root.matches(SEL)) enhance(root);
    if (root.querySelectorAll) root.querySelectorAll(SEL).forEach(enhance);
  }
  function start() {
    scan(d);
    new MutationObserver(function (list) { list.forEach(function (r) { r.addedNodes.forEach(scan); }); }).observe(d.documentElement, { childList: true, subtree: true });
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', start); else start();
})(window, document);

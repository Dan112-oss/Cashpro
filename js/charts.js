/* CashPro charts  (js/charts.js)
   Small SVG charts that redraw to fit their box. Bars and donut, with tooltips, keyboard focus and screen-reader labels.
     CashPro.charts.bars(el, { labels, series:[{name,color,values}], highlight:index, title })
     CashPro.charts.donut(el, items:[{label,value,color}], { center:{value,label}, legend: ulElement }) */
(function (w, d) {
  'use strict';
  var CP = w.CashPro; if (!CP) return;
  var NS = 'http://www.w3.org/2000/svg', M = function (v, o) { return CP.fmt.money(v, o); };
  function nice(raw) { var p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), c = [1, 2, 2.5, 5, 10]; for (var i = 0; i < c.length; i++) if (c[i] * p >= raw) return c[i] * p; return 10 * p; }
  function el(tag, attrs, parent) { var e = d.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }

  function bars(box, cfg) {
    var tip, last = 0;
    function draw() {
      var W = box.clientWidth; if (!W) return; last = W;
      var H = cfg.height || 240, m = { l: 48, r: 6, t: 8, b: 30 }, iw = W - m.l - m.r, ih = H - m.t - m.b, S = cfg.series.length, n = cfg.labels.length;
      var max = 1; cfg.series.forEach(function (s) { s.values.forEach(function (v) { if (v > max) max = v; }); });
      var step = nice(max / 4), top = Math.ceil(max / step) * step;
      box.innerHTML = ''; box.classList.remove('has-hover');
      var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'group', 'aria-label': cfg.title || 'Chart' }, box);
      for (var v = 0; v <= top + 0.001; v += step) {
        var y = m.t + ih - ih * v / top;
        el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: 'grid' }, svg);
        var t = el('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end' }, svg); t.textContent = v === 0 ? '0' : M(v, { compact: true });
      }
      var gw = iw / n, bw = Math.max(6, Math.min(28, gw * 0.3)), gap = 4;
      cfg.labels.forEach(function (lab, i) {
        var cx = m.l + gw * (i + 0.5), g = el('g', {}, svg), tall = 0, x0 = cx - (S * bw + (S - 1) * gap) / 2;
        cfg.series.forEach(function (s, j) {
          var val = s.values[i], h = ih * val / top; tall = Math.max(tall, h);
          if (h > 0) el('rect', { x: x0 + j * (bw + gap), y: m.t + ih - h, width: bw, height: Math.max(h, 1), rx: Math.min(4, bw / 2), fill: s.color, class: 'bar', 'data-i': i }, g);
        });
        var tx = el('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, svg); tx.textContent = lab;
        if (cfg.highlight === i) tx.setAttribute('style', 'fill:#fff;font-weight:600');
        var label = lab + ': ' + cfg.series.map(function (s) { return s.name + ' ' + M(s.values[i]); }).join(', ');
        var hit = el('rect', { x: m.l + gw * i, y: m.t, width: gw, height: ih + 6, fill: 'transparent', tabindex: 0, role: 'img', 'aria-label': label, style: 'outline:none;cursor:default' }, svg);
        var show = function () {
          if (!tip) { tip = d.createElement('div'); tip.className = 'chart-tip'; box.appendChild(tip); }
          tip.innerHTML = '<b>' + CP.esc(cfg.tipTitle ? cfg.tipTitle(i) : lab) + '</b>' + cfg.series.map(function (s) { return '<div><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px;background:' + s.color + '"></i>' + CP.esc(s.name) + '</span><span>' + M(s.values[i]) + '</span></div>'; }).join('');
          tip.style.display = 'block'; var tw = tip.offsetWidth, lx = Math.min(Math.max(cx, tw / 2), W - tw / 2); tip.style.left = lx + 'px'; tip.style.top = Math.max(m.t + ih - tall - 8, tip.offsetHeight + 4) + 'px';
          box.classList.add('has-hover'); CP.$$('.bar', svg).forEach(function (b) { b.classList.toggle('is-hover', +b.getAttribute('data-i') === i); });
        };
        var hide = function () { if (tip) tip.style.display = 'none'; box.classList.remove('has-hover'); };
        hit.addEventListener('pointerenter', show); hit.addEventListener('pointerleave', hide); hit.addEventListener('focus', show); hit.addEventListener('blur', hide);
      });
      tip = null;
    }
    draw();
    var ro = null;
    if ('ResizeObserver' in w) { ro = new ResizeObserver(function () { if (Math.abs(box.clientWidth - last) > 1) draw(); }); ro.observe(box); } else w.addEventListener('resize', CP.debounce(draw, 150));
    return { redraw: draw, destroy: function () { if (ro) ro.disconnect(); } };
  }

  function donut(box, items, cfg) {
    cfg = cfg || {}; var total = items.reduce(function (a, i) { return a + i.value; }, 0), R = 56, SW = 22;
    box.classList.add('donut'); box.innerHTML = '';
    var svg = el('svg', { viewBox: '0 0 150 150', role: 'img', 'aria-label': 'Spending by category: ' + items.filter(function (i) { return i.value > 0; }).map(function (i) { return i.label + ' ' + Math.round(i.value / (total || 1) * 100) + '%'; }).join(', ') }, box);
    var circles = [];
    if (!total) el('circle', { cx: 75, cy: 75, r: R, fill: 'none', stroke: 'rgba(255,255,255,.1)', 'stroke-width': SW }, svg);
    else { var start = 0; items.forEach(function (it, i) {
      var p = it.value / total * 100; if (p <= 0) { circles.push(null); return; }
      var c = el('circle', { cx: 75, cy: 75, r: R, fill: 'none', stroke: it.color, 'stroke-width': SW, pathLength: 100, 'stroke-dasharray': (p + 0.3) + ' ' + (100 - p - 0.3), 'stroke-dashoffset': -start, transform: 'rotate(-90 75 75)', 'data-i': i }, svg);
      circles.push(c); start += p; }); }
    if (cfg.center) { var ct = d.createElement('div'); ct.className = 'center'; ct.innerHTML = '<b>' + CP.esc(cfg.center.value) + '</b><span>' + CP.esc(cfg.center.label) + '</span>'; box.appendChild(ct); }
    function hl(i) {
      box.classList.toggle('has-hover', i != null); circles.forEach(function (c, k) { if (c) c.classList.toggle('is-hover', k === i); });
      if (cfg.legend) CP.$$('li', cfg.legend).forEach(function (li) { li.classList.toggle('is-hover', +li.getAttribute('data-i') === i); });
    }
    circles.forEach(function (c, i) { if (!c) return; c.addEventListener('pointerenter', function () { hl(i); }); c.addEventListener('pointerleave', function () { hl(null); }); });
    if (cfg.legend) CP.$$('li', cfg.legend).forEach(function (li) { var i = +li.getAttribute('data-i'); li.addEventListener('pointerenter', function () { hl(i); }); li.addEventListener('pointerleave', function () { hl(null); }); });
    return { highlight: hl };
  }
  CP.charts = { bars: bars, donut: donut };
  /* ----- smooth lines / area with a selectable point (monotone cubic, so curves never overshoot) ----- */
  function smooth(p) {
    var n = p.length; if (n < 2) return n ? 'M' + p[0][0] + ' ' + p[0][1] : '';
    var dx = [], s = [], m = [], i;
    for (i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; s[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
    m[0] = s[0]; m[n - 1] = s[n - 2];
    for (i = 1; i < n - 1; i++) m[i] = s[i - 1] * s[i] <= 0 ? 0 : (s[i - 1] + s[i]) / 2;
    for (i = 0; i < n - 1; i++) {
      if (s[i] === 0) { m[i] = m[i + 1] = 0; continue; }
      var a = m[i] / s[i], b = m[i + 1] / s[i], h = a * a + b * b;
      if (h > 9) { var t = 3 / Math.sqrt(h); m[i] = t * a * s[i]; m[i + 1] = t * b * s[i]; }
    }
    var dstr = 'M' + p[0][0] + ' ' + p[0][1];
    for (i = 0; i < n - 1; i++) dstr += ' C' + (p[i][0] + dx[i] / 3) + ' ' + (p[i][1] + m[i] * dx[i] / 3) + ' ' + (p[i + 1][0] - dx[i] / 3) + ' ' + (p[i + 1][1] - m[i + 1] * dx[i] / 3) + ' ' + p[i + 1][0] + ' ' + p[i + 1][1];
    return dstr;
  }
  var gid = 0;
  /* trend(el, { labels, series:[{name,color,values (null = no data)}], fill:bool, selected, onSelect(i), tip(i)->html, title, height, floor:'zero'|'min' }) */
  function trend(box, cfg) {
    var sel = cfg.selected == null ? cfg.labels.length - 1 : cfg.selected, last = 0, tip, id = 'tg' + (++gid), geo = null;
    function draw() {
      var W = box.clientWidth; if (!W) return; last = W;
      var H = cfg.height || 200, m = { l: 6, r: 6, t: 14, b: 8 }, iw = W - m.l - m.r, ih = H - m.t - m.b, n = cfg.labels.length;
      var all = []; cfg.series.forEach(function (s) { s.values.forEach(function (v) { if (v != null) all.push(v); }); });
      var hi = Math.max.apply(null, all.concat([1])), lo = cfg.floor === 'min' ? Math.min.apply(null, all) : 0;
      if (cfg.floor === 'min') { var span = (hi - lo) || 1; lo -= span * 0.25; hi += span * 0.12; } else hi *= 1.18;
      var X = function (i) { return m.l + (n === 1 ? iw / 2 : iw * i / (n - 1)); }, Y = function (v) { return m.t + ih - ih * (v - lo) / (hi - lo); };
      box.innerHTML = ''; tip = null;
      var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': (cfg.title || 'Chart') + '. Use the buttons below to choose a point.' }, box);
      var defs = el('defs', {}, svg);
      for (var g = 0; g <= 4; g++) { var gy = m.t + ih * g / 4; el('line', { x1: m.l, x2: W - m.r, y1: gy, y2: gy, class: 'grid', 'stroke-dasharray': '2 5' }, svg); }
      cfg.series.forEach(function (s, si) {
        var segs = [], cur = [];
        s.values.forEach(function (v, i) { if (v == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push([X(i), Y(v)]); }); if (cur.length) segs.push(cur);
        if (cfg.fill) {
          var lg = el('linearGradient', { id: id + si, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
          el('stop', { offset: '0%', 'stop-color': s.color, 'stop-opacity': 0.95 }, lg); el('stop', { offset: '100%', 'stop-color': s.color, 'stop-opacity': 0.25 }, lg);
          segs.forEach(function (sg) { if (sg.length > 1) el('path', { d: smooth(sg) + ' L' + sg[sg.length - 1][0] + ' ' + (m.t + ih) + ' L' + sg[0][0] + ' ' + (m.t + ih) + ' Z', fill: 'url(#' + id + si + ')' }, svg); });
        }
        segs.forEach(function (sg) { el('path', { d: smooth(sg), fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linecap': 'round' }, svg); });
      });
      var mk = el('g', {}, svg);
      geo = { X: X, Y: Y, m: m, ih: ih, W: W, mk: mk };
      mark();
      var hit = el('rect', { x: 0, y: 0, width: W, height: H, fill: 'transparent', style: 'touch-action:pan-y;cursor:pointer' }, svg), down = false;
      var pick = function (e) { var r = svg.getBoundingClientRect(), x = e.clientX - r.left, i = n === 1 ? 0 : Math.round((x - m.l) / (iw / (n - 1))); api.select(Math.max(0, Math.min(n - 1, i)), true); };
      hit.addEventListener('pointerdown', function (e) { down = true; pick(e); });
      hit.addEventListener('pointermove', function (e) { if (down || e.pointerType === 'mouse') pick(e); });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) { hit.addEventListener(t, function () { down = false; }); });
    }
    function mark() {
      if (!geo) return; var g = geo.mk; g.innerHTML = '';
      var x = geo.X(sel); el('line', { x1: x, x2: x, y1: geo.m.t, y2: geo.m.t + geo.ih, stroke: 'rgba(255,255,255,.35)', 'stroke-dasharray': '3 4' }, g);
      var top = 1e9;
      cfg.series.forEach(function (s) { var v = s.values[sel]; if (v == null) return; var y = geo.Y(v); top = Math.min(top, y); el('circle', { cx: x, cy: y, r: 4.5, fill: '#0b0b18', stroke: s.color, 'stroke-width': 2 }, g); });
      if (!tip) { tip = d.createElement('div'); tip.className = 'chart-tip'; box.appendChild(tip); }
      tip.innerHTML = cfg.tip(sel); var tw = tip.offsetWidth;
      tip.style.left = Math.min(Math.max(x, tw / 2 + 2), geo.W - tw / 2 - 2) + 'px'; tip.style.top = Math.max(top - 12, tip.offsetHeight + 2) + 'px';
    }
    var api = { select: function (i, fromChart) { sel = i; mark(); if (cfg.onSelect) cfg.onSelect(i, !!fromChart); }, redraw: draw, get selected() { return sel; } };
    draw();
    var ro = null; if ('ResizeObserver' in w) { ro = new ResizeObserver(function () { if (Math.abs(box.clientWidth - last) > 1) draw(); }); ro.observe(box); }
    api.destroy = function () { if (ro) ro.disconnect(); };
    return api;
  }
  function spark(box, values, color) {
    var W = box.clientWidth || 140, H = box.clientHeight || 56, hi = Math.max.apply(null, values.concat([1])), lo = Math.min.apply(null, values.concat([0]));
    var pts = values.map(function (v, i) { return [2 + (W - 4) * i / Math.max(values.length - 1, 1), H - 4 - (H - 10) * (v - lo) / ((hi - lo) || 1)]; });
    box.innerHTML = ''; var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, 'aria-hidden': 'true' }, box);
    el('path', { d: smooth(pts), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round' }, svg);
  }
  CP.charts.trend = trend; CP.charts.spark = spark;
  /* stacked(el, { labels, series:[{name,color,values}], title, tipTitle(i) }) - one bar per label, series stacked bottom to top */
  function stacked(box, cfg) {
    var tip, last = 0;
    function draw() {
      var W = box.clientWidth; if (!W) return; last = W;
      var H = cfg.height || 240, m = { l: 48, r: 6, t: 8, b: 30 }, iw = W - m.l - m.r, ih = H - m.t - m.b, n = cfg.labels.length, max = 1, tot = [];
      cfg.labels.forEach(function (l, i) { var t = 0; cfg.series.forEach(function (s) { t += s.values[i]; }); tot.push(t); if (t > max) max = t; });
      var step = nice(max / 4), top = Math.ceil(max / step) * step;
      box.innerHTML = ''; box.classList.remove('has-hover');
      var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'group', 'aria-label': cfg.title || 'Chart' }, box);
      for (var v = 0; v <= top + 0.001; v += step) { var y = m.t + ih - ih * v / top; el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: 'grid' }, svg); var t = el('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end' }, svg); t.textContent = v === 0 ? '0' : M(v, { compact: true }); }
      var gw = iw / n, bw = Math.max(10, Math.min(46, gw * 0.55));
      cfg.labels.forEach(function (lab, i) {
        var cx = m.l + gw * (i + 0.5), acc = 0, g = el('g', {}, svg);
        cfg.series.forEach(function (s) { var h = ih * s.values[i] / top; if (h <= 0) return; el('rect', { x: cx - bw / 2, y: m.t + ih - acc - h, width: bw, height: Math.max(h - 1, 1), fill: s.color, class: 'bar', 'data-i': i }, g); acc += h; });
        var tx = el('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, svg); tx.textContent = lab;
        var hit = el('rect', { x: m.l + gw * i, y: m.t, width: gw, height: ih + 6, fill: 'transparent', tabindex: 0, role: 'img', 'aria-label': lab + ': total ' + M(tot[i]) + '. ' + cfg.series.filter(function (s) { return s.values[i] > 0; }).map(function (s) { return s.name + ' ' + M(s.values[i]); }).join(', '), style: 'outline:none' }, svg);
        var show = function () {
          if (!tip) { tip = d.createElement('div'); tip.className = 'chart-tip'; box.appendChild(tip); }
          tip.innerHTML = '<b>' + CP.esc(cfg.tipTitle ? cfg.tipTitle(i) : lab) + '</b>' + cfg.series.filter(function (s) { return s.values[i] > 0; }).reverse().map(function (s) { return '<div><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px;background:' + s.color + '"></i>' + CP.esc(s.name) + '</span><span>' + M(s.values[i]) + '</span></div>'; }).join('') + '<div class="tip-net"><span>Total</span><span>' + M(tot[i]) + '</span></div>';
          tip.style.display = 'block'; var tw = tip.offsetWidth; tip.style.left = Math.min(Math.max(cx, tw / 2), W - tw / 2) + 'px'; tip.style.top = Math.max(m.t + ih - ih * tot[i] / top - 8, tip.offsetHeight + 4) + 'px';
          box.classList.add('has-hover'); CP.$$('.bar', svg).forEach(function (b) { b.classList.toggle('is-hover', +b.getAttribute('data-i') === i); });
        };
        var hide = function () { if (tip) tip.style.display = 'none'; box.classList.remove('has-hover'); };
        hit.addEventListener('pointerenter', show); hit.addEventListener('pointerleave', hide); hit.addEventListener('focus', show); hit.addEventListener('blur', hide);
      });
      tip = null;
    }
    draw();
    var ro = null; if ('ResizeObserver' in w) { ro = new ResizeObserver(function () { if (Math.abs(box.clientWidth - last) > 1) draw(); }); ro.observe(box); }
    return { redraw: draw, destroy: function () { if (ro) ro.disconnect(); } };
  }
  CP.charts.stacked = stacked;


})(window, document);

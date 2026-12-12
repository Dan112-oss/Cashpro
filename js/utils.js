/* CashPro shared helpers  (js/utils.js)
   Plain script, no modules, so every page also works when opened straight from disk.
   Everything hangs off window.CashPro.
   Load order on every page: utils.js, data.js, auth.js, api.js, then the page's own script. */
(function (w, d) {
  'use strict';
  var CP = w.CashPro = w.CashPro || {};

  /* ---------- site root (the folder that holds index.html), from this script's own URL ---------- */
  var src = d.currentScript && d.currentScript.src;
  CP.root = src ? src.replace(/js\/utils\.js(\?.*)?$/, '') : '';
  CP.url = function (p) { return CP.root + String(p).replace(/^\//, ''); };
  CP.params = function () { return new URLSearchParams(w.location.search); };

  CP.$ = function (s, r) { return (r || d).querySelector(s); };
  CP.$$ = function (s, r) { return Array.prototype.slice.call((r || d).querySelectorAll(s)); };
  CP.sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  CP.uid = function (p) { return (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  CP.esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  CP.debounce = function (fn, ms) {
    var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); };
  };
  /* Event delegation: CP.on(listEl, 'click', '.row-btn', function (e, btn) {...}) */
  CP.on = function (root, type, sel, fn) {
    root.addEventListener(type, function (e) {
      var t = e.target && e.target.closest ? e.target.closest(sel) : null;
      if (t && root.contains(t)) fn.call(t, e, t);
    });
  };

  /* Errors thrown by the data layer. code: validation | unauthorized | forbidden | plan | not_found |
     locked | invalid | conflict | trial_expired | approval_required.  fields: { inputName: 'message' } */
  CP.ApiError = function (code, message, extra) {
    var e = new Error(message); e.name = 'ApiError'; e.code = code;
    if (extra) for (var k in extra) e[k] = extra[k];
    return e;
  };

  /* ---------- dates: everything is a local 'YYYY-MM-DD' string ---------- */
  var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  CP.MONTHS = MONTHS;
  var D = CP.date = {
    iso: function (dt) { return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()); },
    parse: function (s) { var p = String(s).slice(0, 10).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); },
    valid: function (s) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
      var x = D.parse(s); return !isNaN(x) && D.iso(x) === s;
    },
    today: function () { return D.iso(new Date()); },
    addDays: function (s, n) { var x = D.parse(s); x.setDate(x.getDate() + n); return D.iso(x); },
    addMonths: function (s, n) {
      var x = D.parse(s), day = x.getDate();
      x.setDate(1); x.setMonth(x.getMonth() + n);
      x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()));
      return D.iso(x);
    },
    diffDays: function (a, b) { return Math.round((D.parse(b) - D.parse(a)) / 864e5); },
    monthKey: function (s) { return String(s).slice(0, 7); },
    addMonthKey: function (key, n) { return D.monthKey(D.addMonths(key + '-01', n)); },
    startOfMonth: function (s) { return String(s).slice(0, 8) + '01'; },
    endOfMonth: function (s) { var x = D.parse(s); return D.iso(new Date(x.getFullYear(), x.getMonth() + 1, 0)); },
    daysInMonth: function (key) { var p = key.split('-').map(Number); return new Date(p[0], p[1], 0).getDate(); },
    /* style: long '22 July 2026' | short '22 Jul 2026' | dayMonth '22 Jul' | month 'July 2026' | monthShort 'Jul' */
    format: function (s, style) {
      if (!s) return '';
      var x = D.parse(s), m = MONTHS[x.getMonth()];
      switch (style || 'short') {
        case 'long': return x.getDate() + ' ' + m + ' ' + x.getFullYear();
        case 'dayMonth': return x.getDate() + ' ' + m.slice(0, 3);
        case 'month': return m + ' ' + x.getFullYear();
        case 'monthShort': return m.slice(0, 3);
        default: return x.getDate() + ' ' + m.slice(0, 3) + ' ' + x.getFullYear();
      }
    },
    relative: function (s) {
      var n = D.diffDays(D.today(), s);
      if (n === 0) return 'today'; if (n === 1) return 'tomorrow'; if (n === -1) return 'yesterday';
      return n > 0 ? 'in ' + n + ' days' : Math.abs(n) + ' days ago';
    }
  };

  /* ---------- number formatting ---------- */
  var nfCache = {};
  function nf(cur, opt) {
    var k = cur + JSON.stringify(opt);
    return nfCache[k] || (nfCache[k] = new Intl.NumberFormat('en-US', Object.assign({ style: 'currency', currency: cur }, opt)));
  }
  CP.currency = 'USD';
  CP.fmt = {
    /* money(1400) '$1,400' | money(1400.5) '$1,400.50' | money(-50) '−$50' | {signed:true} '+$50' | {compact:true} '$236K' */
    money: function (n, o) {
      o = o || {}; n = Number(n) || 0;
      var cur = o.currency || CP.currency || 'USD', a = Math.abs(n), s;
      if (o.compact) s = nf(cur, { notation: 'compact', maximumFractionDigits: 1 }).format(a);
      else {
        var cents = Math.round(a * 100) % 100 !== 0;
        var frac = o.decimals != null ? o.decimals : (cents ? 2 : 0);
        s = nf(cur, { minimumFractionDigits: frac, maximumFractionDigits: frac }).format(a);
      }
      if (n < 0 && Math.round(a * 100) > 0) return '\u2212' + s;
      return o.signed && n > 0 ? '+' + s : s;
    },
    pct: function (n, o) {
      o = o || {}; n = Number(n) || 0;
      var s = (Math.round(Math.abs(n) * 10) / 10).toString() + '%';
      if (n < 0 && Math.round(Math.abs(n) * 10) > 0) return '\u2212' + s;
      return o.signed && n > 0 ? '+' + s : s;
    },
    num: function (n) { return (Number(n) || 0).toLocaleString('en-US'); }
  };

  /* ---------- validation ---------- */
  CP.validate = {
    email: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim()) && String(v).length <= 120; },
    /* Rules: at least 8 characters, one letter, one number */
    password: function (v) {
      v = String(v || ''); var issues = [];
      if (v.length < 8) issues.push('at least 8 characters');
      if (!/[A-Za-z]/.test(v)) issues.push('a letter');
      if (!/\d/.test(v)) issues.push('a number');
      return { ok: issues.length === 0, issues: issues };
    },
    /* 0 to 4, for a strength meter */
    /* 'Password needs at least 8 characters and a number', or '' when it is fine */
    passwordMessage: function (v) {
      var p = CP.validate.password(v); if (p.ok) return '';
      var i = p.issues; return 'Password needs ' + (i.length > 1 ? i.slice(0, -1).join(', ') + ' and ' + i[i.length - 1] : i[0]);
    },
    strength: function (v) {
      v = String(v || ''); var s = 0;
      if (v.length >= 8) s++; if (v.length >= 12) s++;
      if (/[a-z]/.test(v) && /[A-Z]/.test(v)) s++;
      if (/\d/.test(v) && /[^A-Za-z0-9]/.test(v)) s++;
      return s;
    }
  };

  /* ---------- forms ---------- */
  var F = CP.form = {
    setError: function (input, msg) {
      if (!input) return;
      var id = input.id || (input.id = CP.uid('f')), errId = id + '-err';
      var el = d.getElementById(errId);
      var desc = (input.getAttribute('aria-describedby') || '').split(' ').filter(function (x) { return x && x !== errId; });
      if (!msg) {
        if (el) el.remove();
        input.classList.remove('is-invalid'); input.removeAttribute('aria-invalid');
      } else {
        if (!el) {
          el = d.createElement('p'); el.id = errId; el.className = 'field-error'; el.setAttribute('role', 'alert');
          var host = input.closest('.field') || input.parentNode; host.appendChild(el);
        }
        el.textContent = msg; desc.push(errId);
        input.classList.add('is-invalid'); input.setAttribute('aria-invalid', 'true');
      }
      if (desc.length) input.setAttribute('aria-describedby', desc.join(' ')); else input.removeAttribute('aria-describedby');
    },
    clearErrors: function (form) {
      CP.$$('.is-invalid', form).forEach(function (i) { F.setError(i, ''); });
      CP.$$('.form-alert', form).forEach(function (a) { a.remove(); });
    },
    /* Show server/validation errors: errors = { fieldName: 'message' } */
    showErrors: function (form, errors) {
      var first = null;
      Object.keys(errors || {}).forEach(function (name) {
        var input = form.elements[name];
        if (input && input.nodeType === 1) { F.setError(input, errors[name]); first = first || input; }
        else if (input && input.length) { F.setError(input[0], errors[name]); first = first || input[0]; }
      });
      if (first) first.focus();
      return first;
    },
    /* Banner at the top of a form for errors that are not about one field */
    alert: function (form, msg, kind) {
      CP.$$('.form-alert', form).forEach(function (a) { a.remove(); });
      var el = d.createElement('div');
      el.className = 'alert alert-' + (kind || 'error') + ' form-alert'; el.setAttribute('role', kind === 'success' ? 'status' : 'alert');
      el.textContent = msg; form.insertBefore(el, form.firstChild);
      return el;
    },
    values: function (form) {
      var out = {};
      Array.prototype.forEach.call(form.elements, function (el) {
        if (!el.name || el.disabled) return;
        if (el.type === 'checkbox') out[el.name] = el.checked;
        else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; else if (!(el.name in out)) out[el.name] = ''; }
        else out[el.name] = typeof el.value === 'string' ? el.value.trim() : el.value;
      });
      return out;
    },
    /* rules: { email: {required:true, email:true}, password: {required:true, password:true},
                confirm: {match:'password'}, name: {required:true, min:2, max:60} } */
    validate: function (form, rules) {
      var vals = F.values(form), errors = {};
      Object.keys(rules).forEach(function (name) {
        var r = rules[name], input = form.elements[name], v = vals[name];
        var label = (input && (input.dataset.label || (input.labels && input.labels[0] && input.labels[0].textContent.replace(/\*/g, '').trim()))) || name;
        var empty = v === '' || v == null || v === false;
        if (r.required && empty) { errors[name] = r.requiredMsg || (r.checkbox ? 'Please accept to continue' : label + ' is required'); return; }
        if (empty) return;
        if (r.min && String(v).length < r.min) errors[name] = label + ' must be at least ' + r.min + ' characters';
        else if (r.max && String(v).length > r.max) errors[name] = label + ' must be ' + r.max + ' characters or fewer';
        else if (r.email && !CP.validate.email(v)) errors[name] = 'Enter a valid email address';
        else if (r.password) { var pm = CP.validate.passwordMessage(v); if (pm) errors[name] = pm; }
        else if (r.match && v !== vals[r.match]) errors[name] = 'Does not match';
        else if (r.fn) { var m = r.fn(v, vals); if (m) errors[name] = m; }
      });
      F.clearErrors(form);
      F.showErrors(form, errors);
      return { ok: Object.keys(errors).length === 0, errors: errors, values: vals };
    },
    busy: function (btn, on, text) {
      if (!btn) return;
      if (on) { btn.dataset.label = btn.textContent; btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = text || 'Please wait\u2026'; }
      else { btn.disabled = false; btn.removeAttribute('aria-busy'); if (btn.dataset.label) btn.textContent = btn.dataset.label; }
    }
  };
  /* Show/hide password: <button type="button" data-pw-toggle aria-controls="password">Show</button> */
  d.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-pw-toggle]'); if (!b) return;
    var input = d.getElementById(b.getAttribute('aria-controls')); if (!input) return;
    var show = input.type === 'password'; input.type = show ? 'text' : 'password';
    b.textContent = show ? 'Hide' : 'Show'; b.setAttribute('aria-pressed', String(show));
  });

  /* ---------- toasts ---------- */
  CP.toast = function (msg, o) {
    o = o || {};
    var box = d.getElementById('cp-toasts');
    if (!box) {
      box = d.createElement('div'); box.id = 'cp-toasts'; box.className = 'toasts';
      box.setAttribute('aria-live', 'polite'); box.setAttribute('aria-atomic', 'false'); d.body.appendChild(box);
    }
    var t = d.createElement('div'); t.className = 'toast toast-' + (o.type || 'info'); t.textContent = msg;
    box.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('is-in'); });
    var close = function () { t.classList.remove('is-in'); setTimeout(function () { t.remove(); }, 250); };
    setTimeout(close, o.ms || 3500);
    return close;
  };

  /* ---------- modal ----------
     CP.modal.open({ title, body: html string | Node, actions: [{label, kind:'primary'|'ghost'|'danger', value, keepOpen}],
                     size:'sm'|'md', dismissible:true })  ->  { el, body, close(value), closed: Promise<value> } */
  var FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  CP.modal = {
    open: function (o) {
      o = o || {};
      var prev = d.activeElement, resolve, closed = new Promise(function (r) { resolve = r; });
      var wrap = d.createElement('div'); wrap.className = 'modal-backdrop';
      var tid = CP.uid('mt');
      wrap.innerHTML =
        '<div class="modal modal-' + (o.size || 'md') + '" role="dialog" aria-modal="true" aria-labelledby="' + tid + '">' +
        '<div class="modal-head"><h2 id="' + tid + '">' + CP.esc(o.title || '') + '</h2>' +
        (o.dismissible === false ? '' : '<button type="button" class="modal-x" aria-label="Close">&times;</button>') + '</div>' +
        '<div class="modal-body"></div><div class="modal-foot"></div></div>';
      var box = wrap.firstChild, body = box.querySelector('.modal-body'), foot = box.querySelector('.modal-foot');
      if (o.body && o.body.nodeType) body.appendChild(o.body); else body.innerHTML = o.body || '';
      (o.actions || []).forEach(function (a) {
        var b = d.createElement('button'); b.type = 'button';
        b.className = 'btn btn-sm' + (a.kind === 'ghost' ? ' btn-ghost' : a.kind === 'danger' ? ' btn-danger' : '');
        b.textContent = a.label;
        b.addEventListener('click', function () { if (a.keepOpen) { if (a.onClick) a.onClick(api); } else api.close(a.value); });
        foot.appendChild(b);
      });
      if (!foot.firstChild) foot.remove();
      var done = false;
      var api = {
        el: box, body: body, closed: closed,
        close: function (v) {
          if (done) return; done = true;
          d.removeEventListener('keydown', onKey, true); wrap.remove();
          if (!d.querySelector('.modal-backdrop')) d.body.classList.remove('modal-open');
          if (prev && prev.focus) try { prev.focus(); } catch (e) {}
          resolve(v);
        }
      };
      function onKey(e) {
        if (e.key === 'Escape' && o.dismissible !== false) { e.stopPropagation(); api.close(undefined); return; }
        if (e.key !== 'Tab') return;
        var f = CP.$$(FOCUSABLE, box).filter(function (x) { return x.offsetParent !== null; });
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && d.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && d.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      d.addEventListener('keydown', onKey, true);
      wrap.addEventListener('mousedown', function (e) { if (e.target === wrap && o.dismissible !== false) api.close(undefined); });
      var x = box.querySelector('.modal-x'); if (x) x.addEventListener('click', function () { api.close(undefined); });
      d.body.appendChild(wrap); d.body.classList.add('modal-open');
      var auto = box.querySelector('[autofocus]') || box.querySelector('input,select,textarea') || foot && foot.querySelector('.btn:last-child') || x;
      if (auto) auto.focus();
      return api;
    }
  };
  /* CP.confirm({title, message, confirmText, cancelText, danger}) -> Promise<boolean> */
  CP.confirm = function (o) {
    o = o || {};
    return CP.modal.open({
      title: o.title || 'Are you sure?', size: 'sm',
      body: '<p>' + CP.esc(o.message || '') + '</p>',
      actions: [{ label: o.cancelText || 'Cancel', kind: 'ghost', value: false },
                { label: o.confirmText || 'Confirm', kind: o.danger ? 'danger' : 'primary', value: true }]
    }).closed.then(function (v) { return v === true; });
  };

  /* ---------- CSV download (cells that start with = + - @ are neutralised so Excel cannot run them) ---------- */
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  CP.csvText = function (rows) { return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'); };
  CP.csv = function (filename, rows) {
    var url = URL.createObjectURL(new Blob(['\uFEFF' + CP.csvText(rows)], { type: 'text/csv;charset=utf-8' }));
    var a = d.createElement('a'); a.href = url; a.download = filename; d.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  };
})(window, document);

/* custom dropdown menus: load js/select.js from the same folder as this file (no page needs editing) */
(function () {
  var me = document.currentScript; if (!me || !me.src) return;
  var s = document.createElement('script'); s.src = me.src.replace(/utils\.js(\?.*)?$/, 'select.js'); document.head.appendChild(s);
})();

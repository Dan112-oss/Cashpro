/* Team and approvals page  (js/pages/team.js)  Premium. */
(async function () {
  'use strict';
  var CP = window.CashPro, ui = CP.ui, D = CP.date, M = CP.fmt.money, api = CP.api, F = CP.form, $ = CP.$;
  var me; try { me = await CP.layout.ready; } catch (e) { return; }
  if (!CP.plans.has(me.plan, 'team')) { $('#headActions').hidden = true; $('#teamBody').innerHTML = ui.upgrade({ requiredPlan: 'premium', message: 'Invite your team, give each person a role and approve larger spending.' }); return; }
  var active = me.status !== 'expired', canManage = CP.perms(me.role, 'team') && active, canApprove = CP.perms(me.role, 'approve') && active, canWrite = CP.perms(me.role, 'write') && active;
  if (!canManage) $('#inviteBtn').hidden = true; if (!canWrite) $('#reqBtn').hidden = true;
  var ROLE = { admin: 'Admin', accountant: 'Accountant', viewer: 'Viewer', owner: 'Owner' }, team = [], settings = null, meMember = null;
  var HELP = { admin: 'Everything except ownership: team, billing and settings.', accountant: 'Records transactions and scheduled payments, and approves spending.', viewer: 'Can look at everything, but cannot change anything.' };

  async function members() {
    try { team = await api.team.list(); } catch (e) { return ui.handle(e); }
    meMember = team.filter(function (m) { return m.isYou; })[0];
    $('#members').innerHTML = team.map(function (m) {
      var role = (canManage && m.role !== 'owner' && !m.isYou) ? '<select class="select select-sm" data-role-for="' + m.id + '" aria-label="Role for ' + CP.esc(m.name) + '">' + ['admin', 'accountant', 'viewer'].map(function (r) { return '<option value="' + r + '"' + (m.role === r ? ' selected' : '') + '>' + ROLE[r] + '</option>'; }).join('') + '</select>' : '<span class="badge badge-orange">' + ROLE[m.role] + '</span>';
      var acts = '';
      if (canManage && m.status === 'invited') acts += '<button type="button" class="icon-btn" data-act="link" data-id="' + m.id + '" aria-label="Copy sign-up link for ' + CP.esc(m.email) + '" title="Copy sign-up link">' + ui.icon('send', 18) + '</button>';
      if (canManage && m.role !== 'owner' && !m.isYou) acts += '<button type="button" class="icon-btn danger" data-act="del" data-id="' + m.id + '" aria-label="Remove ' + CP.esc(m.name) + '" title="Remove">' + ui.icon('trash', 18) + '</button>';
      return '<tr><td class="t-desc"><span class="avatar-sm" aria-hidden="true">' + CP.esc(m.initials) + '</span><span class="who"><b>' + CP.esc(m.name) + (m.isYou ? ' <span class="muted">(you)</span>' : '') + '</b><span class="due">' + CP.esc(m.email) + '</span></span></td><td class="t-cat">' + role + '</td><td class="t-status">' + (m.status === 'invited' ? '<span class="badge badge-amber">Invited</span>' : '<span class="badge badge-green">Active</span>') + '</td><td class="t-date">' + (m.joinedAt ? 'Joined ' + D.format(m.joinedAt, 'short') : 'Not joined yet') + '</td><td class="t-amt"></td><td class="t-act"><div class="row-actions">' + acts + '</div></td></tr>';
    }).join('');
  }
  CP.on($('#members'), 'change', '[data-role-for]', async function (e, sel) {
    try { await api.team.setRole(sel.getAttribute('data-role-for'), sel.value); CP.toast('Role updated', { type: 'success' }); } catch (err) { ui.handle(err); members(); }
  });
  CP.on($('#members'), 'click', '[data-act]', async function (e, b) {
    var m = team.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0]; if (!m) return;
    if (b.getAttribute('data-act') === 'link') {
      var url = CP.url('pages/signup.html') + '?email=' + encodeURIComponent(m.email);
      try { await navigator.clipboard.writeText(url); CP.toast('Sign-up link copied. Send it to ' + m.email, { type: 'success', ms: 5000 }); } catch (x) { window.prompt('Copy this sign-up link and send it to ' + m.email, url); } return;
    }
    var ok = await CP.confirm({ title: 'Remove ' + m.name + '?', message: m.status === 'invited' ? 'The invitation will be cancelled.' : m.name + ' will lose access to this workspace straight away.', confirmText: 'Remove', danger: true }); if (!ok) return;
    try { await api.team.remove(m.id); CP.toast('Removed', { type: 'success' }); members(); } catch (err) { ui.handle(err); }
  });
  $('#inviteBtn').addEventListener('click', function () {
    var m = CP.modal.open({ title: 'Invite a team member', body: '<form novalidate id="invForm"><div class="field"><label for="iEmail">Email</label><input class="input" id="iEmail" name="email" type="email" inputmode="email" autocomplete="off" placeholder="name@company.com" required></div><div class="field"><label for="iRole">Role</label><select class="select" id="iRole" name="role">' + ['admin', 'accountant', 'viewer'].map(function (r) { return '<option value="' + r + '"' + (r === 'accountant' ? ' selected' : '') + '>' + ROLE[r] + '</option>'; }).join('') + '</select><p class="hint" id="roleHelp"></p></div><p class="dc-note" style="margin-bottom:14px">They join by signing up with this email address.</p><div style="display:flex;justify-content:flex-end;gap:10px"><button type="button" class="btn btn-sm btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-sm">Send invite</button></div></form>' });
    var f = m.body.querySelector('form'), help = function () { $('#roleHelp', f).textContent = HELP[f.elements.role.value]; }; help(); f.elements.role.addEventListener('change', help); f.querySelector('[data-close]').addEventListener('click', function () { m.close(); });
    f.addEventListener('submit', async function (e) {
      e.preventDefault(); F.clearErrors(f); var v = F.values(f), btn = f.querySelector('[type=submit]'); F.busy(btn, true, 'Inviting\u2026');
      try { await api.team.invite(v.email, v.role); m.close(); CP.toast('Invitation created for ' + v.email, { type: 'success' }); members(); }
      catch (err) { F.busy(btn, false); if (err.code === 'validation') F.showErrors(f, err.fields); else { m.close(); ui.handle(err); } }
    });
  });

  /* ---------- approvals ---------- */
  async function approvals() {
    var list; try { list = await api.approvals.list(); } catch (e) { return ui.handle(e); }
    var pend = list.filter(function (a) { return a.status === 'pending'; }), hist = list.filter(function (a) { return a.status !== 'pending'; }).slice(0, 10);
    $('#pendCount').textContent = pend.length ? pend.length + ' waiting' : '';
    $('#pending').innerHTML = pend.length ? pend.map(function (a) {
      var mine = meMember && a.requestedBy === meMember.id, btns = (canApprove && !mine) ? '<button type="button" class="btn btn-sm" data-ap="approved" data-id="' + a.id + '">Approve</button><button type="button" class="btn btn-sm btn-ghost" data-ap="rejected" data-id="' + a.id + '">Reject</button>' : '<span class="muted" style="font-size:13px">' + (mine ? 'Waiting for someone else to approve' : '') + '</span>';
      return '<li class="ap-row"><div class="grow"><b>' + CP.esc(a.title) + '</b><span>' + M(a.amount) + ' &middot; ' + ui.chip(a.category) + ' &middot; ' + CP.esc(a.requestedByName) + ', ' + D.format(a.requestedAt, 'short') + '</span></div><div class="ap-btns">' + btns + '</div></li>';
    }).join('') : '<li class="muted">No requests are waiting.</li>';
    $('#history').innerHTML = hist.length ? hist.map(function (a) {
      var st = a.status === 'approved' ? '<span class="badge badge-green">Approved</span>' : '<span class="badge badge-red">Rejected</span>', rec = a.status === 'approved' ? (a.recorded ? '<span class="badge">Recorded</span>' : (canWrite ? '<button type="button" class="btn btn-sm btn-ghost" data-rec="' + a.id + '">Record payment</button>' : '<span class="muted" style="font-size:13px">Not recorded yet</span>')) : '';
      return '<li class="ap-row"><div class="grow"><b>' + CP.esc(a.title) + '</b><span>' + M(a.amount) + ' &middot; ' + CP.esc(a.requestedByName) + ' &middot; ' + (a.decidedByName ? st.replace(/<[^>]+>/g, '') + ' by ' + CP.esc(a.decidedByName) + ', ' + D.format(a.decidedAt, 'short') : '') + '</span></div><div class="ap-btns">' + st + rec + '</div></li>';
    }).join('') : '<li class="muted">Nothing decided yet.</li>';
    list.forEach(function (a) { byId[a.id] = a; });
  }
  var byId = {};
  CP.on($('#pending'), 'click', '[data-ap]', async function (e, b) {
    try { await api.approvals.decide(b.getAttribute('data-id'), b.getAttribute('data-ap')); CP.toast(b.getAttribute('data-ap') === 'approved' ? 'Approved' : 'Rejected', { type: 'success' }); approvals(); } catch (err) { ui.handle(err); approvals(); }
  });
  CP.on($('#history'), 'click', '[data-rec]', function (e, b) {
    var a = byId[b.getAttribute('data-rec')]; if (!a) return;
    CP.quick.transaction(null, approvals, { prefill: { description: a.title, amount: a.amount, category: a.category, type: 'out' }, approvalId: a.id });
  });
  $('#reqBtn').addEventListener('click', function () {
    var cats = CP.categories.filter(function (c) { return c.kind === 'out'; }).map(function (c) { return '<option>' + c.id + '</option>'; }).join('');
    var m = CP.modal.open({ title: 'Request approval', body: '<form novalidate id="reqForm"><p class="dc-note" style="margin-bottom:14px">Payments above ' + M(settings.approvalThreshold) + ' need someone else to approve them first.</p><div class="field"><label for="rTitle">What is the money for?</label><input class="input" id="rTitle" name="title" maxlength="120" autocomplete="off" required></div><div class="row"><div class="field"><label for="rAmt">Amount (' + CP.currency + ')</label><input class="input" id="rAmt" name="amount" inputmode="decimal" autocomplete="off" required></div><div class="field"><label for="rCat">Category</label><select class="select" id="rCat" name="category">' + cats + '</select></div></div><div style="display:flex;justify-content:flex-end;gap:10px"><button type="button" class="btn btn-sm btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-sm">Send request</button></div></form>' });
    var f = m.body.querySelector('form'); f.querySelector('[data-close]').addEventListener('click', function () { m.close(); });
    f.addEventListener('submit', async function (e) {
      e.preventDefault(); F.clearErrors(f); var v = F.values(f), btn = f.querySelector('[type=submit]'); F.busy(btn, true, 'Sending\u2026');
      try { await api.approvals.request({ title: v.title, amount: String(v.amount).replace(/,/g, ''), category: v.category }); m.close(); CP.toast('Approval requested', { type: 'success' }); approvals(); }
      catch (err) { F.busy(btn, false); if (err.code === 'validation') F.showErrors(f, err.fields); else { m.close(); ui.handle(err); } }
    });
  });
  try { settings = await api.settings.get(); $('#thrNote').textContent = 'Payments above ' + M(settings.approvalThreshold) + ' need an approval from an owner, admin or accountant. Owners and admins can pay without one.'; } catch (e) { settings = { approvalThreshold: 0 }; }
  await members(); await approvals();
})();

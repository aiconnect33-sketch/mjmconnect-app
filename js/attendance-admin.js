// ── Attendance: admin screen (admin.html → Attendance) ──
// Three parts:
//   📋 Day        who clocked in / out, lunch, and what's flagged; CSV for a
//                 date range.
//   ⏳ To confirm  "Ask HR to confirm" requests from staff whose phone
//                 couldn't prove they were at the office.
//   ⚙ Settings   Off / Testers only / Everyone, testers, office pin + radius
//                 (with a map and "Test from here"), working-day detection,
//                 special days, and "Clear trial records".
// Data: attendance_settings / attendance_events / attendance_special_days
// (docs/attendance-schema.sql). Staff side: js/attendance.js.
(function () {
  var A = { tab: 'day', day: '', filter: 'all', settings: null, profiles: [], events: [], specials: {}, pending: [], open: {}, leaves: {} };
  var START = 8 * 60, END = 16 * 60 + 30, SAT_END = 12 * 60, LUNCH_MIN = 90, LUNCH_FROM = 11 * 60, LUNCH_TO = 14 * 60;
  // Half days: AM leave = afternoon 1:30–4:30 PM, PM leave = morning 8:00 AM–12:00 PM, no lunch break.
  var PM_START = 13 * 60 + 30, AM_END = 12 * 60;
  var LEAVE_NAME = { ANNUAL: 'Annual Leave', SICK: 'Sick Leave', HOSPITALIZATION: 'Hospitalisation Leave', COMPASSIONATE: 'Compassionate Leave', MATERNITY: 'Maternity Leave', PATERNITY: 'Paternity Leave', UNPAID: 'Unpaid Leave', EVENT_DAY_OFF: 'Event Day Off' };

  function pad(n) { return String(n).padStart(2, '0'); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ymd(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function clock(d) { d = new Date(d); var h = d.getHours(); return (h % 12 || 12) + ':' + pad(d.getMinutes()) + ' ' + (h >= 12 ? 'PM' : 'AM'); }
  function mins(d) { d = new Date(d); return d.getHours() * 60 + d.getMinutes(); }
  function dur(m) { m = Math.max(0, Math.round(m)); var h = Math.floor(m / 60), r = m % 60; return h ? h + 'h ' + pad(r) + 'm' : r + ' min'; }
  function fmtDist(m) { return m == null ? '?' : m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m'; }
  function me() { try { return JSON.parse(localStorage.getItem('mjm_user') || '{}') || {}; } catch (e) { return {}; } }
  async function req(method, path, body) {
    var res = await fetch(SURL + '/rest/v1/' + path, { method: method, headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY, 'Content-Type': 'application/json', 'Prefer': 'return=representation' }, body: body ? JSON.stringify(body) : undefined });
    var text = await res.text(); var data = null; try { data = text ? JSON.parse(text) : null; } catch (e) {}
    if (!res.ok) { var err = new Error((data && data.message) || ('HTTP ' + res.status)); err.code = data && data.code; throw err; }
    return data;
  }
  function box() { return document.getElementById('att-admin'); }
  function nameOf(email) {
    var p = A.profiles.find(function (x) { return (x.email || '').toLowerCase() === (email || '').toLowerCase(); });
    return p && p.full_name || email;
  }
  var KIND = { clock_in: 'Clocked in', clock_out: 'Clocked out', lunch_out: 'Out for lunch', lunch_back: 'Back from lunch', leave_work: 'Out for work', leave_personal: 'Personal time off', back: 'I’m back', switch_lunch: '→ Lunch (from outside)', switch_work: '→ Out for work (from outside)', switch_personal: '→ Personal (from outside)' };

  var CSS = ''
    + '.aa-tabs{display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap}'
    + '.aa-tabs button,.aa-pill{font-size:12px;font-weight:700;padding:7px 13px;border-radius:16px;border:1px solid #C3D2CB;background:var(--surface,#fff);color:var(--text2,#5F6F69);cursor:pointer;font-family:inherit}'
    + '.aa-tabs button.on,.aa-pill.on{background:var(--green,#0F6E5C);border-color:var(--green,#0F6E5C);color:#fff}'
    + '.aa-card{background:var(--surface,#fff);border:1px solid var(--border,#DCE6E0);border-radius:14px;padding:12px 14px;margin-bottom:10px}'
    + '.aa-row{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid #EEF2F0;cursor:pointer}.aa-row:first-child{border-top:none}'
    + '.aa-av{width:30px;height:30px;border-radius:50%;background:#E1F5EE;color:#085041;font-size:10.5px;font-weight:800;display:flex;align-items:center;justify-content:center;flex-shrink:0}'
    + '.aa-n{flex:1;min-width:0}.aa-n b{display:block;font-size:13px}.aa-n span{font-size:11px;color:var(--text3,#70827D)}'
    + '.aa-chips{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;max-width:60%}'
    + '.aa-chip{font-size:10.5px;font-weight:700;padding:3px 8px;border-radius:10px;white-space:nowrap}'
    + '.aa-ok{background:#E3F2EC;color:#0F6E5C}.aa-amb{background:#FFF6E5;color:#854F0B}.aa-no{background:#FCEBEB;color:#A32D2D}.aa-grey{background:#EEF2F0;color:#70827D}.aa-blue{background:#E8F2FC;color:#1F63B0}'
    + '.aa-tl{padding:4px 0 8px 40px;font-size:11.5px}.aa-tl div{display:flex;gap:8px;padding:3px 0;align-items:center}.aa-tl .t{flex:0 0 66px;font-weight:700}'
    + '.aa-del{border:1px solid #E7B4B4;background:#fff;color:#A32D2D;border-radius:8px;width:26px;height:24px;font-size:12px;cursor:pointer;flex-shrink:0;padding:0}'
    + '.aa-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px}'
    + '.aa-in{border:1px solid #C3D2CB;border-radius:9px;padding:7px 10px;font-size:12.5px;font-family:inherit;background:#fff;color:inherit}'
    + '.aa-lbl{font-size:10.5px;font-weight:700;color:var(--text2,#5F6F69);text-transform:uppercase;letter-spacing:.04em;margin:10px 0 5px}'
    + '.aa-btn{border:none;border-radius:10px;padding:9px 14px;font-size:12.5px;font-weight:700;font-family:inherit;cursor:pointer;background:var(--green,#0F6E5C);color:#fff}'
    + '.aa-btn.ghost{background:#fff;color:var(--green,#0F6E5C);border:1.5px solid var(--green,#0F6E5C)}.aa-btn.red{background:#fff;color:#A32D2D;border:1px solid #E7B4B4}'
    + '.aa-tag{display:inline-flex;align-items:center;gap:5px;background:#E3F2EC;border-radius:16px;padding:4px 10px;font-size:12px;margin:0 6px 6px 0}.aa-tag span{cursor:pointer;color:#0F6E5C;font-weight:800}'
    + '.aa-map{height:240px;border-radius:12px;border:1px solid #DCE6E0;margin:8px 0;background:#EEF3F1}'
    + '.aa-note{font-size:11px;color:var(--text3,#70827D);line-height:1.5}';
  function injectCss() { if (document.getElementById('aa-css')) return; var st = document.createElement('style'); st.id = 'aa-css'; st.textContent = CSS; document.head.appendChild(st); }

  // ── load ──
  window.attAdminLoad = async function () {
    injectCss();
    var b = box(); if (!b) return;
    if (!A.day) A.day = ymd();
    b.innerHTML = '<div class="aa-note" style="padding:14px;">Loading…</div>';
    try {
      var s = await req('GET', 'attendance_settings?id=eq.1');
      A.settings = s && s[0];
      if (!A.settings) throw new Error('no settings');
    } catch (e) {
      b.innerHTML = '<div class="aa-card"><b>Attendance isn’t set up yet.</b><div class="aa-note" style="margin-top:6px;">Run <code>docs/attendance-schema.sql</code> in the Supabase SQL Editor, then reopen this screen.</div></div>';
      return;
    }
    try { A.profiles = (await req('GET', 'profiles?select=email,full_name,opispro_user_id&order=full_name.asc&limit=500')) || []; }
    catch (e) { try { A.profiles = (await req('GET', 'profiles?select=email,full_name&order=full_name.asc&limit=500')) || []; } catch (e2) { A.profiles = []; } }
    try {
      var sp = (await req('GET', 'attendance_special_days?order=day.asc')) || [];
      A.specials = {}; sp.forEach(function (x) { A.specials[x.day] = x; });
    } catch (e) { A.specials = {}; }
    try { A.pending = (await req('GET', 'attendance_events?status=eq.pending&order=at.asc&limit=500')) || []; } catch (e) { A.pending = []; }
    await loadDay();
    render();
  };
  async function loadDay() {
    var a = new Date(A.day + 'T00:00:00'), z = new Date(a); z.setDate(z.getDate() + 1);
    try { A.events = (await req('GET', 'attendance_events?at=gte.' + encodeURIComponent(a.toISOString()) + '&at=lt.' + encodeURIComponent(z.toISOString()) + '&order=at.asc&limit=5000')) || []; } catch (e) { A.events = []; }
    A.leaves = (await leavesFor(A.day, 1))[A.day] || {};
    // Missed Time Off logged later for this day (no location: typed in afterwards).
    A.backfilled = {};
    try {
      var bf = (await req('GET', 'time_off_records?entry_type=eq.backfilled&time_out=gte.' + encodeURIComponent(a.toISOString()) + '&time_out=lt.' + encodeURIComponent(z.toISOString()) + '&order=time_out.asc')) || [];
      bf.forEach(function (r) { var k = (r.staff_email || '').toLowerCase(); (A.backfilled[k] = A.backfilled[k] || []).push(r); });
    } catch (e) {}
  }
  // Leave from OPISPRO (fetchOpisproLeaves in admin.html), per day per email:
  // { 'YYYY-MM-DD': { email: { type: FULL|AM|PM|HOURLY, label } } }.
  async function leavesFor(from, days) {
    var out = {};
    if (typeof fetchOpisproLeaves !== 'function') return out;
    try {
      var data = await fetchOpisproLeaves(from, days);
      ((data && data.users) || []).forEach(function (u) {
        var p = A.profiles.find(function (x) { return (x.opispro_user_id != null && u.user_id != null && String(x.opispro_user_id) === String(u.user_id)) || (x.full_name || '').toLowerCase().trim() === (u.name || '').toLowerCase().trim(); });
        if (!p || !p.email) return;
        var email = p.email.toLowerCase(), byDay = {};
        (u.leaves || []).forEach(function (l) { (byDay[l.date] = byDay[l.date] || []).push(l); });
        Object.keys(byDay).forEach(function (d) {
          var l = byDay[d], full = l.find(function (x) { return !x.day_type || x.day_type === 'FULL'; });
          var am = l.find(function (x) { return x.day_type === 'AM'; }), pm = l.find(function (x) { return x.day_type === 'PM'; });
          var pick = full || am || pm || l[0];
          (out[d] = out[d] || {})[email] = { type: full || (am && pm) ? 'FULL' : am ? 'AM' : pm ? 'PM' : 'HOURLY', label: LEAVE_NAME[pick.leave_type] || pick.leave_type || 'Leave' };
        });
      });
    } catch (e) {}
    return out;
  }
  window.attAdminTab = function (t) { A.tab = t; render(); };
  window.attAdminDay = async function (d) { A.day = d || ymd(); await loadDay(); render(); };
  window.attAdminFilter = function (f) { A.filter = f; render(); };

  function render() {
    var b = box(); if (!b) return;
    var s = A.settings;
    var statusChip = s.status === 'everyone' ? '<span class="aa-chip aa-ok">Live for everyone</span>' : s.status === 'testers' ? '<span class="aa-chip aa-amb">Trial · ' + (s.testers || []).length + ' tester' + ((s.testers || []).length === 1 ? '' : 's') + '</span>' : '<span class="aa-chip aa-grey">Off</span>';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;"><div><div style="font-size:12px;font-weight:700;color:var(--text2);letter-spacing:.06em;text-transform:uppercase;">Attendance</div><div class="aa-note">Clock In / Out by phone location</div></div>' + statusChip + '</div>'
      + '<div class="aa-tabs"><button class="' + (A.tab === 'day' ? 'on' : '') + '" onclick="attAdminTab(\'day\')">📋 Day</button>'
      + '<button class="' + (A.tab === 'confirm' ? 'on' : '') + '" onclick="attAdminTab(\'confirm\')">⏳ To confirm' + (A.pending.length ? ' (' + A.pending.length + ')' : '') + '</button>'
      + '<button class="' + (A.tab === 'settings' ? 'on' : '') + '" onclick="attAdminTab(\'settings\')">⚙ Settings</button></div>'
      + '<div id="aa-body"></div>';
    var body = document.getElementById('aa-body');
    if (A.tab === 'day') body.innerHTML = dayHtml();
    else if (A.tab === 'confirm') body.innerHTML = confirmHtml();
    else { body.innerHTML = settingsHtml(); afterSettings(); }
  }

  // ── rules ──
  function roster() {
    var s = A.settings, list = [];
    if (s.status === 'testers') list = (s.testers || []).map(function (e) { return e.toLowerCase(); });
    else if (s.status === 'everyone') list = A.profiles.map(function (p) { return (p.email || '').toLowerCase(); }).filter(Boolean);
    A.events.forEach(function (e) { if (list.indexOf(e.staff_email) === -1) list.push(e.staff_email); });
    Object.keys(A.backfilled || {}).forEach(function (k) { if (list.indexOf(k) === -1) list.push(k); });
    return list;
  }
  // Working day: a special day decides; Sunday never; otherwise at least
  // working_day_min staff clocked in (during a trial with few testers,
  // Mon–Sat count as working days so lateness can still be tried out).
  function dayInfo(day, events) {
    var sp = A.specials[day], dow = new Date(day + 'T00:00:00').getDay();
    var ins = {}; events.forEach(function (e) { if (e.kind === 'clock_in' && e.status !== 'rejected') ins[e.staff_email] = 1; });
    var n = Object.keys(ins).length, need = A.settings.working_day_min || 10;
    var working, why;
    if (sp && sp.kind === 'day_off') { working = false; why = 'Company day off' + (sp.note ? ': ' + sp.note : ''); }
    else if (sp && sp.kind === 'working') { working = true; why = 'Working day (set by HR)' + (sp.note ? ': ' + sp.note : ''); }
    else if (dow === 0) { working = false; why = 'Sunday'; }
    else if (A.settings.status !== 'everyone') { working = true; why = 'Trial: Mon–Sat treated as working days'; }
    else { working = n >= need; why = working ? n + ' staff clocked in' : 'Only ' + n + ' clocked in (under ' + need + '): treated as a holiday'; }
    var end = dow === 6 ? SAT_END : END;
    if (sp && sp.kind === 'early' && sp.end_time) { var p = sp.end_time.split(':'); end = parseInt(p[0], 10) * 60 + parseInt(p[1], 10); why += ' · early finish ' + sp.end_time.slice(0, 5); }
    return { working: working, why: why, end: end, count: n, saturday: dow === 6 };
  }
  // Flags for one person's day. Returns [{text, cls}] and a summary.
  function personDay(evs, info, isPast, lv) {
    evs = evs.filter(function (e) { return e.status !== 'rejected'; });
    var flags = [], sum = { in: null, out: null, lunch: [] };
    var start = lv && lv.type === 'AM' ? PM_START : START, end = lv && lv.type === 'PM' ? Math.min(AM_END, info.end) : info.end;
    if (lv) flags.push({ text: lv.label === 'Event Day Off' ? '🏆 Event Day Off' : '🌴 ' + (lv.type === 'FULL' ? 'On leave' : lv.type === 'HOURLY' ? 'Hourly leave' : lv.type + ' leave') + ' · ' + lv.label, cls: 'aa-blue' });
    if (lv && lv.type === 'FULL') {
      if (!evs.length) return { flags: flags, sum: sum, onLeave: true };
      flags.push({ text: 'Clocked in on a leave day', cls: 'aa-amb' });
    }
    var inE = evs.find(function (e) { return e.kind === 'clock_in'; });
    var outE = evs.filter(function (e) { return e.kind === 'clock_out'; }).pop();
    sum.in = inE; sum.out = outE;
    if (evs.some(function (e) { return e.status === 'pending'; })) flags.push({ text: '⏳ Waiting for HR', cls: 'aa-amb' });
    if (inE && info.working && !(lv && lv.type === 'FULL') && mins(inE.at) > start) flags.push({ text: '🕗 Late ' + dur(mins(inE.at) - start), cls: 'aa-no' });
    var away = false, lunchStart = null;
    evs.forEach(function (e) {
      if (e.kind === 'lunch_out' || e.kind === 'switch_lunch') {
        lunchStart = e; away = true;
        if (mins(e.at) < LUNCH_FROM || mins(e.at) >= LUNCH_TO) flags.push({ text: '🍽 Lunch outside 11–2', cls: 'aa-amb' });
      }
      if (e.kind === 'lunch_back' && lunchStart) {
        var m = (new Date(e.at) - new Date(lunchStart.at)) / 60000;
        sum.lunch.push({ from: lunchStart.at, to: e.at, min: m });
        if (m > LUNCH_MIN) flags.push({ text: '🍽 Lunch ' + dur(m) + ' (+' + Math.round(m - LUNCH_MIN) + ')', cls: 'aa-amb' });
        if (mins(e.at) > LUNCH_TO) flags.push({ text: '🍽 Back after 2:00', cls: 'aa-amb' });
        lunchStart = null; away = false;
      }
      if (e.kind === 'leave_work' || e.kind === 'leave_personal') away = true;
      if (e.kind === 'back') away = false;
      if (e.kind === 'switch_work') flags.push({ text: '🔁 Personal → Work' + (e.distance_m != null ? ' · ' + fmtDist(e.distance_m) : ''), cls: 'aa-amb' });
      if (e.location === 'outside' && e.reason && e.kind !== 'clock_out') flags.push({ text: '📍 ' + KIND[e.kind] + ' outside', cls: 'aa-amb' });
    });
    if (lunchStart && isPast) flags.push({ text: '🍽 No back from lunch', cls: 'aa-no' });
    if (outE) {
      if (outE.location !== 'office' && outE.reason) flags.push({ text: '📍 Out: ' + outE.reason, cls: 'aa-amb' });
      if (away && outE.location !== 'office') flags.push({ text: '📍 No return to office', cls: 'aa-amb' });
      if (info.working && !(lv && lv.type === 'FULL') && mins(outE.at) < end) flags.push({ text: '🏃 Left early ' + dur(end - mins(outE.at)), cls: 'aa-no' });
    } else if (inE && isPast) flags.push({ text: 'No clock out', cls: 'aa-no' });
    if (inE && inE.status === 'approved') flags.push({ text: '✓ In confirmed by HR', cls: 'aa-blue' });
    return { flags: flags, sum: sum, onLeave: false };
  }

  // ── 📋 Day ──
  function dayHtml() {
    var info = dayInfo(A.day, A.events), isPast = A.day < ymd(), list = roster();
    var byStaff = {}; A.events.forEach(function (e) { (byStaff[e.staff_email] = byStaff[e.staff_email] || []).push(e); });
    var rows = list.map(function (email) {
      var evs = byStaff[email] || [];
      var pd = personDay(evs, info, isPast, A.leaves[email]);
      var bfs = (A.backfilled || {})[email] || [];
      bfs.forEach(function (b) { pd.flags.push({ text: '📝 Logged later ' + clock(b.time_out) + '–' + clock(b.time_in), cls: 'aa-blue' }); });
      return { email: email, name: nameOf(email), evs: evs, pd: pd, bfs: bfs };
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var counts = { all: rows.length, flagged: 0, notin: 0, outside: 0 };
    rows.forEach(function (r) {
      if (r.pd.flags.some(function (f) { return f.cls !== 'aa-blue'; })) counts.flagged++;
      if (!r.pd.sum.in && !r.pd.onLeave) counts.notin++;
      if (r.evs.some(function (e) { return e.location === 'outside' || e.location === 'unknown' || e.location === 'unclear'; })) counts.outside++;
    });
    var shown = rows.filter(function (r) {
      if (A.filter === 'flagged') return r.pd.flags.some(function (f) { return f.cls !== 'aa-blue'; });
      if (A.filter === 'notin') return !r.pd.sum.in && !r.pd.onLeave;
      if (A.filter === 'outside') return r.evs.some(function (e) { return e.location === 'outside' || e.location === 'unknown' || e.location === 'unclear'; });
      return true;
    });
    var html = '<div class="aa-bar"><input type="date" class="aa-in" value="' + A.day + '" onchange="attAdminDay(this.value)">'
      + '<span class="aa-chip ' + (info.working ? 'aa-ok' : 'aa-grey') + '">' + (info.working ? 'Working day' : 'Non-working day') + '</span><span class="aa-note">' + esc(info.why) + '</span></div>'
      + '<div class="aa-bar">' + [['all', 'All'], ['flagged', 'Flagged'], ['notin', 'Not in'], ['outside', '📍 Outside / unknown']].map(function (p) {
        return '<button class="aa-pill' + (A.filter === p[0] ? ' on' : '') + '" onclick="attAdminFilter(\'' + p[0] + '\')">' + p[1] + ' ' + counts[p[0]] + '</button>';
      }).join('') + '</div>';
    if (!rows.length) html += '<div class="aa-card aa-note">No one to show yet. Add testers in ⚙ Settings, or switch attendance to Everyone.</div>';
    else html += '<div class="aa-card" style="padding:4px 14px;">' + (shown.length ? shown.map(function (r) {
      var ini = r.name.split(' ').filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join('');
      var s = r.pd.sum;
      var sub = s.in ? 'In ' + clock(s.in.at) + (s.out ? ' · Out ' + clock(s.out.at) : '') + (s.lunch.length ? ' · Lunch ' + dur(s.lunch[0].min) : '') : r.pd.onLeave ? 'On leave' : (info.working ? 'Not clocked in' : 'Not working today');
      var chips = r.pd.flags.length ? r.pd.flags.map(function (f) { return '<span class="aa-chip ' + f.cls + '">' + esc(f.text) + '</span>'; }).join('')
        : s.in ? '<span class="aa-chip aa-ok">✓ OK</span>' : '<span class="aa-chip aa-grey">—</span>';
      var open = A.open[r.email];
      var items = r.evs.map(function (e) {
        var planned = e.location === 'not_checked' && e.reason === 'As planned';
        var where = e.location === 'office' ? '📍 Office · ' + e.distance_m + ' m' : e.location === 'outside' ? '📍 ' + fmtDist(e.distance_m) : planned ? '📅 as planned · no location' : e.location === 'not_checked' ? 'from outside' : e.distance_m != null ? '? ' + fmtDist(e.distance_m) + ' (± ' + e.accuracy_m + ' m)' : '? unknown';
        return { at: new Date(e.at), html: '<div><span class="t">' + clock(e.at) + '</span><span style="flex:1;">' + esc(KIND[e.kind] || e.kind) + (e.purpose ? ' · ' + esc(e.purpose) : '') + (e.reason && !planned ? ' · “' + esc(e.reason) + '”' : '') + '</span><span class="aa-note">' + esc(where) + (e.status !== 'ok' ? ' · ' + e.status : '') + '</span>'
          + '<button class="aa-del" title="Remove this entry" onclick="event.stopPropagation();attAdminRemove(' + e.id + ')">🗑</button></div>' };
      }).concat(r.bfs.map(function (b) {
        return { at: new Date(b.time_out), html: '<div><span class="t">' + clock(b.time_out) + '</span><span style="flex:1;">📝 Logged later · Personal “' + esc(b.reason) + '” until ' + clock(b.time_in) + '</span><span class="aa-note">no location</span><span style="width:26px;"></span></div>' };
      })).sort(function (x, y) { return x.at - y.at; });
      var tl = open ? '<div class="aa-tl">' + (items.length ? items.map(function (x) { return x.html; }).join('') : '<div class="aa-note">No taps today.</div>') + '</div>' : '';
      return '<div class="aa-row" onclick="attAdminToggle(\'' + esc(r.email) + '\')"><div class="aa-av">' + esc(ini) + '</div><div class="aa-n"><b>' + esc(r.name) + '</b><span>' + esc(sub) + '</span></div><div class="aa-chips">' + chips + '</div></div>' + tl;
    }).join('') : '<div class="aa-note" style="padding:12px 0;">Nothing in this filter.</div>') + '</div>';
    var monthStart = A.day.slice(0, 8) + '01';
    html += '<div class="aa-card"><div class="aa-lbl" style="margin-top:0;">Download CSV</div><div class="aa-bar" style="margin:0;">From <input type="date" class="aa-in" id="aa-csv-from" value="' + monthStart + '"> to <input type="date" class="aa-in" id="aa-csv-to" value="' + A.day + '"><button class="aa-btn" onclick="attAdminCsv()">⬇ Download</button></div><div class="aa-note" style="margin-top:6px;">One row per person per day: in, out, lunch and flags.</div></div>';
    return html;
  }
  window.attAdminToggle = function (email) { A.open[email] = !A.open[email]; render(); };
  // 🗑 Remove one wrong entry (e.g. a tap that shouldn't have been saved).
  window.attAdminRemove = async function (id) {
    var e = A.events.find(function (x) { return x.id === id; });
    if (!e) return;
    if (!confirm('Remove this entry?\n\n' + nameOf(e.staff_email) + ' · ' + (KIND[e.kind] || e.kind) + ' at ' + clock(e.at) + '\n\nThe day’s flags are worked out again without it. This can’t be undone.')) return;
    try {
      await req('DELETE', 'attendance_events?id=eq.' + id);
      A.events = A.events.filter(function (x) { return x.id !== id; });
      A.pending = A.pending.filter(function (x) { return x.id !== id; });
      render();
    } catch (err) { alert('Could not remove it. Please try again.'); }
  };

  window.attAdminCsv = async function () {
    var f = document.getElementById('aa-csv-from').value, t = document.getElementById('aa-csv-to').value;
    if (!f || !t || f > t) { alert('Please choose a valid date range.'); return; }
    var a = new Date(f + 'T00:00:00'), z = new Date(t + 'T00:00:00'); z.setDate(z.getDate() + 1);
    var evs = (await req('GET', 'attendance_events?at=gte.' + encodeURIComponent(a.toISOString()) + '&at=lt.' + encodeURIComponent(z.toISOString()) + '&order=at.asc&limit=20000')) || [];
    var byDay = {};
    evs.forEach(function (e) { var d = ymd(new Date(e.at)); (byDay[d] = byDay[d] || []).push(e); });
    var nDays = Math.round((z - a) / 86400000), leaves = await leavesFor(f, nDays);
    Object.keys(leaves).forEach(function (d) { if (d >= f && d <= t && !byDay[d]) byDay[d] = []; });
    var lines = [['Date', 'Staff Name', 'Working Day', 'Leave', 'Clock In', 'Clock Out', 'Lunch Out', 'Lunch Back', 'Lunch (min)', 'Flags', 'Trial'].join(',')];
    function q(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    Object.keys(byDay).sort().forEach(function (d) {
      var dEvs = byDay[d], info = dayInfo(d, dEvs), staff = {};
      dEvs.forEach(function (e) { (staff[e.staff_email] = staff[e.staff_email] || []).push(e); });
      var dLv = leaves[d] || {};
      Object.keys(dLv).forEach(function (em) { if (!staff[em] && dLv[em].type === 'FULL') staff[em] = []; });
      Object.keys(staff).sort(function (x, y) { return nameOf(x).localeCompare(nameOf(y)); }).forEach(function (email) {
        var lv = dLv[email], pd = personDay(staff[email], info, d < ymd(), lv), s = pd.sum, l = s.lunch[0];
        lines.push([d, nameOf(email), info.working ? 'Yes' : 'No', lv ? (lv.type === 'FULL' ? 'Full day' : lv.type === 'HOURLY' ? 'Hourly' : lv.type) + ' · ' + lv.label : '', s.in ? clock(s.in.at) : '', s.out ? clock(s.out.at) : '', l ? clock(l.from) : '', l ? clock(l.to) : '', l ? Math.round(l.min) : '',
          pd.flags.filter(function (x) { return x.text.indexOf('🌴') !== 0 && x.text.indexOf('🏆') !== 0; }).map(function (x) { return x.text.replace(/^[^A-Za-z0-9+]+/, ''); }).join('; '), staff[email].some(function (e) { return e.trial; }) ? 'Yes' : 'No'].map(q).join(','));
      });
    });
    var blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob), el = document.createElement('a');
    el.href = url; el.download = 'attendance-' + f + '-to-' + t + '.csv'; document.body.appendChild(el); el.click(); el.remove(); URL.revokeObjectURL(url);
  };

  // ── ⏳ To confirm ──
  function confirmHtml() {
    if (!A.pending.length) return '<div class="aa-card aa-note">Nothing waiting. When a staff member’s phone can’t confirm they’re at the office (after 2 tries), their request shows here.</div>';
    var monthCount = {};
    A.pending.forEach(function (e) { monthCount[e.staff_email] = (monthCount[e.staff_email] || 0) + 1; });
    return A.pending.map(function (e) {
      var tries = (e.tries || []).map(function (t, i) { return 'Try ' + (i + 1) + ': ' + (t.error ? 'no location' : fmtDist(t.distance_m) + ' (± ' + t.accuracy_m + ' m)'); }).join(' · ');
      var n = monthCount[e.staff_email];
      return '<div class="aa-card"><div style="display:flex;gap:10px;align-items:center;"><div class="aa-av">' + esc(nameOf(e.staff_email).slice(0, 2).toUpperCase()) + '</div><div class="aa-n"><b>' + esc(nameOf(e.staff_email)) + '</b><span>'
        + esc(KIND[e.kind] || e.kind) + ' · ' + new Date(e.at).toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + clock(e.at) + ' · “' + esc(e.reason || '') + '”</span></div></div>'
        + '<div class="aa-note" style="margin:6px 0 0 40px;">' + esc(tries || 'No readings') + '<br>' + (n > 1 ? '<b style="color:#A32D2D;">' + n + ' requests waiting from this person</b>' : 'First request waiting') + '</div>'
        + '<div class="aa-bar" style="margin:10px 0 0 40px;"><button class="aa-btn" onclick="attAdminReview(' + e.id + ',\'approved\')">✓ Confirm ' + clock(e.at) + '</button><button class="aa-btn red" onclick="attAdminReview(' + e.id + ',\'rejected\')">✕ Reject</button></div></div>';
    }).join('');
  }
  window.attAdminReview = async function (id, status) {
    if (status === 'rejected' && !confirm('Reject this request? The staff member will see it wasn’t confirmed.')) return;
    try {
      await req('PATCH', 'attendance_events?id=eq.' + id + '&status=eq.pending', { status: status, reviewed_by: me().name || me().email || 'HR', reviewed_at: new Date().toISOString() });
      await attAdminLoad();
    } catch (e) { alert('Could not save. Please try again.'); }
  };

  // ── ⚙ Settings ──
  function settingsHtml() {
    var s = A.settings, testers = s.testers || [];
    var opts = A.profiles.filter(function (p) { return p.email && testers.indexOf(p.email.toLowerCase()) === -1; })
      .map(function (p) { return '<option value="' + esc(p.email.toLowerCase()) + '">' + esc(p.full_name || p.email) + '</option>'; }).join('');
    var sp = Object.keys(A.specials).sort().filter(function (d) { return d >= ymd(new Date(Date.now() - 31 * 86400000)); });
    return '<div class="aa-card"><div class="aa-lbl" style="margin-top:0;">Who sees the Clock In button</div>'
      + '<div class="aa-bar">' + [['off', 'Off'], ['testers', 'Testers only'], ['everyone', 'Everyone']].map(function (o) {
        return '<button class="aa-pill' + (s.status === o[0] ? ' on' : '') + '" onclick="attAdminSet({status:\'' + o[0] + '\'})">' + o[1] + '</button>';
      }).join('') + '</div>'
      + '<div class="aa-note">' + (s.status === 'testers' ? 'Only the testers below see it. Everyone else sees no change.' : s.status === 'everyone' ? 'All staff see the button the next time they open the app.' : 'Nobody sees it.') + '</div>'
      + '<div class="aa-lbl">Testers</div><div>' + (testers.length ? testers.map(function (e) { return '<span class="aa-tag">' + esc(nameOf(e)) + ' <span onclick="attAdminTester(\'' + esc(e) + '\',false)">×</span></span>'; }).join('') : '<span class="aa-note">No testers yet.</span>') + '</div>'
      + '<div class="aa-bar" style="margin-top:6px;"><select class="aa-in" id="aa-add-tester"><option value="">Add a tester…</option>' + opts + '</select><button class="aa-btn ghost" onclick="var v=document.getElementById(\'aa-add-tester\').value; if(v) attAdminTester(v,true)">Add</button></div></div>'

      + '<div class="aa-card"><div class="aa-lbl" style="margin-top:0;">Office location</div>'
      + '<div class="aa-bar"><input class="aa-in" id="aa-lat" placeholder="Latitude" value="' + (s.office_lat == null ? '' : s.office_lat) + '" style="width:140px;"><input class="aa-in" id="aa-lng" placeholder="Longitude" value="' + (s.office_lng == null ? '' : s.office_lng) + '" style="width:140px;"><button class="aa-btn ghost" onclick="attAdminUseHere()">📍 Use my current location</button></div>'
      + '<div id="aa-map" class="aa-map"></div>'
      + '<div class="aa-lbl">Counts as “At office” within</div><div class="aa-bar">' + [30, 40, 50, 100].map(function (r) {
        return '<button class="aa-pill' + (s.radius_m === r ? ' on' : '') + '" onclick="attAdminSet({radius_m:' + r + '})">' + r + ' m</button>';
      }).join('') + '</div><div class="aa-note">…and the phone’s reading must be accurate to ± ' + (s.accuracy_m || 30) + ' m or better.</div>'
      + '<div class="aa-bar" style="margin-top:10px;"><button class="aa-btn" onclick="attAdminSavePin()">Save location</button><button class="aa-btn ghost" onclick="attAdminTest()">Test from here</button></div><div id="aa-test" class="aa-note"></div></div>'

      + '<div class="aa-card"><div class="aa-lbl" style="margin-top:0;">Working days</div>'
      + '<div class="aa-note">Mon–Fri 8:00 AM – 4:30 PM (lunch up to 1½ h between 11:00 AM and 2:00 PM) · Sat 8:00 AM – 12:00 PM · Sunday off. A day with at least <input class="aa-in" id="aa-wdm" type="number" min="1" value="' + (s.working_day_min || 10) + '" style="width:60px;padding:4px 6px;"> staff clocked in counts as a working day; fewer is treated as a holiday. <button class="aa-btn ghost" style="padding:5px 10px;" onclick="attAdminSet({working_day_min: parseInt(document.getElementById(\'aa-wdm\').value,10)||10})">Save</button></div>'
      + '<div class="aa-lbl">Special days</div>'
      + (sp.length ? sp.map(function (d) { var x = A.specials[d]; return '<div class="aa-row" style="cursor:default;"><div class="aa-n"><b>' + new Date(d + 'T00:00:00').toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + '</b><span>' + ({ day_off: 'Company day off', early: 'Early finish · ' + (x.end_time || '').slice(0, 5), working: 'Working day' }[x.kind]) + (x.note ? ' · ' + esc(x.note) : '') + '</span></div><button class="aa-btn red" style="padding:5px 10px;" onclick="attAdminDelSpecial(\'' + d + '\')">Remove</button></div>'; }).join('') : '<div class="aa-note">None.</div>')
      + '<div class="aa-bar" style="margin-top:8px;"><input type="date" class="aa-in" id="aa-sp-day"><select class="aa-in" id="aa-sp-kind" onchange="document.getElementById(\'aa-sp-end\').style.display=this.value===\'early\'?\'\':\'none\'"><option value="day_off">Company day off</option><option value="early">Early finish</option><option value="working">Working day (make-up)</option></select><input type="time" class="aa-in" id="aa-sp-end" value="12:00" style="display:none;"><input class="aa-in" id="aa-sp-note" placeholder="Note, e.g. Family Day"><button class="aa-btn ghost" onclick="attAdminAddSpecial()">Add</button></div></div>'

      + '<div class="aa-card"><div class="aa-lbl" style="margin-top:0;">Before launch</div><div class="aa-note" style="margin-bottom:8px;">Taps made while attendance is “Testers only” are marked as trial. Clear them before switching to Everyone so the real records start clean.</div><button class="aa-btn red" onclick="attAdminClearTrial()">Clear trial records</button></div>';
  }
  function afterSettings() { drawMap(); }
  window.attAdminSet = async function (patch) {
    try {
      patch.updated_at = new Date().toISOString();
      var rows = await req('PATCH', 'attendance_settings?id=eq.1', patch);
      A.settings = rows && rows[0] || Object.assign(A.settings, patch);
      render();
      if (typeof attReload === 'function') attReload();
    } catch (e) { alert('Could not save the setting. Please try again.'); }
  };
  window.attAdminTester = function (email, add) {
    var list = (A.settings.testers || []).slice();
    email = email.toLowerCase();
    if (add && list.indexOf(email) === -1) list.push(email);
    if (!add) list = list.filter(function (e) { return e !== email; });
    attAdminSet({ testers: list });
  };
  window.attAdminUseHere = async function () {
    var t = document.getElementById('aa-test'); if (t) t.textContent = 'Getting your location…';
    var r = await attLocate(15000);
    if (r.error) { if (t) t.textContent = 'Couldn’t get your location (' + r.error + '). Allow location for this site and try again.'; return; }
    document.getElementById('aa-lat').value = r.lat.toFixed(6);
    document.getElementById('aa-lng').value = r.lng.toFixed(6);
    if (t) t.textContent = 'Pin set to where you are (± ' + r.acc + ' m). Tap “Save location” to keep it.';
    drawMap(r.lat, r.lng);
  };
  window.attAdminSavePin = function () {
    var lat = parseFloat(document.getElementById('aa-lat').value), lng = parseFloat(document.getElementById('aa-lng').value);
    if (isNaN(lat) || isNaN(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { alert('Please enter a valid latitude and longitude, e.g. 4.4148, 114.0089.'); return; }
    attAdminSet({ office_lat: lat, office_lng: lng });
  };
  window.attAdminTest = async function () {
    var t = document.getElementById('aa-test'), s = A.settings;
    if (s.office_lat == null) { t.textContent = 'Save the office location first.'; return; }
    t.textContent = 'Checking…';
    var r = await attLocate(15000);
    if (r.error) { t.textContent = 'Couldn’t get your location (' + r.error + ').'; return; }
    var d = attDistanceM(r.lat, r.lng, s.office_lat, s.office_lng);
    var ok = d <= s.radius_m && r.acc <= s.accuracy_m;
    t.innerHTML = (ok ? '<b style="color:#0F6E5C;">✓ This spot counts as At office.</b>' : '<b style="color:#A32D2D;">✕ This spot doesn’t count.</b>') + ' You’re ' + fmtDist(d) + ' away (± ' + r.acc + ' m).';
  };
  window.attAdminAddSpecial = async function () {
    var day = document.getElementById('aa-sp-day').value, kind = document.getElementById('aa-sp-kind').value;
    if (!day) { alert('Please pick a date.'); return; }
    var body = { day: day, kind: kind, note: document.getElementById('aa-sp-note').value.trim() || null, end_time: kind === 'early' ? document.getElementById('aa-sp-end').value : null };
    try { await req('POST', 'attendance_special_days?on_conflict=day', body); } catch (e) {
      try { await req('PATCH', 'attendance_special_days?day=eq.' + day, body); } catch (e2) { alert('Could not save the special day.'); return; }
    }
    attAdminLoad().then(function () { A.tab = 'settings'; render(); });
  };
  window.attAdminDelSpecial = async function (day) {
    try { await req('DELETE', 'attendance_special_days?day=eq.' + day); } catch (e) { alert('Could not remove it.'); return; }
    delete A.specials[day]; render();
  };
  window.attAdminClearTrial = async function () {
    if (!confirm('Delete all trial attendance records? This can’t be undone.')) return;
    try { await req('DELETE', 'attendance_events?trial=is.true'); await attAdminLoad(); A.tab = 'settings'; render(); alert('Trial records cleared.'); }
    catch (e) { alert('Could not clear the trial records.'); }
  };

  // Map (Leaflet + OpenStreetMap), loaded only when Settings is opened.
  var leafletLoading = null;
  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (leafletLoading) return leafletLoading;
    leafletLoading = new Promise(function (resolve, reject) {
      var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
      var js = document.createElement('script'); js.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'; js.onload = resolve; js.onerror = reject; document.head.appendChild(js);
    });
    return leafletLoading;
  }
  var map = null;
  function drawMap(lat, lng) {
    var el = document.getElementById('aa-map'); if (!el) return;
    var s = A.settings;
    lat = lat != null ? lat : s.office_lat; lng = lng != null ? lng : s.office_lng;
    if (lat == null || lng == null) { el.innerHTML = '<div class="aa-note" style="padding:16px;">Set the office location to see it on the map.</div>'; return; }
    loadLeaflet().then(function () {
      if (map) { map.remove(); map = null; }
      el.innerHTML = '';
      map = L.map(el, { scrollWheelZoom: false }).setView([lat, lng], 18);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
      L.marker([lat, lng]).addTo(map);
      L.circle([lat, lng], { radius: s.radius_m || 30, color: '#0F6E5C', fillColor: '#2BC48A', fillOpacity: 0.2 }).addTo(map);
    }).catch(function () { el.innerHTML = '<div class="aa-note" style="padding:16px;">Map couldn’t load. <a href="https://www.google.com/maps?q=' + lat + ',' + lng + '" target="_blank" rel="noopener">Open in Google Maps</a></div>'; });
  }
})();

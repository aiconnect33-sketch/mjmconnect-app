// ── Attendance: admin screen (admin.html → Attendance) ──
// Three parts:
//   📋 Day        each person's day: Status (Worked / On leave / Half day /
//                 Estate trip / Worked on leave day / Not in), times in and
//                 out, lunch, personal Time Off, Out for Work, hours worked
//                 and flags, with the flagged time in red. Excel download
//                 for a date range (same columns, flagged cells in red).
//   ⏳ To confirm  "Ask HR to confirm" requests from staff whose phone
//                 couldn't prove they were at the office.
//   ⚙ Settings   Off / Testers only / Everyone, testers, office pin + radius
//                 (with a map and "Test from here"), special days (company
//                 days off, early finish), and "Clear trial records".
// Mon–Sat are work days, Sunday isn't; public holidays are added as company
// days off. Leave comes from OPISPRO, estate trips from the Estate Trip tab.
// Data: attendance_settings / attendance_events / attendance_special_days
// (docs/attendance-schema.sql). Staff side: js/attendance.js.
(function () {
  var A = { tab: 'day', view: 'list', to: '', tctx: null, staff: '', day: '', filter: 'all', settings: null, profiles: [], events: [], specials: {}, pending: [], open: {}, ctx: { events: [], leaves: {}, estate: {}, personal: {}, work: {} } };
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
  // Personal Time Off is charged in whole hours, at least 1h (same rule as
  // the Time Off screens), on the admin page and the staff web alike.
  function charged(m) { return Math.max(60, Math.ceil(Math.round(Math.max(0, m || 0)) / 60) * 60); }
  // Minutes between the clock times shown (seconds dropped), as the Time Off
  // screens count them: 8:00:10 -> 9:00:45 is 1h, not 1h 01m charged 2h.
  function clockMin(a, b) { a = new Date(a); b = new Date(b); a.setSeconds(0, 0); b.setSeconds(0, 0); return Math.max(0, (b - a) / 60000); }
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
    + '.aa-n span.aa-hl,.aa-hl{display:inline;font-size:inherit;background:#F8D7D7;color:#8A1C1C;border-radius:4px;padding:0 4px;font-weight:700}'
    + '.aa-seg{display:inline-flex;border:1px solid #C3D2CB;border-radius:10px;overflow:hidden}.aa-seg button{border:none;background:#fff;font:inherit;font-size:12px;font-weight:700;padding:7px 12px;cursor:pointer;color:var(--text2,#5F6F69)}.aa-seg button.on{background:var(--green,#0F6E5C);color:#fff}'
    + '.aa-tbl-wrap{overflow:auto;max-height:70vh;border:1px solid #DCE6E0;border-radius:12px;background:#fff;margin-bottom:10px}'
    + '.aa-tbl{border-collapse:collapse;font-size:12px;min-width:1150px;width:100%}'
    + '.aa-tbl th{position:sticky;top:0;z-index:1;background:#E3F2EC;text-align:left;padding:8px;white-space:nowrap;border-bottom:1px solid #DCE6E0;font-weight:700}'
    + '.aa-tbl td{padding:7px 8px;border-top:1px solid #EEF2F0;vertical-align:top;line-height:1.4}'
    + '.aa-tbl tr{cursor:pointer}.aa-tbl tbody tr:hover td{background:#F7FAF9}'
    + '.aa-tbl td.hl,.aa-tbl tbody tr:hover td.hl{background:#F8D7D7;color:#8A1C1C;font-weight:700}'
    + '.aa-tbl .nw{white-space:nowrap}.aa-tbl .st{font-weight:700;white-space:nowrap}'
    + '.aa-st-Worked{color:#0F6E5C}.aa-st-On-leave,.aa-st-Half-day,.aa-st-Estate-trip{color:#1F63B0}.aa-st-Worked-on-leave-day{color:#854F0B}.aa-st-Not-in{color:#A32D2D}.aa-st-Not-in-yet,.aa-st-Day-off{color:#70827D}'
    + '.am-tiles{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 14px}.am-t{flex:1 1 0;min-width:110px;background:#fff;border:1px solid #DCE6E0;border-radius:12px;padding:10px 12px}.am-t b{display:block;font-size:19px;color:#111C18}.am-t span{font-size:11.5px;color:#5F6F69}.am-t.bad{background:#FBE9E9;border-color:#F0C4C4}.am-t.bad b{color:#A32D2D}'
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
    try { A.profiles = (await req('GET', 'profiles?select=email,full_name,opispro_user_id,role&order=full_name.asc&limit=500')) || []; }
    catch (e) { try { A.profiles = (await req('GET', 'profiles?select=email,full_name,role&order=full_name.asc&limit=500')) || []; } catch (e2) { A.profiles = []; } }
    // 📺 the Event Hall TV account isn't staff: never in the report or tester picker.
    A.profiles = A.profiles.filter(function (p) { return p.role !== 'board'; });
    try {
      var sp = (await req('GET', 'attendance_special_days?order=day.asc')) || [];
      A.specials = {}; sp.forEach(function (x) { A.specials[x.day] = x; });
    } catch (e) { A.specials = {}; }
    try { A.pending = (await req('GET', 'attendance_events?status=eq.pending&order=at.asc&limit=500')) || []; } catch (e) { A.pending = []; }
    await loadDay();
    render();
  };
  async function loadDay() {
    A.ctx = await loadRange(A.day, A.day);
    A.events = A.ctx.events;
  }
  // Everything a range of days needs, from one set of requests:
  // taps, leave (OPISPRO), estate trips, personal Time Off and Out for Work.
  // who (optional, the staff web): { email, name } — only that person's records.
  async function loadRange(f, t, who) {
    var a = new Date(f + 'T00:00:00'), z = new Date(t + 'T00:00:00'); z.setDate(z.getDate() + 1);
    var range = '=gte.' + encodeURIComponent(a.toISOString()), rangeEnd = '=lt.' + encodeURIComponent(z.toISOString());
    var ctx = { events: [], leaves: {}, estate: {}, personal: {}, work: {} };
    var mine = who ? '&staff_email=eq.' + encodeURIComponent(who.email) : '';
    var mineOr = who ? '&or=' + encodeURIComponent('(staff_email.ilike."' + who.email.replace(/"/g, '') + '",staff_name.ilike."' + (who.name || who.email).replace(/"/g, '') + '")') : '';
    try { ctx.events = (await req('GET', 'attendance_events?at' + range + '&at' + rangeEnd + mine + '&order=at.asc&limit=20000')) || []; } catch (e) {}
    ctx.leaves = await leavesFor(f, Math.round((z - a) / 86400000));
    function put(map, day, email, row) { ((map[day] = map[day] || {})[email] = map[day][email] || []).push(row); }
    function emailOf(r) {
      if (r.staff_email) return r.staff_email.toLowerCase();
      var p = A.profiles.find(function (x) { return (x.full_name || '').toLowerCase().trim() === (r.staff_name || '').toLowerCase().trim(); });
      return p && p.email ? p.email.toLowerCase() : '';
    }
    try {
      ((await req('GET', 'estate_trips?trip_date=gte.' + f + '&trip_date=lte.' + t + mineOr + '&limit=2000')) || []).forEach(function (r) {
        var em = emailOf(r); if (em) ((ctx.estate[r.trip_date] = ctx.estate[r.trip_date] || {})[em] = r);
      });
    } catch (e) {}
    try {
      ((await req('GET', 'time_off_records?time_out' + range + '&time_out' + rangeEnd + mineOr + '&entry_type=neq.voided&entry_type=neq.cancel_pending&order=time_out.asc&limit=5000')) || []).forEach(function (r) {
        var em = emailOf(r); if (em) put(ctx.personal, ymd(new Date(r.time_out)), em, r);
      });
    } catch (e) {}
    try {
      ((await req('GET', 'work_outings?time_out' + range + '&time_out' + rangeEnd + mineOr + '&entry_type=neq.voided&order=time_out.asc&limit=5000')) || []).forEach(function (r) {
        if (new Date(r.time_out).getTime() > Date.now()) return; // planned, not started
        var em = emailOf(r); if (em) put(ctx.work, ymd(new Date(r.time_out)), em, r);
      });
    } catch (e) {}
    return ctx;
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
  // ☰ List / ▦ Table (the download's columns, on screen, for a date range)
  async function loadTable() {
    var f = A.day, t = A.to && A.to >= A.day ? A.to : A.day;
    if (t > ymd()) t = ymd();
    if (f > t) f = t;
    A.tctx = await loadRange(f, t); A.tfrom = f; A.tto = t;
  }
  window.attAdminView = async function (v) {
    A.view = v;
    if (v === 'table') { var b = box(); if (b && !A.tctx) document.getElementById('aa-body').innerHTML = '<div class="aa-note" style="padding:14px;">Loading…</div>'; await loadTable(); }
    render();
  };
  window.attAdminRange = async function (which, v) {
    if (!v) return;
    if (which === 'from') { A.day = v; if (A.to && A.to < v) A.to = v; await loadDay(); }
    else A.to = v;
    await loadTable(); render();
  };
  // This month / Last month shortcut, and the Staff filter.
  window.attAdminMonth = async function (which) {
    if (!which) return;
    var n = new Date(), first = new Date(n.getFullYear(), n.getMonth() - (which === 'last' ? 1 : 0), 1);
    var last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    A.day = ymd(first); A.to = ymd(last);
    await loadDay(); await loadTable(); render();
  };
  window.attAdminStaff = function (email) { A.staff = email; render(); };
  // A row in the table → that person's day in the list, with the timeline open.
  window.attAdminOpenDay = async function (day, email) {
    A.view = 'list'; A.day = day; A.open[email] = true; await loadDay(); render();
  };

  // The 📋 Day report (list, table, download) is for the laptop only; on a
  // phone the screen has ⏳ To confirm and ⚙ Settings.
  var LAPTOP = window.matchMedia ? window.matchMedia('(min-width: 960px)') : { matches: true };
  function isLaptop() { return LAPTOP.matches; }
  if (LAPTOP.addEventListener) LAPTOP.addEventListener('change', function () { if (A.settings && box()) render(); });
  function render() {
    var b = box(); if (!b) return;
    var s = A.settings;
    if (!isLaptop() && A.tab === 'day') A.tab = A.pending.length ? 'confirm' : 'settings';
    var statusChip = s.status === 'everyone' ? '<span class="aa-chip aa-ok">Live for everyone</span>' : s.status === 'testers' ? '<span class="aa-chip aa-amb">Trial · ' + (s.testers || []).length + ' tester' + ((s.testers || []).length === 1 ? '' : 's') + '</span>' : '<span class="aa-chip aa-grey">Off</span>';
    b.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;"><div><div style="font-size:12px;font-weight:700;color:var(--text2);letter-spacing:.06em;text-transform:uppercase;">Attendance</div><div class="aa-note">Clock In / Out by phone location</div></div>' + statusChip + '</div>'
      + '<div class="aa-tabs">' + (isLaptop() ? '<button class="' + (A.tab === 'day' ? 'on' : '') + '" onclick="attAdminTab(\'day\')">📋 Day</button>' : '')
      + '<button class="' + (A.tab === 'confirm' ? 'on' : '') + '" onclick="attAdminTab(\'confirm\')">⏳ To confirm' + (A.pending.length ? ' (' + A.pending.length + ')' : '') + '</button>'
      + '<button class="' + (A.tab === 'settings' ? 'on' : '') + '" onclick="attAdminTab(\'settings\')">⚙ Settings</button></div>'
      + (isLaptop() ? '' : '<div class="aa-note" style="margin:-4px 0 10px;">📋 The attendance report is on the laptop (admin page on a computer).</div>')
      + '<div id="aa-body"></div>';
    var body = document.getElementById('aa-body');
    if (A.tab === 'day') body.innerHTML = dayHtml();
    else if (A.tab === 'confirm') body.innerHTML = confirmHtml();
    else { body.innerHTML = settingsHtml(); afterSettings(); }
  }

  // ── rules ──
  // Who is listed: the testers (trial) or everyone, plus anyone with a tap.
  function baseRoster() {
    var s = A.settings, list = [];
    if (s.status === 'testers') list = (s.testers || []).map(function (e) { return e.toLowerCase(); });
    else if (s.status === 'everyone') list = A.profiles.map(function (p) { return (p.email || '').toLowerCase(); }).filter(Boolean);
    return list;
  }
  // Mon–Sat are work days and Sunday isn't; a special day (Settings) can
  // make a day a company day off, a make-up working day or an early finish.
  // (No guessing public holidays: add them as a company day off.)
  function dayInfo(day) {
    var sp = A.specials[day], dow = new Date(day + 'T00:00:00').getDay();
    var working = sp && sp.kind === 'day_off' ? false : sp && sp.kind === 'working' ? true : dow !== 0;
    var note = sp && sp.kind === 'day_off' ? 'Company day off' + (sp.note ? ': ' + sp.note : '') : dow === 0 && !working ? 'Sunday' : sp && sp.kind === 'working' ? 'Make-up working day' + (sp.note ? ': ' + sp.note : '') : '';
    var end = dow === 6 ? SAT_END : END;
    if (sp && sp.kind === 'early' && sp.end_time) { var p = sp.end_time.split(':'); end = parseInt(p[0], 10) * 60 + parseInt(p[1], 10); note = 'Early finish ' + clock(new Date(day + 'T' + sp.end_time.slice(0, 5) + ':00')) + (sp.note ? ': ' + sp.note : ''); }
    return { working: working, note: note, end: end };
  }
  function span(a, b) { return clock(a) + '–' + (b ? clock(b) : 'still out'); }
  function overlapMin(a1, a2, b1, b2) { var o = Math.min(a2, b2) - Math.max(a1, b1); return o > 0 ? o / 60000 : 0; }
  var STATUS_CLS = { 'Worked': 'aa-ok', 'On leave': 'aa-blue', 'Half day': 'aa-blue', 'Estate trip': 'aa-blue', 'Worked on leave day': 'aa-amb', 'Not in': 'aa-no', 'Not in yet': 'aa-grey', 'Day off': 'aa-grey' };
  // One person's day, for the Day view and the Excel download alike.
  // flags: [{ text, cells: ['in'|'out'|'lunch'|'leave'|'personal'|'work'] }]
  function personDay(day, email, ctx) {
    var info = dayInfo(day), today = ymd(), isToday = day === today;
    var evs = ((ctx.events || []).filter(function (e) { return e.staff_email === email && ymd(new Date(e.at)) === day; })).filter(function (e) { return e.status !== 'rejected'; });
    var allEvs = (ctx.events || []).filter(function (e) { return e.staff_email === email && ymd(new Date(e.at)) === day; });
    var lv = (ctx.leaves[day] || {})[email], trip = (ctx.estate[day] || {})[email];
    var personal = ((ctx.personal[day] || {})[email]) || [], work = ((ctx.work[day] || {})[email]) || [];
    var inE = evs.find(function (e) { return e.kind === 'clock_in'; }), outE = evs.filter(function (e) { return e.kind === 'clock_out'; }).pop();
    var nowM = mins(new Date()), dayOver = day < today || (isToday && nowM >= info.end);
    var r = { day: day, email: email, name: nameOf(email), evs: allEvs, lv: lv, trip: trip, inE: inE, outE: outE, flags: [], info: [], lunch: [], personal: [], work: [], worked: null, trial: allEvs.some(function (e) { return e.trial; }) };
    // Leave / trip text
    r.leaveText = trip && !(lv && lv.type === 'FULL') ? '🚙 Estate trip · ' + (trip.estate_name || '') : lv ? (lv.type === 'FULL' ? 'Full day' : lv.type === 'HOURLY' ? 'Hourly' : lv.type) + ' · ' + lv.label : '';
    // Lunch from the taps
    var ls = null;
    evs.forEach(function (e) {
      if (e.kind === 'lunch_out' || e.kind === 'switch_lunch') ls = new Date(e.at);
      if (e.kind === 'lunch_back' && ls) { r.lunch.push([ls, new Date(e.at)]); ls = null; }
    });
    if (ls) r.lunch.push([ls, null]);
    // Personal Time Off and Out for Work from their own records
    personal.forEach(function (p) {
      var a = new Date(p.time_out), b = p.time_in ? new Date(p.time_in) : null;
      var waiting = !b && p.fix_status === 'pending' && p.fix_time_in;
      if (waiting) b = new Date(p.fix_time_in); // forgot I'm Back: the time they asked HR for
      var mn = b ? (p.duration_minutes != null ? p.duration_minutes : clockMin(a, b)) : null;
      var ch = mn != null ? charged(mn) : null;
      r.personal.push({ a: a, b: b, text: span(a, b) + (mn != null ? ' · ' + dur(mn) + (ch != null && ch !== mn ? ' (' + Math.round(ch / 60) + 'h charged)' : '') : '') + (p.reason ? ' · ' + p.reason : '') + (p.entry_type === 'backfilled' ? ' · 📝 logged later' : '')
        + (waiting ? ' · ⏳ Time In waiting for HR' : p.fix_status === 'approved' ? ' · ✓ Time In fixed by HR' : '') });
    });
    work.forEach(function (w) {
      var a = new Date(w.time_out), b = w.time_in ? new Date(w.time_in) : null;
      r.work.push({ a: a, b: b, text: span(a, b) + (b ? ' · ' + dur((b - a) / 60000) : '') + (w.purpose ? ' · ' + w.purpose : '') });
    });
    // Worked: clock in -> clock out (or now, today), minus lunch and personal
    if (inE) {
      var end = outE ? new Date(outE.at) : isToday ? new Date() : null;
      if (end) {
        var s0 = new Date(inE.at), w = (end - s0) / 60000;
        r.lunch.forEach(function (l) { w -= overlapMin(s0, end, l[0], l[1] || end); });
        r.personal.forEach(function (p) { w -= overlapMin(s0, end, p.a, p.b || end); });
        r.worked = Math.max(0, w);
      }
    }
    // Status
    var full = lv && lv.type === 'FULL';
    if (full) r.status = inE ? 'Worked on leave day' : 'On leave';
    else if (trip) r.status = 'Estate trip';
    else if (lv && (lv.type === 'AM' || lv.type === 'PM')) r.status = 'Half day';
    else if (inE) r.status = 'Worked';
    else if (!info.working) r.status = 'Day off';
    else r.status = dayOver ? 'Not in' : 'Not in yet';
    // Info chips (blue, not flags)
    if (lv) r.info.push(lv.label === 'Event Day Off' ? '🏆 Event Day Off' : '🌴 ' + (lv.type === 'FULL' ? 'On leave' : lv.type === 'HOURLY' ? 'Hourly leave' : lv.type + ' leave') + ' · ' + lv.label);
    if (trip && !full) r.info.push('🚙 Estate trip · ' + (trip.estate_name || ''));
    if (personal.some(function (p) { return p.entry_type === 'backfilled'; })) r.info.push('📝 Logged later');
    if (inE && inE.status === 'approved') r.info.push('✓ In confirmed by HR');
    // Flags (red). None on an estate trip or a day off; full leave only flags coming in.
    function flag(text, cells) { r.flags.push({ text: text, cells: cells || [] }); }
    if (full) { if (inE) flag('Clocked in on a leave day', ['leave', 'in']); return r; }
    if (trip || !info.working) return r;
    if (r.status === 'Not in') { flag('Not in', ['in']); return r; }
    var start = lv && lv.type === 'AM' ? PM_START : START, endM = lv && lv.type === 'PM' ? Math.min(AM_END, info.end) : info.end;
    if (allEvs.some(function (e) { return e.status === 'pending'; })) flag('Waiting for HR', inE && inE.status === 'pending' ? ['in'] : []);
    if (inE && mins(inE.at) > start) flag('Late ' + dur(mins(inE.at) - start), ['in']);
    if (!inE && dayOver) flag('Not in', ['in']);
    r.lunch.forEach(function (l) {
      if (mins(l[0]) < LUNCH_FROM || mins(l[0]) >= LUNCH_TO) flag('Lunch outside 11–2', ['lunch']);
      if (l[1]) {
        var m = (l[1] - l[0]) / 60000;
        var rm = Math.round(m); // judge the same whole minutes the report shows (90m 20s reads "1h 30m", within the limit)
        if (rm > LUNCH_MIN) flag('Long lunch +' + (rm - LUNCH_MIN) + ' min', ['lunch']);
        else if (mins(l[1]) > LUNCH_TO) flag('Back from lunch after 2:00', ['lunch']);
      } else if (dayOver) flag('No back from lunch', ['lunch']);
    });
    var away = false;
    evs.forEach(function (e) {
      if (e.kind === 'leave_work' || e.kind === 'leave_personal' || e.kind === 'lunch_out' || e.kind === 'switch_lunch') away = true;
      if (e.kind === 'back' || e.kind === 'lunch_back') away = false;
      if (e.kind === 'switch_work') flag('Personal → Work' + (e.distance_m != null ? ' (' + fmtDist(e.distance_m) + ' away)' : ''), ['work']);
      if (e.location === 'outside' && e.reason && e.kind !== 'clock_out' && e.reason !== 'As planned') flag((KIND[e.kind] || e.kind) + ' outside', e.kind.indexOf('personal') !== -1 ? ['personal'] : e.kind.indexOf('work') !== -1 ? ['work'] : []);
    });
    if (outE) {
      if (outE.location !== 'office' && outE.reason) flag('Clocked out outside: ' + outE.reason, ['out']);
      if (away && outE.location !== 'office') flag('No return to office', ['out']);
      if (mins(outE.at) < endM) flag('Left early ' + dur(endM - mins(outE.at)), ['out']);
    } else if (inE && dayOver) flag('No clock out', ['out']);
    return r;
  }
  function hl(r, cell) { return r.flags.some(function (f) { return f.cells.indexOf(cell) !== -1; }); }
  function lunchText(r) { return r.lunch.map(function (l) { return span(l[0], l[1]) + (l[1] ? ' (' + dur((l[1] - l[0]) / 60000) + ')' : ''); }).join(' / '); }
  function daysIn(f, t) { var out = [], d = new Date(f + 'T00:00:00'), z = new Date(t + 'T00:00:00'); while (d <= z) { out.push(ymd(d)); d.setDate(d.getDate() + 1); } return out; }
  // Everyone to list for a day: the roster on work days, plus anyone with
  // a tap, a leave, an estate trip or a Time Off / Out for Work that day.
  function rowsFor(day, ctx) {
    var info = dayInfo(day), list = info.working ? baseRoster().slice() : [];
    function add(em) { if (em && list.indexOf(em) === -1) list.push(em); }
    ctx.events.forEach(function (e) { if (ymd(new Date(e.at)) === day) add(e.staff_email); });
    [ctx.leaves[day], ctx.estate[day], ctx.personal[day], ctx.work[day]].forEach(function (m) { Object.keys(m || {}).forEach(function (em) { if (baseRoster().indexOf(em) !== -1 || A.settings.status === 'everyone') add(em); }); });
    return list.map(function (em) { return personDay(day, em, ctx); }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  // ── 📋 Day ──
  function dayHtml() {
    if (A.view === 'table' && A.tctx) return tableHtml();
    var info = dayInfo(A.day), rows = rowsFor(A.day, A.ctx);
    var counts = countsOf(rows);
    var shown = rows.filter(inFilter);
    function red(on, t) { return on ? '<span class="aa-hl">' + esc(t) + '</span>' : esc(t); }
    var html = '<div class="aa-bar">' + viewSwitch() + '<input type="date" class="aa-in" value="' + A.day + '" onchange="attAdminDay(this.value)">'
      + (info.note ? '<span class="aa-chip aa-grey">' + esc(info.note) + '</span>' : '') + '</div>'
      + pillsHtml(counts);
    if (!rows.length) html += '<div class="aa-card aa-note">No one to show yet. Add testers in ⚙ Settings, or switch attendance to Everyone.</div>';
    else html += '<div class="aa-card" style="padding:4px 14px;">' + (shown.length ? shown.map(function (r) {
      var ini = r.name.split(' ').filter(Boolean).slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join('');
      var parts = [];
      if (r.inE) {
        parts.push('In ' + red(hl(r, 'in'), clock(r.inE.at)));
        if (r.outE) parts.push('Out ' + red(hl(r, 'out'), clock(r.outE.at)));
        else if (hl(r, 'out')) parts.push(red(true, 'No clock out'));
      }
      if (r.lunch.length) parts.push(red(hl(r, 'lunch'), 'Lunch ' + r.lunch.map(function (l) { return l[1] ? dur((l[1] - l[0]) / 60000) : 'from ' + clock(l[0]); }).join(' + ')));
      if (r.personal.length) parts.push(red(hl(r, 'personal'), '🚶 Personal ' + r.personal.map(function (p) { return p.b ? dur(clockMin(p.a, p.b)) : 'since ' + clock(p.a); }).join(' + ')));
      if (r.work.length) parts.push(red(hl(r, 'work'), '💼 Work ' + r.work.map(function (w) { return w.b ? dur((w.b - w.a) / 60000) : 'since ' + clock(w.a); }).join(' + ')));
      if (r.worked != null) parts.push(dur(r.worked) + ' worked');
      var sub = parts.length ? parts.join(' · ') : esc(r.status === 'Not in' ? 'No clock-in, no leave in OPISPRO' : r.status === 'Not in yet' ? 'Not clocked in yet' : r.status === 'Estate trip' ? 'Estate trip' : r.status);
      var chips = r.info.map(function (t) { return '<span class="aa-chip aa-blue">' + esc(t) + '</span>'; }).join('')
        + r.flags.map(function (f) { return '<span class="aa-chip aa-no">' + esc(f.text === 'Not in' ? '✕ Not in · no leave found' : f.text) + '</span>'; }).join('');
      if (!chips) chips = r.status === 'Worked' ? '<span class="aa-chip aa-ok">✓ OK</span>' : '<span class="aa-chip aa-grey">—</span>';
      var items = r.evs.map(function (e) {
        var planned = e.location === 'not_checked' && e.reason === 'As planned';
        var where = e.location === 'office' ? '📍 Office · ' + e.distance_m + ' m' : e.location === 'outside' ? '📍 ' + fmtDist(e.distance_m) : planned ? '📅 as planned · no location' : e.location === 'not_checked' ? 'from outside' : e.distance_m != null ? '? ' + fmtDist(e.distance_m) + ' (± ' + e.accuracy_m + ' m)' : '? unknown';
        return { at: new Date(e.at), html: '<div><span class="t">' + clock(e.at) + '</span><span style="flex:1;">' + esc(KIND[e.kind] || e.kind) + (e.purpose ? ' · ' + esc(e.purpose) : '') + (e.reason && !planned ? ' · “' + esc(e.reason) + '”' : '') + '</span><span class="aa-note">' + esc(where) + (e.status !== 'ok' ? ' · ' + e.status : '') + '</span>'
          + '<button class="aa-del" title="Remove this entry" onclick="event.stopPropagation();attAdminRemove(' + e.id + ')">🗑</button></div>' };
      }).concat(r.personal.filter(function (p) { return /logged later/.test(p.text); }).map(function (p) {
        return { at: p.a, html: '<div><span class="t">' + clock(p.a) + '</span><span style="flex:1;">📝 Logged later · Personal ' + esc(p.text.replace(' · 📝 logged later', '')) + '</span><span class="aa-note">no location</span><span style="width:26px;"></span></div>' };
      })).sort(function (x, y) { return x.at - y.at; });
      var tl = A.open[r.email] ? '<div class="aa-tl">' + (items.length ? items.map(function (x) { return x.html; }).join('') : '<div class="aa-note">No taps today.</div>') + '</div>' : '';
      return '<div class="aa-row" onclick="attAdminToggle(\'' + esc(r.email) + '\')"><div class="aa-av">' + esc(ini) + '</div><div class="aa-n"><b>' + esc(r.name) + '</b><span>' + sub + '</span></div><div class="aa-chips">' + chips + '</div></div>' + tl;
    }).join('') : '<div class="aa-note" style="padding:12px 0;">Nothing in this filter.</div>') + '</div>';
    var monthStart = A.day.slice(0, 8) + '01';
    html += '<div class="aa-card"><div class="aa-lbl" style="margin-top:0;">Download (Excel)</div><div class="aa-bar" style="margin:0;">From <input type="date" class="aa-in" id="aa-csv-from" value="' + monthStart + '"> to <input type="date" class="aa-in" id="aa-csv-to" value="' + A.day + '"><button class="aa-btn" onclick="attAdminCsv()">⬇ Download</button></div><div class="aa-note" style="margin-top:6px;">One row per person per day. The time behind each flag is highlighted in red.</div></div>';
    return html;
  }
  function isLeave(r) { return r.status === 'On leave' || r.status === 'Half day' || r.status === 'Estate trip'; }
  function isOutside(r) { return r.evs.some(function (e) { return e.location === 'outside' || e.location === 'unknown' || e.location === 'unclear'; }); }
  function inFilter(r) {
    if (A.filter === 'flagged') return r.flags.length;
    if (A.filter === 'notin') return r.status === 'Not in';
    if (A.filter === 'leave') return isLeave(r);
    if (A.filter === 'outside') return isOutside(r);
    return true;
  }
  function countsOf(rows) {
    var c = { all: rows.length, flagged: 0, notin: 0, leave: 0, outside: 0 };
    rows.forEach(function (r) { if (r.flags.length) c.flagged++; if (r.status === 'Not in') c.notin++; if (isLeave(r)) c.leave++; if (isOutside(r)) c.outside++; });
    return c;
  }
  function pillsHtml(counts) {
    return '<div class="aa-bar">' + [['all', 'All'], ['flagged', 'Flagged'], ['notin', 'Not in'], ['leave', '🌴 On leave / trip'], ['outside', '📍 Outside / unknown']].map(function (p) {
      return '<button class="aa-pill' + (A.filter === p[0] ? ' on' : '') + '" onclick="attAdminFilter(\'' + p[0] + '\')">' + p[1] + ' ' + counts[p[0]] + '</button>';
    }).join('') + '</div>';
  }
  function viewSwitch() {
    return '<span class="aa-seg"><button class="' + (A.view !== 'table' ? 'on' : '') + '" onclick="attAdminView(\'list\')">☰ List</button><button class="' + (A.view === 'table' ? 'on' : '') + '" onclick="attAdminView(\'table\')">▦ Table</button></span>';
  }
  // ▦ Table: the same columns as the download, flagged cells in red.
  function tableHtml() {
    var rows = [];
    daysIn(A.tfrom, A.tto).forEach(function (d) { rows = rows.concat(rowsFor(d, A.tctx)); });
    // Staff dropdown: everyone who appears in these dates.
    var people = {}; rows.forEach(function (r) { people[r.email] = r.name; });
    var opts = Object.keys(people).sort(function (a, b) { return people[a].localeCompare(people[b]); });
    if (A.staff && !people[A.staff]) A.staff = '';
    if (A.staff) rows = rows.filter(function (r) { return r.email === A.staff; });
    var counts = countsOf(rows), shown = rows.filter(inFilter);
    var n = new Date(), thisM = ymd(new Date(n.getFullYear(), n.getMonth(), 1)), lastM = ymd(new Date(n.getFullYear(), n.getMonth() - 1, 1));
    var monthSel = A.tfrom === thisM ? 'this' : A.tfrom === lastM && A.tto === ymd(new Date(n.getFullYear(), n.getMonth(), 0)) ? 'last' : '';
    var html = '<div class="aa-bar">' + viewSwitch()
      + '<select class="aa-in" onchange="attAdminStaff(this.value)"><option value="">All staff</option>' + opts.map(function (e) { return '<option value="' + esc(e) + '"' + (A.staff === e ? ' selected' : '') + '>' + esc(people[e]) + '</option>'; }).join('') + '</select>'
      + '<select class="aa-in" onchange="attAdminMonth(this.value)"><option value=""' + (monthSel ? '' : ' selected') + '>Dates…</option><option value="this"' + (monthSel === 'this' ? ' selected' : '') + '>This month</option><option value="last"' + (monthSel === 'last' ? ' selected' : '') + '>Last month</option></select>'
      + 'From <input type="date" class="aa-in" value="' + A.tfrom + '" max="' + ymd() + '" onchange="attAdminRange(\'from\', this.value)">'
      + ' to <input type="date" class="aa-in" value="' + A.tto + '" max="' + ymd() + '" onchange="attAdminRange(\'to\', this.value)">'
      + '<button class="aa-btn ghost" style="padding:7px 12px;" onclick="attAdminCsvRange()">⬇ Download</button></div>'
      + (A.staff ? totalsHtml(rows) : '')
      + pillsHtml(counts);
    if (!shown.length) return html + '<div class="aa-card aa-note">Nothing to show for these dates' + (A.filter !== 'all' ? ' in this filter' : '') + '.</div>';
    var cols = COLS, skip = A.staff ? 1 : -1; // one person chosen: no Staff Name column
    html += '<div class="aa-tbl-wrap"><table class="aa-tbl"><thead><tr>' + cols.map(function (c, j) { return j === skip ? '' : '<th>' + esc(c.h) + '</th>'; }).join('') + '</tr></thead><tbody>'
      + shown.map(function (r) {
        var v = reportRows(r);
        var dd = new Date(r.day + 'T00:00:00'); v[0] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dd.getDay()] + ' ' + dd.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dd.getMonth()];
        return '<tr onclick="attAdminOpenDay(\'' + r.day + '\',\'' + esc(r.email) + '\')">' + cols.map(function (c, j) {
          if (j === skip) return '';
          var cls = [];
          if (c.cell && hl(r, c.cell)) cls.push('hl');
          if (j === 2) cls.push('st aa-st-' + String(v[j]).replace(/ /g, '-'));
          if (j === 0 || j === 1 || j === 4 || j === 5 || j === 6 || j === 9) cls.push('nw');
          return '<td class="' + cls.join(' ') + '">' + esc(v[j]).replace(/\n/g, '<br>') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>'
      + '<div class="aa-note">' + shown.length + ' row' + (shown.length === 1 ? '' : 's') + ' · the time behind each flag is in red · tap a row to see that person’s taps.</div>';
    return html;
  }
  // One line of totals for the chosen person and dates; problems in red.
  function totalsHtml(rows) {
    var t = { worked: 0, late: 0, lateMin: 0, early: 0, lunch: 0, notin: 0, leave: 0, half: 0, estate: 0, personal: 0, mins: 0 };
    rows.forEach(function (r) {
      if (r.inE) t.worked++;
      if (r.status === 'On leave') t.leave++;
      if (r.status === 'Half day') t.half++;
      if (r.status === 'Estate trip') t.estate++;
      if (r.worked != null) t.mins += r.worked;
      r.flags.forEach(function (f) {
        if (/^Late /.test(f.text)) { t.late++; var mm = /(\d+)h (\d+)m/.exec(f.text); t.lateMin += mm ? +mm[1] * 60 + +mm[2] : parseInt(f.text.replace(/\D+/g, ''), 10) || 0; }
        if (/^Left early/.test(f.text)) t.early++;
        if (/^Long lunch|^Lunch outside|^Back from lunch|^No back from lunch/.test(f.text)) t.lunch++;
        if (f.text === 'Not in') t.notin++;
      });
      (((A.tctx.personal[r.day] || {})[r.email]) || []).forEach(function (p) {
        if (p.time_in) t.personal += charged(p.duration_minutes != null ? p.duration_minutes : clockMin(p.time_out, p.time_in));
      });
    });
    function item(label, val, bad) { return '<span style="white-space:nowrap;' + (bad ? 'background:#F8D7D7;color:#8A1C1C;font-weight:700;border-radius:6px;padding:2px 7px;' : '') + '">' + label + ' <b>' + val + '</b></span>'; }
    var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var fa = new Date(A.tfrom + 'T00:00:00'), ta = new Date(A.tto + 'T00:00:00');
    var when = A.tfrom === A.tto ? fa.getDate() + ' ' + MON[fa.getMonth()] + ' ' + fa.getFullYear()
      : fa.getMonth() === ta.getMonth() && fa.getFullYear() === ta.getFullYear() ? fa.getDate() + '–' + ta.getDate() + ' ' + MON[ta.getMonth()] + ' ' + ta.getFullYear()
      : fa.getDate() + ' ' + MON[fa.getMonth()] + ' – ' + ta.getDate() + ' ' + MON[ta.getMonth()] + ' ' + ta.getFullYear();
    var who = nameOf(A.staff);
    return '<div class="aa-card" style="display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;font-size:12.5px;">'
      + '<b style="font-size:13.5px;">' + esc(who) + '</b><span class="aa-note">' + esc(when) + '</span>'
      + item('Days worked', t.worked) + item('Late', t.late ? t.late + '× · ' + t.lateMin + ' min' : '0', t.late)
      + item('Left early', t.early, t.early) + item('Lunch issues', t.lunch, t.lunch) + item('Not in', t.notin, t.notin)
      + item('Leave', t.leave) + item('Half days', t.half) + item('Estate trips', t.estate)
      + item('Personal Time Off', Math.round(t.personal / 60) + 'h') + item('Hours worked', dur(t.mins)) + '</div>';
  }
  window.attAdminCsvRange = function () {
    var f = document.createElement('input'), t = document.createElement('input');
    f.id = 'aa-csv-from'; t.id = 'aa-csv-to'; f.value = A.tfrom; t.value = A.tto; f.type = t.type = 'hidden';
    document.body.appendChild(f); document.body.appendChild(t);
    var go = attAdminCsv(); go.finally(function () { f.remove(); t.remove(); });
    return go;
  };
  window.attAdminToggle = function (email) { A.open[email] = !A.open[email]; render(); };
  // 🗑 Remove one wrong entry (e.g. a tap that shouldn't have been saved).
  window.attAdminRemove = async function (id) {
    var e = A.events.find(function (x) { return x.id === id; });
    if (!e) return;
    if (!confirm('Remove this entry?\n\n' + nameOf(e.staff_email) + ' · ' + (KIND[e.kind] || e.kind) + ' at ' + clock(e.at) + '\n\nThe day’s flags are worked out again without it. This can’t be undone.')) return;
    try {
      await req('DELETE', 'attendance_events?id=eq.' + id);
      A.events = A.events.filter(function (x) { return x.id !== id; });
      A.ctx.events = A.events;
      A.pending = A.pending.filter(function (x) { return x.id !== id; });
      render();
    } catch (err) { alert('Could not remove it. Please try again.'); }
  };

  // ── ⬇ Download: Excel with the flagged cells in red ──
  var COLS = [
    { h: 'Date', w: 12 }, { h: 'Staff Name', w: 22 }, { h: 'Status', w: 18 }, { h: 'Leave / Trip', w: 26, cell: 'leave' },
    { h: 'Clock In', w: 10, cell: 'in' }, { h: 'Clock Out', w: 10, cell: 'out' }, { h: 'Lunch', w: 24, cell: 'lunch' },
    { h: 'Personal Time Off', w: 38, cell: 'personal' }, { h: 'Out for Work', w: 38, cell: 'work' }, { h: 'Worked', w: 9 }, { h: 'Flags', w: 30 }
  ];
  function reportRows(r) {
    return [new Date(r.day + 'T00:00:00').toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' }), r.name, r.status, r.leaveText,
      r.inE ? clock(r.inE.at) : '', r.outE ? clock(r.outE.at) : '', lunchText(r),
      r.personal.map(function (p) { return p.text; }).join(' / '), r.work.map(function (w) { return w.text; }).join(' / '),
      r.worked != null ? dur(r.worked) : '', r.flags.map(function (f) { return f.text; }).join('\n')];
  }
  var excelLoading = null;
  function loadExcel() {
    if (window.ExcelJS) return Promise.resolve();
    if (excelLoading) return excelLoading;
    excelLoading = new Promise(function (resolve, reject) {
      var js = document.createElement('script'); js.src = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
      js.onload = resolve; js.onerror = function () { excelLoading = null; reject(new Error('ExcelJS')); }; document.head.appendChild(js);
    });
    return excelLoading;
  }
  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob), el = document.createElement('a');
    el.href = url; el.download = name; document.body.appendChild(el); el.click(); el.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  window.attAdminCsv = async function () {
    var f = document.getElementById('aa-csv-from').value, t = document.getElementById('aa-csv-to').value;
    if (!f || !t || f > t) { alert('Please choose a valid date range.'); return; }
    if (t > ymd()) t = ymd();
    var ctx = await loadRange(f, t), rows = [];
    daysIn(f, t).forEach(function (d) { rows = rows.concat(rowsFor(d, ctx)); });
    if (A.view === 'table' && A.staff) rows = rows.filter(function (r) { return r.email === A.staff; });
    var trialCol = A.settings.status !== 'everyone';
    var cols = COLS.concat(trialCol ? [{ h: 'Trial', w: 7 }] : []);
    var data = rows.map(function (r) { var v = reportRows(r); if (trialCol) v.push(r.trial ? 'Yes' : ''); return v; });
    var name = 'attendance-' + (A.view === 'table' && A.staff ? nameOf(A.staff).replace(/[^A-Za-z0-9]+/g, '-') + '-' : '') + f + (t !== f ? '-to-' + t : '');
    await writeReport(rows, cols, data, name);
  };
  async function writeReport(rows, cols, data, name) {
    try {
      await loadExcel();
      var wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Attendance', { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.columns = cols.map(function (c) { return { header: c.h, width: c.w }; });
      ws.getRow(1).font = { bold: true };
      ws.getRow(1).eachCell(function (c) { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE3F2EC' } }; });
      rows.forEach(function (r, i) {
        var row = ws.addRow(data[i]);
        row.alignment = { vertical: 'top', wrapText: true };
        cols.forEach(function (c, j) {
          if (c.cell && hl(r, c.cell)) {
            var cell = row.getCell(j + 1);
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8D7D7' } };
            cell.font = { bold: true, color: { argb: 'FF8A1C1C' } };
          }
        });
      });
      var buf = await wb.xlsx.writeBuffer();
      saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name + '.xlsx');
    } catch (e) {
      // Excel library couldn't load: plain CSV (same columns, no colours).
      function q(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
      var lines = [cols.map(function (c) { return c.h; }).join(',')].concat(data.map(function (v) { return v.map(q).join(','); }));
      saveBlob(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' }), name + '.csv');
      alert('Excel couldn’t be prepared just now, so a plain CSV was downloaded instead (same columns, no red highlights).');
    }
  }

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
      + '<div class="aa-note">Mon–Fri 8:00 AM – 4:30 PM (lunch up to 1½ h between 11:00 AM and 2:00 PM) · Sat 8:00 AM – 12:00 PM · Sunday off. <b>Public holidays and company days off:</b> add them below, otherwise staff who didn’t come in show as Not in.</div>'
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

  // ── 📋 My Attendance (staff web: the laptop layout of the staff app) ──
  // Same records, rules and red cells as HR's ▦ Table, for the signed-in
  // person only. Read-only. Shown to whoever the round button is shown to
  // (the testers while on trial), and only on the laptop layout.
  var MY = { from: '', to: '', filter: 'all', ctx: null, who: null, ok: false };
  function myBox() { return document.getElementById('att-my'); }
  function myAllowed(s, email) {
    if (!s || !email) return false;
    if (s.status === 'everyone') return true;
    if (s.status === 'testers') return (s.testers || []).map(function (e) { return String(e).toLowerCase(); }).indexOf(email.toLowerCase()) !== -1;
    return false;
  }
  async function mySetup() {
    var u = me(), email = (u.email || '').toLowerCase();
    try { var s = await req('GET', 'attendance_settings?id=eq.1'); A.settings = s && s[0]; } catch (e) { A.settings = null; }
    MY.ok = myAllowed(A.settings, email);
    var nav = document.getElementById('dsknav-myatt');
    if (nav) nav.style.display = MY.ok ? '' : 'none';
    if (!MY.ok) return false;
    var trial = document.getElementById('dsknav-myatt-trial');
    if (trial) trial.style.display = A.settings.status === 'testers' ? '' : 'none';
    try { A.profiles = (await req('GET', 'profiles?select=email,full_name,opispro_user_id&email=ilike.' + encodeURIComponent(email))) || []; }
    catch (e) { try { A.profiles = (await req('GET', 'profiles?select=email,full_name&email=ilike.' + encodeURIComponent(email))) || []; } catch (e2) { A.profiles = []; } }
    A.profiles = A.profiles.filter(function (x) { return (x.email || '').toLowerCase() === email; }).slice(0, 1);
    if (!A.profiles.length) A.profiles = [{ email: email, full_name: u.name || u.full_name || email }];
    MY.who = { email: email, name: A.profiles[0].full_name || u.name || email };
    try {
      var sp = (await req('GET', 'attendance_special_days?order=day.asc')) || [];
      A.specials = {}; sp.forEach(function (x) { A.specials[x.day] = x; });
    } catch (e) { A.specials = {}; }
    return true;
  }
  if (document.getElementById('dsknav-myatt')) {
    var mySetupRun = function () { mySetup().catch(function () {}); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mySetupRun); else mySetupRun();
  }
  function monthOf(which) {
    var n = new Date(), first = new Date(n.getFullYear(), n.getMonth() - (which === 'last' ? 1 : 0), 1);
    return [ymd(first), which === 'last' ? ymd(new Date(first.getFullYear(), first.getMonth() + 1, 0)) : ymd()];
  }
  window.attMyLoad = async function () {
    injectCss();
    var b = myBox(); if (!b) return;
    if (!isLaptop()) { b.innerHTML = myPhoneNote(); return; }
    b.innerHTML = '<div class="aa-note" style="padding:14px;">Loading…</div>';
    if (!MY.who && !(await mySetup())) { b.innerHTML = '<div class="aa-card aa-note">My Attendance isn’t available for you yet.</div>'; return; }
    if (!MY.from) { var m = monthOf('this'); MY.from = m[0]; MY.to = m[1]; }
    await myFetch(); myRender();
  };
  function myPhoneNote() { return '<div class="aa-card aa-note">📋 My Attendance is on the laptop: open MJMConnect on a computer to see your records.</div>'; }
  async function myFetch() { MY.ctx = await loadRange(MY.from, MY.to, MY.who); }
  window.attMyMonth = async function (which) { var m = monthOf(which); MY.from = m[0]; MY.to = m[1]; myBox().innerHTML = '<div class="aa-note" style="padding:14px;">Loading…</div>'; await myFetch(); myRender(); };
  window.attMyRange = async function (which, v) {
    if (!v) return;
    if (v > ymd()) v = ymd();
    if (which === 'from') { MY.from = v; if (MY.to < v) MY.to = v; } else { MY.to = v; if (MY.from > v) MY.from = v; }
    await myFetch(); myRender();
  };
  window.attMyFilter = function (f) { MY.filter = f; myRender(); };
  function myRows() {
    var out = [];
    daysIn(MY.from, MY.to).forEach(function (d) {
      var r = personDay(d, MY.who.email, MY.ctx);
      if (r.status === 'Day off' && !r.inE) return; // Sundays / company days off with nothing on them
      out.push(r);
    });
    return out.reverse(); // newest first
  }
  function myRender() {
    var b = myBox(); if (!b) return;
    if (!isLaptop()) { b.innerHTML = myPhoneNote(); return; }
    var rows = myRows(), t = { worked: 0, late: 0, lateMin: 0, lunch: 0, early: 0, notin: 0, leave: 0, estate: 0, personal: 0, mins: 0 };
    rows.forEach(function (r) {
      if (r.inE) t.worked++;
      if (r.status === 'On leave') t.leave += 1; else if (r.status === 'Half day') t.leave += 0.5;
      if (r.status === 'Estate trip') t.estate++;
      if (r.worked != null) t.mins += r.worked;
      r.flags.forEach(function (f) {
        if (/^Late /.test(f.text)) { t.late++; var mm = /(\d+)h (\d+)m/.exec(f.text); t.lateMin += mm ? +mm[1] * 60 + +mm[2] : parseInt(f.text.replace(/\D+/g, ''), 10) || 0; }
        if (/^Long lunch|^Lunch outside|^Back from lunch|^No back from lunch/.test(f.text)) t.lunch++;
        if (/^Left early/.test(f.text)) t.early++;
        if (f.text === 'Not in') t.notin++;
      });
      (((MY.ctx.personal[r.day] || {})[r.email]) || []).forEach(function (p) {
        if (p.time_in) t.personal += charged(p.duration_minutes != null ? p.duration_minutes : clockMin(p.time_out, p.time_in));
      });
    });
    function tile(v, l, bad) { return '<div class="am-t' + (bad ? ' bad' : '') + '"><b>' + v + '</b><span>' + l + '</span></div>'; }
    var leaveTxt = t.leave % 1 ? Math.floor(t.leave) + '½' : String(t.leave);
    if (leaveTxt === '0½') leaveTxt = '½';
    var m = monthOf('this'), l = monthOf('last'), seg = MY.from === m[0] && MY.to === m[1] ? 'this' : MY.from === l[0] && MY.to === l[1] ? 'last' : '';
    var flagged = rows.filter(function (r) { return r.flags.length; }).length, lv = rows.filter(isLeave).length;
    var shown = rows.filter(function (r) { return MY.filter === 'flagged' ? r.flags.length : MY.filter === 'leave' ? isLeave(r) : true; });
    var h = '<div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">'
      + '<div><div style="font-size:22px;font-weight:800;color:var(--text-primary,#111C18);">My Attendance</div><div class="aa-note" style="margin-top:2px;">Your own clock in / out records · read-only</div></div>'
      + '<div class="aa-bar" style="margin:0;"><span class="aa-seg"><button class="' + (seg === 'this' ? 'on' : '') + '" onclick="attMyMonth(\'this\')">This month</button><button class="' + (seg === 'last' ? 'on' : '') + '" onclick="attMyMonth(\'last\')">Last month</button></span>'
      + '<input type="date" class="aa-in" value="' + MY.from + '" max="' + ymd() + '" onchange="attMyRange(\'from\', this.value)"> to <input type="date" class="aa-in" value="' + MY.to + '" max="' + ymd() + '" onchange="attMyRange(\'to\', this.value)">'
      + '<button class="aa-btn ghost" style="padding:7px 12px;" onclick="attMyDownload()">⬇ Download</button></div></div>'
      + '<div class="am-tiles">' + tile(t.worked, 'Days worked') + tile(t.late ? t.late + '× · ' + t.lateMin + ' min' : '0', 'Late', t.late)
      + tile(t.lunch, 'Lunch issues', t.lunch) + tile(t.early, 'Left early', t.early) + tile(t.notin, 'Not in', t.notin)
      + tile(leaveTxt, 'Leave days') + tile(t.estate, 'Estate trips') + tile(Math.round(t.personal / 60) + 'h', 'Personal Time Off') + tile(dur(t.mins), 'Hours worked') + '</div>'
      + '<div class="aa-bar">' + [['all', 'All', rows.length], ['flagged', 'Flagged', flagged], ['leave', '🌴 Leave / trip', lv]].map(function (x) {
        return '<button class="aa-pill' + (MY.filter === x[0] ? ' on' : '') + '" onclick="attMyFilter(\'' + x[0] + '\')">' + x[1] + ' ' + x[2] + '</button>';
      }).join('') + '</div>';
    if (!shown.length) { b.innerHTML = h + '<div class="aa-card aa-note">Nothing to show for these dates' + (MY.filter !== 'all' ? ' in this filter' : '') + '.</div>'; return; }
    var cols = COLS.filter(function (c, j) { return j !== 1; });
    h += '<div class="aa-tbl-wrap" style="max-height:none;"><table class="aa-tbl" style="min-width:1000px;"><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c.h) + '</th>'; }).join('') + '</tr></thead><tbody>'
      + shown.map(function (r) {
        var v = reportRows(r); v.splice(1, 1);
        var dd = new Date(r.day + 'T00:00:00'); v[0] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dd.getDay()] + ' ' + dd.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dd.getMonth()];
        return '<tr style="cursor:default;">' + cols.map(function (c, j) {
          var cls = [];
          if (c.cell && hl(r, c.cell)) cls.push('hl');
          if (j === 1) cls.push('st aa-st-' + String(v[j]).replace(/ /g, '-'));
          if (j === 0 || j === 3 || j === 4 || j === 5 || j === 8) cls.push('nw');
          return '<td class="' + cls.join(' ') + '">' + esc(v[j]).replace(/\n/g, '<br>') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>'
      + '<div class="aa-note" style="margin-top:8px;">The time behind each flag is in red. Something not right? Please talk to HR.</div>';
    b.innerHTML = h;
  }
  window.attMyDownload = async function () {
    var rows = myRows().reverse(), cols = COLS.filter(function (c, j) { return j !== 1; });
    var data = rows.map(function (r) { var v = reportRows(r); v.splice(1, 1); return v; });
    await writeReport(rows, cols, data, 'my-attendance-' + MY.from + (MY.to !== MY.from ? '-to-' + MY.to : ''));
  };
  if (LAPTOP.addEventListener) LAPTOP.addEventListener('change', function () { if (MY.ctx && myBox()) myRender(); else if (myBox() && myBox().offsetParent) attMyLoad(); });
})();

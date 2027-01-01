// ── Attendance: Clock In / Out by phone location ──
// The round button in the middle of the bottom bar (staff app and admin
// page). Shown only to the people attendance_settings says (Off / Testers
// only / Everyone; see docs/attendance-schema.sql and the admin page →
// Attendance → Settings).
//
// Rules (agreed in the design mocks):
//  * The location is read only when the button is tapped. Only the distance
//    from the office pin and the reading's accuracy are stored.
//  * Clock In, I'm back and Back from lunch NEED the office: within
//    radius_m of the pin with a reading accurate to accuracy_m. Otherwise
//    they're blocked: Try again, and after 2 tries "Ask HR to confirm"
//    (saved as pending; the day carries on).
//  * Leaving the office, switching while out (to lunch / work / personal)
//    and clocking out from outside are allowed: the location is recorded,
//    a reason is asked where it matters, and HR sees it flagged.
//  * Hours: Mon–Fri 8:00 AM – 4:30 PM, lunch up to 1½ h starting between
//    11:00 AM and 2:00 PM; Saturday 8:00 AM – 12:00 PM, no lunch.
//  * Going out for work / personal uses the existing Time Off screens
//    (js/work-outings.js, Time Off); this only records where it started
//    and lets "I'm back" end them with a location check.
(function () {
  var ATT = { settings: null, me: null, events: [], openWork: null, openPersonal: null, leave: null, leaveDay: null, state: 'hidden', tries: {}, busy: false, timer: null, showLines: false };
  window.ATT = ATT;
  var LUNCH_MIN = 90, LUNCH_FROM = 11 * 60, LUNCH_TO = 14 * 60;
  // Half days: AM leave = afternoon 1:30–4:30 PM, PM leave = morning
  // 8:00 AM–12:00 PM, no lunch break either way.
  var DAY_START = 8 * 60, DAY_END = 16 * 60 + 30, SAT_END = 12 * 60, PM_START = 13 * 60 + 30, AM_END = 12 * 60;
  var LEAVE_NAME = { ANNUAL: 'Annual Leave', SICK: 'Sick Leave', HOSPITALIZATION: 'Hospitalisation Leave', COMPASSIONATE: 'Compassionate Leave', MATERNITY: 'Maternity Leave', PATERNITY: 'Paternity Leave', UNPAID: 'Unpaid Leave', EVENT_DAY_OFF: 'Event Day Off' };
  function leaveName(t) { return LEAVE_NAME[t] || (t ? String(t).charAt(0) + String(t).slice(1).toLowerCase().replace(/_/g, ' ') + ' Leave' : 'Leave'); }
  // Today's working hours for me, after any half-day leave.
  function sched() {
    var d = new Date(), sat = d.getDay() === 6, lv = ATT.leave;
    var s = { start: DAY_START, end: sat ? SAT_END : DAY_END, lunch: !sat && d.getDay() !== 0, barEnd: sat ? SAT_END : DAY_END, sat: sat };
    if (lv && lv.type === 'AM') { s.start = PM_START; s.lunch = false; }
    if (lv && lv.type === 'PM') { s.end = AM_END; s.lunch = false; }
    return s;
  }
  function hm(min) { var h = Math.floor(min / 60), m = min % 60; return (h % 12 || 12) + ':' + pad(m) + ' ' + (h >= 12 ? 'PM' : 'AM'); }

  // ── small helpers ──
  function me() { try { return JSON.parse(localStorage.getItem('mjm_user') || '{}') || {}; } catch (e) { return {}; } }
  function pad(n) { return String(n).padStart(2, '0'); }
  function clock(d) { d = new Date(d); var h = d.getHours(), m = d.getMinutes(); return (h % 12 || 12) + ':' + pad(m) + ' ' + (h >= 12 ? 'PM' : 'AM'); }
  function shortClock(d) { d = new Date(d); return (d.getHours() % 12 || 12) + ':' + pad(d.getMinutes()); }
  function dur(min) { min = Math.max(0, Math.round(min)); var h = Math.floor(min / 60), m = min % 60; return h ? h + 'h' + (m ? ' ' + pad(m) + 'm' : '') : m + ' min'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function minsOfDay(d) { d = d || new Date(); return d.getHours() * 60 + d.getMinutes(); }
  function isSaturday(d) { return (d || new Date()).getDay() === 6; }
  function isAdminPage() { return !!document.getElementById('screen-timeoffreport'); }
  async function req(method, path, body) {
    var res = await fetch(SURL + '/rest/v1/' + path, {
      method: method,
      headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY, 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
      body: body ? JSON.stringify(body) : undefined
    });
    var text = await res.text();
    var data = null; try { data = text ? JSON.parse(text) : null; } catch (e) {}
    if (!res.ok) { var err = new Error((data && data.message) || ('HTTP ' + res.status)); err.code = data && data.code; throw err; }
    return data;
  }

  // ── location ──
  function locate(timeoutMs) {
    return new Promise(function (resolve) {
      if (!navigator.geolocation) return resolve({ error: 'unsupported' });
      navigator.geolocation.getCurrentPosition(function (p) {
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 9999) });
      }, function (e) { resolve({ error: e && e.code === 1 ? 'denied' : 'unavailable' }); },
      { enableHighAccuracy: true, timeout: timeoutMs || 15000, maximumAge: 0 });
    });
  }
  function distanceM(lat1, lng1, lat2, lng2) {
    var R = 6371000, toR = Math.PI / 180;
    var dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return Math.round(2 * R * Math.asin(Math.sqrt(a)));
  }
  // → { location: office|outside|unclear|unknown, distance_m, accuracy_m, error }
  async function checkLocation(timeoutMs) {
    var s = ATT.settings || {};
    var r = await locate(timeoutMs);
    if (r.error || s.office_lat == null || s.office_lng == null) return { location: 'unknown', distance_m: null, accuracy_m: null, error: r.error || 'no-office' };
    var d = distanceM(r.lat, r.lng, s.office_lat, s.office_lng);
    var radius = s.radius_m || 30, accLimit = s.accuracy_m || 30;
    var loc = d <= radius && r.acc <= accLimit ? 'office' : (d - r.acc > radius ? 'outside' : 'unclear');
    return { location: loc, distance_m: d, accuracy_m: r.acc };
  }
  window.attDistanceM = distanceM;
  window.attLocate = locate;

  // ── load + state ──
  function visibleFor(s, email) {
    if (!s || !email) return false;
    if (s.status === 'everyone') return true;
    if (s.status === 'testers') return (s.testers || []).map(function (e) { return String(e).toLowerCase(); }).indexOf(email.toLowerCase()) !== -1;
    return false;
  }
  function todayRange() {
    var a = new Date(); a.setHours(0, 0, 0, 0);
    var b = new Date(a); b.setDate(b.getDate() + 1);
    return [a.toISOString(), b.toISOString()];
  }
  async function load() {
    var u = me();
    ATT.me = u;
    try {
      var rows = await req('GET', 'attendance_settings?id=eq.1');
      ATT.settings = rows && rows[0] || null;
    } catch (e) { ATT.settings = null; } // table not created yet: stay hidden
    if (!visibleFor(ATT.settings, u.email)) { ATT.state = 'hidden'; render(); return; }
    var r = todayRange();
    try {
      ATT.events = (await req('GET', 'attendance_events?staff_email=eq.' + encodeURIComponent(u.email.toLowerCase()) + '&at=gte.' + encodeURIComponent(r[0]) + '&at=lt.' + encodeURIComponent(r[1]) + '&order=at.asc')) || [];
    } catch (e) { ATT.events = []; }
    // Personal Time Off planned ahead (js/timeoff-plan.js): start any that
    // are due, and keep today's upcoming ones for the strip.
    ATT.planned = [];
    if (typeof tpLoadMine === 'function') {
      try {
        await tpLoadMine(u.email);
        await tpStartDue(u.email);
        var todayKey = ymdLocal();
        ATT.planned = tpUpcoming().filter(function (x) { return x.planned_date === todayKey; });
        tpSchedule(load, 'attendance');
      } catch (e) { ATT.planned = []; }
    }
    try { ATT.openWork = typeof woMyOpenOuting === 'function' ? await woMyOpenOuting(u.email) : null; } catch (e) { ATT.openWork = null; }
    // A planned work outing starting later today: come back when it starts,
    // so the button turns to I'm Back without anyone tapping.
    clearTimeout(ATT.woTimer);
    try {
      var upW = await req('GET', 'work_outings?staff_email=eq.' + encodeURIComponent(u.email) + '&time_in=is.null&entry_type=neq.voided&time_out=gt.' + encodeURIComponent(new Date().toISOString()) + '&time_out=lt.' + encodeURIComponent(r[1]) + '&order=time_out.asc&limit=1&select=time_out');
      if (upW && upW[0]) { var msW = new Date(upW[0].time_out).getTime() - Date.now() + 1500; if (msW > 0) ATT.woTimer = setTimeout(load, msW); }
    } catch (e) {}
    try {
      var p = await req('GET', 'time_off_records?staff_email=eq.' + encodeURIComponent(u.email) + '&time_in=is.null&entry_type=neq.voided&entry_type=neq.cancel_pending&order=time_out.desc&limit=3');
      // Waiting for HR to fix its Time In (they forgot I'm Back): they're back.
      ATT.openPersonal = (p || []).find(function (x) { return x.fix_status !== 'pending'; }) || null;
    } catch (e) { ATT.openPersonal = null; }
    // Missed Time Off logged for today (shown as "📝 Logged later").
    try {
      ATT.backfilled = (await req('GET', 'time_off_records?staff_email=eq.' + encodeURIComponent(u.email) + '&entry_type=eq.backfilled&time_out=gte.' + encodeURIComponent(r[0]) + '&time_out=lt.' + encodeURIComponent(r[1]) + '&order=time_out.asc')) || [];
    } catch (e) { ATT.backfilled = []; }
    await loadMyLeave(u);
    // Estate trip today (Estate Trip tab): a day out at the estate, nothing to clock.
    try {
      var et = await req('GET', 'estate_trips?trip_date=eq.' + ymdLocal() + '&staff_email=ilike.' + encodeURIComponent(u.email) + '&limit=1');
      ATT.estate = et && et[0] || null;
    } catch (e) { ATT.estate = null; }
    await reconcileLeave();
    computeState();
    render();
  }
  // Going out is recorded when the outing actually starts -- Time Out on the
  // Time Off form (from the round button or straight from Quick Access), or a
  // planned one starting by itself -- not when an option is tapped. So an
  // open outing with no "left" entry yet gets one here, at its Time Out time,
  // with the location read when the round button was tapped (or now, if
  // Time Out was just tapped on the Time Off screen).
  var GONE = ['leave_work', 'leave_personal', 'switch_work', 'switch_personal'];
  async function reconcileLeave() {
    var o = ATT.openWork || ATT.openPersonal;
    if (!o || ATT.reconciling || !last(['clock_in'])) return;
    var t = new Date(o.time_out);
    if (t.getTime() > Date.now()) return;
    var covered = live().some(function (e) { return GONE.indexOf(e.kind) !== -1 && new Date(e.at).getTime() >= t.getTime() - 120000; });
    if (covered) { ATT.pendingLeave = null; return; }
    ATT.reconciling = true;
    try {
      var isWork = !!ATT.openWork;
      var pend = ATT.pendingLeave && Date.now() - ATT.pendingLeave.when < 20 * 60000 ? ATT.pendingLeave : null;
      var kind = (pend && /^switch_/.test(pend.kind) ? 'switch_' : 'leave_') + (isWork ? 'work' : 'personal');
      var loc = null, extra = { at: t.toISOString() };
      if (o.planned_time_out) extra.reason = 'As planned';
      else if (pend) loc = pend.loc;
      else if (Date.now() - t.getTime() < 10 * 60000) loc = await checkLocation(8000);
      else extra.reason = 'Time Out on the Time Off screen';
      if (loc && loc.location !== 'office' && kind.indexOf('leave_') === 0) extra.reason = 'Left from outside the office';
      if (isWork && o.purpose && kind === 'switch_work') extra.purpose = o.purpose;
      await record(kind, loc, extra);
      ATT.pendingLeave = null;
    } catch (e) {} finally { ATT.reconciling = false; }
  }
  // My own leave today, from the same OPISPRO data as "Today on Leave"
  // (fetchOpisproLeaves: js/tab-leave.js on the staff app, admin.html on the
  // admin page). Matched by OPISPRO user id, else by name. Once per day.
  async function loadMyLeave(u) {
    var today = ymdLocal();
    if (ATT.leaveDay === today) return;
    ATT.leave = null;
    if (typeof fetchOpisproLeaves !== 'function') return;
    try {
      var data = await fetchOpisproLeaves(today, 1);
      var users = (data && data.users) || [];
      var prof = null;
      try { var pr = await req('GET', 'profiles?email=eq.' + encodeURIComponent(u.email) + '&select=full_name,opispro_user_id'); prof = pr && pr[0] || null; } catch (e) {}
      var names = [u.name, prof && prof.full_name].filter(Boolean).map(function (n) { return String(n).toLowerCase().trim(); });
      var mine = users.find(function (x) {
        return (prof && prof.opispro_user_id != null && String(x.user_id) === String(prof.opispro_user_id)) || names.indexOf(String(x.name || '').toLowerCase().trim()) !== -1;
      });
      var lvs = mine ? (mine.leaves || []).filter(function (l) { return l.date === today; }) : [];
      if (lvs.length) {
        var full = lvs.find(function (l) { return !l.day_type || l.day_type === 'FULL'; });
        var am = lvs.find(function (l) { return l.day_type === 'AM'; }), pm = lvs.find(function (l) { return l.day_type === 'PM'; });
        var pick = full || (am && pm ? am : null) || am || pm || lvs[0];
        var type = full || (am && pm) ? 'FULL' : am ? 'AM' : pm ? 'PM' : 'HOURLY';
        ATT.leave = { type: type, label: leaveName(pick.leave_type), edo: pick.leave_type === 'EVENT_DAY_OFF' };
        // Event Day Off: show which event it's the reward for.
        if (ATT.leave.edo) {
          try {
            var c = await req('GET', 'event_day_off_credits?staff_email=ilike.' + encodeURIComponent(u.email) + '&redeemed_date=eq.' + today + '&select=reason&limit=1');
            ATT.leave.event = c && c[0] && c[0].reason || '';
          } catch (e) { ATT.leave.event = ''; }
        }
      }
      ATT.leaveDay = today;
    } catch (e) { ATT.leave = null; }
  }
  function ymdLocal(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function live() { return ATT.events.filter(function (e) { return e.status !== 'rejected'; }); }
  function last(kinds) { var l = live().filter(function (e) { return kinds.indexOf(e.kind) !== -1; }); return l.length ? l[l.length - 1] : null; }
  function lunchOut() { return last(['lunch_out', 'switch_lunch']); }
  function lunchTakenToday() { return !!lunchOut(); }
  function onLunch() { var o = lunchOut(), b = last(['lunch_back']); return o && (!b || new Date(b.at) < new Date(o.at)); }
  function computeState() {
    var inE = last(['clock_in']), outE = last(['clock_out']);
    if (!inE) ATT.state = ATT.leave && ATT.leave.type === 'FULL' ? 'leave' : 'not_in';
    else if (outE && new Date(outE.at) >= new Date(inE.at)) ATT.state = 'done';
    else if (onLunch()) ATT.state = 'lunch';
    else if (ATT.openWork || ATT.openPersonal) ATT.state = 'out';
    else ATT.state = 'in';
  }
  function lunchAllowedNow() {
    var n = new Date(), m = minsOfDay(n);
    return sched().lunch && m >= LUNCH_FROM && m < LUNCH_TO && !lunchTakenToday();
  }
  function lunchLeftMin() { var o = lunchOut(); return o ? LUNCH_MIN - (Date.now() - new Date(o.at).getTime()) / 60000 : LUNCH_MIN; }

  // ── writing events ──
  async function record(kind, loc, extra) {
    var u = ATT.me || me();
    var body = Object.assign({
      staff_email: (u.email || '').toLowerCase(), staff_name: u.name || u.email, kind: kind, at: new Date().toISOString(),
      location: loc ? loc.location : 'not_checked', distance_m: loc ? loc.distance_m : null, accuracy_m: loc ? loc.accuracy_m : null,
      trial: !ATT.settings || ATT.settings.status !== 'everyone'
    }, extra || {});
    var rows = await req('POST', 'attendance_events', body);
    var row = rows && rows[0] || body;
    ATT.events.push(row);
    ATT.events.sort(function (a, b) { return new Date(a.at) - new Date(b.at); });
    return row;
  }

  // ── UI: styles ──
  var CSS = ''
    + '.att-slot{position:relative;width:84px;flex-shrink:0}'
    + 'body.att-on .screen-body{padding-bottom:64px}'
    + '.att-fab.att-ringfab{top:-56px}'
    + '.att-fab{position:absolute;left:50%;top:-44px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;cursor:pointer;-webkit-tap-highlight-color:transparent;z-index:5}'
    + '.att-o{width:66px;height:66px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-size:24px;border:4px solid #fff;box-sizing:border-box}'
    + '.att-lb{margin-top:2px;font-size:10.5px;font-weight:800;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.25);white-space:nowrap}'
    + '.att-tm{position:absolute;top:-15px;font-size:9.5px;font-weight:800;background:#fff;color:#0E3B33;border-radius:9px;padding:2px 7px;box-shadow:0 2px 6px rgba(0,0,0,.12);white-space:nowrap;z-index:2}'
    + '.att-g-in{background:linear-gradient(145deg,#2BC48A,#13875F);box-shadow:0 0 0 6px rgba(43,196,138,.25),0 10px 22px rgba(19,135,95,.45)}'
    + '.att-g-out{background:linear-gradient(145deg,#F07167,#C0392B);box-shadow:0 0 0 6px rgba(240,113,103,.22),0 10px 22px rgba(192,57,43,.4)}'
    + '.att-g-back{background:linear-gradient(145deg,#4C9BE8,#1F63B0);box-shadow:0 0 0 6px rgba(76,155,232,.25),0 10px 22px rgba(31,99,176,.4)}'
    + '.att-g-done{background:linear-gradient(145deg,#B9C6C0,#8FA39A);box-shadow:0 6px 14px rgba(0,0,0,.15)}'
    + '.att-ring{width:76px;height:76px;border-radius:50%;background:#fff;box-shadow:0 8px 20px rgba(0,0,0,.18);display:flex;align-items:center;justify-content:center;position:relative}'
    + '.att-ring .rg{position:absolute;inset:4px;border-radius:50%}'
    + '.att-ring .in{position:relative;width:56px;height:56px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;font-size:9.5px;font-weight:800;line-height:1.1;text-align:center}'
    + '.att-ring .in i{font-style:normal;font-size:16px;margin-bottom:1px}'
    + '.att-lunch{background:linear-gradient(145deg,#F4B740,#D88A0F)}.att-red{background:linear-gradient(145deg,#F07167,#C0392B)}'
    + '.att-ov{position:fixed;inset:0;background:rgba(17,28,24,.4);z-index:10001;display:flex;align-items:flex-end;justify-content:center}'
    + '.att-sh{width:100%;max-width:440px;max-height:88vh;overflow:auto;background:#fff;border-radius:20px 20px 0 0;padding:14px 16px calc(18px + env(safe-area-inset-bottom));box-sizing:border-box;font-family:inherit;color:#111C18}'
    + '@media (min-width:700px){.att-ov{align-items:center}.att-sh{border-radius:20px}}'
    + '.att-sh h4{margin:2px 0 4px;font-size:15px;font-weight:800}.att-sh p{margin:0 0 12px;font-size:12px;color:#5F6F69;line-height:1.5}'
    + '.att-opt{display:flex;gap:10px;align-items:center;border:1.5px solid #D5DEDA;border-radius:13px;padding:11px 12px;margin-bottom:8px;cursor:pointer;background:#fff;width:100%;text-align:left;font-family:inherit;color:inherit;box-sizing:border-box}'
    + '.att-opt .ic{width:32px;height:32px;border-radius:9px;display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;background:#EEF2F0}'
    + '.att-opt b{font-size:13px;display:block}.att-opt span{font-size:11px;color:#70827D;display:block;margin-top:1px;line-height:1.4}'
    + '.att-opt[disabled]{opacity:.45;cursor:default}'
    + '.att-btn{display:block;width:100%;border:none;border-radius:12px;padding:12px;font-size:14px;font-weight:700;font-family:inherit;cursor:pointer;background:#0F6E5C;color:#fff;margin-top:4px}'
    + '.att-btn.ghost{background:#fff;color:#5F6F69;border:1px solid #D5DEDA}.att-btn.amber{background:#854F0B}'
    + '.att-res{display:flex;gap:10px;align-items:center;border-radius:14px;padding:12px;margin-bottom:12px}'
    + '.att-res .big{width:38px;height:38px;border-radius:50%;color:#fff;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0}'
    + '.att-res b{display:block;font-size:13.5px}.att-res span{font-size:11.5px}'
    + '.att-res.ok{background:#E3F2EC}.att-res.ok .big{background:#0F6E5C}.att-res.ok b{color:#0E3B33}.att-res.ok span{color:#4B5A54}'
    + '.att-res.bad{background:#FCEBEB}.att-res.bad .big{background:#A32D2D}.att-res.bad b{color:#7A1F1F}.att-res.bad span{color:#8A4B4B}'
    + '.att-res.pend{background:#FFF6E5}.att-res.pend .big{background:#854F0B}.att-res.pend b{color:#5C3A08}.att-res.pend span{color:#854F0B}'
    + '.att-tips{font-size:11.5px;line-height:1.55;color:#5F6F69;background:#F4F7F6;border-radius:11px;padding:9px 11px;margin-bottom:10px}'
    + '.att-tries{display:flex;gap:5px;margin-bottom:10px}.att-tries i{flex:1;height:5px;border-radius:5px;background:#E6ECE9}.att-tries i.x{background:#D85A5A}'
    + '.att-in{width:100%;box-sizing:border-box;border:1px solid #D5DEDA;border-radius:10px;padding:10px 11px;font-size:13px;font-family:inherit;margin:0 0 10px}'
    + '.att-spin{width:42px;height:42px;border-radius:50%;border:4px solid #E3F2EC;border-top-color:#0F6E5C;margin:10px auto;animation:attSpin .8s linear infinite}@keyframes attSpin{to{transform:rotate(360deg)}}'
    + '.att-card{background:#fff;border:1px solid #DCE6E0;border-radius:16px;padding:12px 14px;margin-bottom:10px}'
    + '.att-card .t{font-size:13px;font-weight:800;color:#0E3B33}.att-card .s{font-size:11px;color:#70827D;margin-top:2px}'
    + '.att-chip{display:inline-block;font-size:10.5px;font-weight:700;padding:3px 9px;border-radius:12px;white-space:nowrap}'
    + '.att-c-ok{background:#E3F2EC;color:#0F6E5C}.att-c-amb{background:#FFF6E5;color:#854F0B}.att-c-no{background:#FCEBEB;color:#A32D2D}.att-c-grey{background:#EEF2F0;color:#70827D}.att-c-blue{background:#E8F2FC;color:#1F63B0}'
    + '.att-line{display:flex;gap:8px;align-items:center;font-size:11.5px;padding:6px 0;border-top:1px solid #EEF2F0}.att-line:first-of-type{border-top:none}'
    + '.att-line .tt{flex:0 0 62px;font-weight:800;color:#0E3B33}.att-line .ww{flex:1;min-width:0}'
    + '.att-g-edo{background:linear-gradient(145deg,#F2C14E,#B7791F);box-shadow:0 0 0 6px rgba(242,193,78,.3),0 10px 22px rgba(183,121,31,.4)}'
    + '.att-g-estate{background:linear-gradient(145deg,#3FB6C4,#1B7F8C);box-shadow:0 0 0 6px rgba(63,182,196,.25),0 10px 22px rgba(27,127,140,.35)}'
    + '.att-g-leave{background:linear-gradient(145deg,#9B8CF0,#5B4BC4);box-shadow:0 0 0 6px rgba(155,140,240,.25),0 10px 22px rgba(91,75,196,.35)}'
    // The "my day" strip at the top of Home
    + '#att-home{margin-top:12px}'
    + '.att-st{position:relative;overflow:hidden;border-radius:22px;padding:16px 18px 14px;margin-bottom:12px;color:#fff;cursor:pointer;-webkit-tap-highlight-color:transparent;background:linear-gradient(135deg,#0F6E5C 0%,#14946B 100%);box-shadow:0 8px 20px rgba(15,110,92,.25)}'
    + '.att-st:after{content:"";position:absolute;right:-30px;top:-30px;width:120px;height:120px;border-radius:50%;background:rgba(255,255,255,.07);pointer-events:none}'
    + '.att-st .k{font-size:10.5px;font-weight:800;letter-spacing:.08em;opacity:.8}'
    + '.att-st .row{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;margin-top:3px}'
    + '.att-st .row>div:first-child{min-width:0}'
    + '.att-st .big{font-size:30px;font-weight:800;line-height:1.05}.att-st .big.sm{font-size:25px}'
    + '.att-st .big small{font-size:13px;font-weight:700;opacity:.85;margin-left:5px}'
    + '.att-st .sub{font-size:12.5px;opacity:.92;margin-top:4px;line-height:1.35}'
    + '.att-st .pill{position:relative;z-index:1;font-size:12px;font-weight:800;background:rgba(255,255,255,.2);border-radius:14px;padding:5px 12px;white-space:nowrap;flex-shrink:0}'
    + '.att-trk{position:relative;height:8px;border-radius:8px;background:rgba(255,255,255,.2);margin-top:12px}'
    + '.att-trk i{position:absolute;top:0;bottom:0;border-radius:8px}'
    + '.att-trk .w{background:#fff}.att-trk .ow{background:rgba(255,255,255,.75)}.att-trk .op{background:rgba(255,255,255,.35)}.att-trk .lu{background:#F4B740}'
    + '.att-trk .lw{background:rgba(255,255,255,.14);border-radius:0;border-left:1px dashed rgba(255,255,255,.5);border-right:1px dashed rgba(255,255,255,.5)}'
    + '.att-trk .lv{background:repeating-linear-gradient(45deg,rgba(255,255,255,.6) 0 4px,rgba(255,255,255,.28) 4px 8px)}'
    + '.att-trk .now{width:3px;top:-3px;bottom:-3px;background:#fff;border-radius:2px;box-shadow:0 0 0 2px rgba(15,110,92,.6)}'
    + '.att-tk{position:relative;height:13px;font-size:10px;opacity:.8;margin-top:4px}.att-tk span{position:absolute;transform:translateX(-50%);white-space:nowrap}.att-tk span.l{transform:none}.att-tk span.r{transform:translateX(-100%)}'
    + '.att-st .line{font-size:12.5px;font-weight:600;opacity:.92;margin-top:10px;line-height:1.45}'
    + '.att-st .act{display:flex;align-items:center;gap:10px;margin-top:10px;position:relative;z-index:1}'
    + '.att-st .act button{border:none;background:#fff;font-family:inherit;font-size:12.5px;font-weight:800;border-radius:12px;padding:8px 14px;box-shadow:0 2px 6px rgba(0,0,0,.12);cursor:pointer;color:#0F6E5C}'
    + '.att-st .act span{font-size:11px;opacity:.85;line-height:1.35}'
    + '.att-st.notin .act button{background:#0F6E5C;color:#fff}'
    + '.att-st .more{position:relative;z-index:1;font-size:11px;font-weight:700;opacity:.85;margin-top:9px}'
    + '.att-st .lines{background:#fff;color:#111C18;border-radius:14px;padding:4px 12px;margin-top:10px}'
    + '.att-st .note{background:rgba(255,255,255,.95);color:#7A1F1F;border-radius:12px;padding:8px 11px;font-size:11.5px;line-height:1.45;margin-top:10px}'
    + '.att-st.notin{background:#fff;color:#0E3B33;border:1.5px dashed #9FCDBE;box-shadow:none}.att-st.notin:after{display:none}'
    + '.att-st.notin .att-trk{background:#EEF2F0}.att-st.notin .att-trk .lw{background:#FFF6E5;border-color:#F4B740}.att-st.notin .att-trk .now{background:#0F6E5C;box-shadow:0 0 0 2px #fff}'
    + '.att-st.notin .att-trk .lv{background:repeating-linear-gradient(45deg,#A89DF0 0 4px,#DCD7FA 4px 8px)}'
    + '.att-st.notin .pill{background:#EEF2F0;color:#0E3B33}.att-st.notin .pill.lv{background:#EEEDFE;color:#534AB7}'
    + '.att-st.notin .dets span{background:#F4F7F6;color:#5F6F69}'
    + '.att-st.lunch{background:linear-gradient(135deg,#D88A0F 0%,#F0A52A 100%);box-shadow:0 8px 20px rgba(216,138,15,.28)}.att-st.lunch .att-trk .lu{background:#8A5300}'
    + '.att-st.over{background:linear-gradient(135deg,#B83227 0%,#E2574C 100%);box-shadow:0 8px 20px rgba(184,50,39,.28)}.att-st.over .att-trk .lu{background:#6E140D}'
    + '.att-st.out{background:linear-gradient(135deg,#1F63B0 0%,#4C9BE8 100%);box-shadow:0 8px 20px rgba(31,99,176,.25)}'
    + '.att-st.done{background:linear-gradient(135deg,#3E5A52 0%,#5C7A70 100%);box-shadow:0 8px 20px rgba(62,90,82,.22)}'
    + '.att-st.edo{background:linear-gradient(135deg,#B7791F 0%,#E0A73A 100%);box-shadow:0 8px 20px rgba(183,121,31,.3)}'
    + '.att-st.estate{background:linear-gradient(135deg,#1B7F8C 0%,#38A9B6 100%);box-shadow:0 8px 20px rgba(27,127,140,.28)}'
    + '.att-st.leave{background:linear-gradient(135deg,#4F3FB8 0%,#8676E6 100%);box-shadow:0 8px 20px rgba(79,63,184,.28)}';
  function injectCss() {
    if (document.getElementById('att-css')) return;
    var st = document.createElement('style'); st.id = 'att-css'; st.textContent = CSS; document.head.appendChild(st);
  }

  // ── UI: the button ──
  function slot() {
    var bar = document.querySelector('.nav-bar');
    if (!bar) return null;
    var s = document.getElementById('att-slot');
    if (!s) {
      s = document.createElement('div'); s.id = 'att-slot'; s.className = 'att-slot';
      var items = bar.querySelectorAll('.nav-item');
      bar.insertBefore(s, items.length > 1 ? items[1] : null);
    }
    return s;
  }
  function soft(cls, icon, label, chip) {
    return '<div class="att-fab" role="button" aria-label="' + esc(label) + '" onclick="attTap()">' + (chip ? '<div class="att-tm">' + esc(chip) + '</div>' : '')
      + '<div class="att-o ' + cls + '">' + icon + '</div><div class="att-lb">' + esc(label) + '</div></div>';
  }
  function lunchRing() {
    var left = lunchLeftMin(), used = Math.min(100, Math.max(2, Math.round((LUNCH_MIN - left) / LUNCH_MIN * 100)));
    var over = left <= -0.5, last5 = !over && left <= 5; // over once it would read 1h 31m, as the HR report flags it
    var col = over ? '#C0392B' : last5 ? '#E0662F' : '#F4B740';
    var o = lunchOut(), backBy = new Date(new Date(o.at).getTime() + LUNCH_MIN * 60000);
    var inner = over ? '+' + Math.ceil(-left) + 'm' : (left >= 60 ? Math.floor(left / 60) + 'h ' + pad(Math.floor(left % 60)) + 'm' : Math.max(0, Math.ceil(left)) + 'm') + '<br>left';
    return '<div class="att-fab att-ringfab" role="button" aria-label="Back from lunch" onclick="attTap()"><div class="att-tm">' + (over ? 'Over 1½ h' : 'Back by ' + shortClock(backBy)) + '</div>'
      + '<div class="att-ring"><div class="rg" style="background:conic-gradient(' + col + ' 0 ' + used + '%, #E6ECE9 ' + used + '% 100%);"></div>'
      + '<div class="in ' + (over ? 'att-red' : 'att-lunch') + '"><i>🍽</i>' + inner + '</div></div><div class="att-lb">Back</div></div>';
  }
  function render() {
    var s = slot();
    var card = homeCard();
    if (ATT.state === 'hidden') { if (s) s.remove(); if (card) card.remove(); document.body.classList.remove('att-on'); return; }
    injectCss();
    document.body.classList.add('att-on');
    if (s) {
      var inE = last(['clock_in']), pend = inE && inE.status === 'pending';
      var html = '';
      // Out (Time Off or work) without having clocked in: still I'm Back.
      var oNi = ATT.state === 'not_in' && (ATT.openWork || ATT.openPersonal);
      if (oNi) html = soft('att-g-back', '↩', 'I’m Back', 'Out ' + dur((Date.now() - new Date(oNi.time_out).getTime()) / 60000));
      else if (ATT.state === 'not_in') html = soft('att-g-in', '▶', 'Clock In', clock(new Date()));
      else if (ATT.state === 'in') html = soft('att-g-out', '■', 'Clock Out', pend ? 'Pending' : 'In ' + shortClock(inE.at));
      else if (ATT.state === 'out') { var o = ATT.openWork || ATT.openPersonal; html = soft('att-g-back', '↩', 'I’m Back', 'Out ' + dur((Date.now() - new Date(o.time_out).getTime()) / 60000)); }
      else if (ATT.state === 'lunch') html = lunchRing();
      else if (ATT.state === 'done') { var oe = last(['clock_out']); html = soft('att-g-done', '✓', 'Done', shortClock(inE.at) + ' – ' + shortClock(oe.at)); }
      else if (ATT.state === 'leave') html = ATT.leave.edo ? soft('att-g-edo', '🏆', 'On Leave', 'Event Day Off') : soft('att-g-leave', '🌴', 'On Leave', ATT.leave.label);
      s.innerHTML = html;
    }
    renderHomeCard();
    clearTimeout(ATT.timer);
    ATT.timer = setTimeout(function () { if (ATT.state !== 'hidden') render(); }, 30000);
  }
  function homeCard() { return document.getElementById('att-home'); }
  // ── The "my day" strip at the top of Home ──
  function stripAnchor() {
    return document.querySelector('#screen-home .dashboard-grid') || document.querySelector('#screen-dashboard .dashboard-grid');
  }
  function pctOf(min, s) { return Math.max(0, Math.min(100, Math.round((min - DAY_START) / (s.barEnd - DAY_START) * 1000) / 10)); }
  // What each part of today was: w worked · ow out for work · op personal · lu lunch.
  function segments() {
    var segs = [], mode = null, from = null;
    var MODE = { clock_in: 'w', lunch_out: 'lu', switch_lunch: 'lu', lunch_back: 'w', leave_work: 'ow', switch_work: 'ow', leave_personal: 'op', switch_personal: 'op', back: 'w', clock_out: null };
    live().forEach(function (e) {
      if (!(e.kind in MODE)) return;
      var t = new Date(e.at);
      if (mode && from) segs.push([mode, from, t]);
      mode = MODE[e.kind]; from = mode ? t : null;
    });
    if (mode && from) segs.push([mode, from, new Date()]);
    // Went out from the Time Off screen without the button: split at its Time Out.
    var o = ATT.state === 'out' && (ATT.openWork || ATT.openPersonal);
    if (o && segs.length && segs[segs.length - 1][0] === 'w') {
      var lastSeg = segs[segs.length - 1], ot = new Date(o.time_out);
      if (ot > lastSeg[1]) { lastSeg[2] = ot; segs.push([ATT.openWork ? 'ow' : 'op', ot, new Date()]); }
    }
    // Missed Time Off logged later: personal time on top of the work time.
    (ATT.backfilled || []).forEach(function (b) { segs.push(['op', new Date(b.time_out), new Date(b.time_in), 'bf']); });
    return segs;
  }
  function workedMin(segs) {
    var w = segs.reduce(function (n, x) { return n + ((x[0] === 'w' || x[0] === 'ow') && !x[3] ? (x[2] - x[1]) / 60000 : 0); }, 0);
    // Take out logged-later time that falls inside worked time.
    segs.filter(function (x) { return x[3] === 'bf'; }).forEach(function (b) {
      segs.forEach(function (x) { if ((x[0] === 'w' || x[0] === 'ow') && !x[3]) { var ov = Math.min(x[2], b[2]) - Math.max(x[1], b[1]); if (ov > 0) w -= ov / 60000; } });
    });
    return Math.max(0, w);
  }
  function lunchMin(segs) { return segs.reduce(function (n, x) { return n + (x[0] === 'lu' ? (x[2] - x[1]) / 60000 : 0); }, 0); }
  function trackHtml(s, segs, showNow) {
    var lv = ATT.leave, h = '';
    if (s.lunch && !(lv && lv.type === 'FULL')) h += '<i class="lw" style="left:' + pctOf(LUNCH_FROM, s) + '%;width:' + (pctOf(LUNCH_TO, s) - pctOf(LUNCH_FROM, s)) + '%"></i>';
    var lvA = lv && (lv.type === 'FULL' ? [DAY_START, s.barEnd] : lv.type === 'AM' ? [DAY_START, AM_END] : lv.type === 'PM' ? [AM_END, s.barEnd] : null);
    if (lvA) h += '<i class="lv" style="left:' + pctOf(lvA[0], s) + '%;width:' + (pctOf(lvA[1], s) - pctOf(lvA[0], s)) + '%"></i>';
    segs.forEach(function (x) {
      var a = pctOf(minsOfDay(x[1]), s), b = pctOf(minsOfDay(x[2]), s);
      if (b > a) h += '<i class="' + x[0] + '" style="left:' + a + '%;width:' + Math.max(1, b - a) + '%"></i>';
    });
    if (showNow) h += '<i class="now" style="left:' + pctOf(minsOfDay(), s) + '%"></i>';
    var marks = [[DAY_START, '8:00', 'l']];
    if (lv && lv.type === 'FULL') { /* just the ends */ }
    else if (lv && lv.type === 'AM') marks.push([AM_END, '12:00'], [PM_START, '1:30']);
    else if (lv && lv.type === 'PM') marks.push([AM_END, '12:00']);
    else if (s.lunch) marks.push([LUNCH_FROM, '11:00'], [LUNCH_TO, '2:00']);
    if (!(lv && lv.type === 'PM' && s.barEnd === AM_END)) marks.push([s.barEnd, s.barEnd === SAT_END ? '12:00' : '4:30', 'r']);
    return '<div class="att-trk">' + h + '</div><div class="att-tk">' + marks.map(function (m) {
      return '<span class="' + (m[2] || '') + '" style="left:' + pctOf(m[0], s) + '%">' + m[1] + '</span>';
    }).join('') + '</div>';
  }
  function whereText(e) {
    if (!e) return '';
    if (e.status === 'pending') return '⏳ Waiting for HR to confirm';
    if (e.location === 'office') return '📍 Office · ' + e.distance_m + ' m from the pin';
    if (e.location === 'outside') return '📍 ' + fmtDist(e.distance_m) + ' from the office' + (e.reason ? ' · ' + e.reason : '');
    if (e.location === 'not_checked') return 'From outside';
    return '📍 Location not confirmed';
  }
  function renderHomeCard() {
    var anchor = stripAnchor();
    if (!anchor) return;
    var c = homeCard();
    if (!c) { c = document.createElement('div'); c.id = 'att-home'; }
    if (c.nextSibling !== anchor) anchor.parentNode.insertBefore(c, anchor);
    var s = sched(), lv = ATT.leave, segs = segments(), worked = workedMin(segs);
    var inE = last(['clock_in']), outE = last(['clock_out']);
    var trial = ATT.settings && ATT.settings.status === 'testers' ? ' · TRIAL' : '';
    var lvChip = lv && lv.type !== 'FULL' ? (lv.type === 'HOURLY' ? '🌴 Hourly leave' : '🌴 ' + lv.type + ': ' + lv.label) : '';
    var cls = '', k = 'MY ATTENDANCE · TODAY' + trial, big, sub, pill, line = [], action = null, pillCls = '', now = true, bigSm = false;
    var lvNote = lv && lv.type !== 'FULL' ? (lv.type === 'HOURLY' ? '🌴 Hourly leave' : '🌴 ' + lv.type + ' leave') : '';
    // A personal Time Off planned for later today: one tap to change or cancel it.
    var nextPlan = (ATT.planned || [])[0];
    var planAction = nextPlan && typeof tpAt === 'function' ? { label: '📅 ' + nextPlan.reason + ' at ' + clock(tpAt(nextPlan)), note: 'Tap to change or cancel', js: 'attOpenTimeOff(\'personal\')' } : null;
    if (ATT.state === 'leave') {
      cls = lv.edo ? 'edo' : 'leave'; k = (lv.edo ? 'EVENT DAY OFF' : 'ON LEAVE TODAY') + trial; big = lv.edo ? 'Event Day Off 🏆' : 'Day off today'; bigSm = true;
      sub = lv.edo ? (lv.event ? lv.event + ' · reward' : 'Your reward day') : lv.label + ' · full day';
      pill = lv.edo ? '🏆 Full day' : '🌴 Full day'; line = ['Nothing to clock today', 'not marked absent']; now = false;
    } else if (ATT.state === 'not_in' && ATT.estate) {
      cls = 'estate'; k = 'ESTATE TRIP TODAY' + trial; big = 'Estate trip'; bigSm = true;
      sub = '🚙 ' + (ATT.estate.estate_name || 'Estate'); pill = clock(new Date());
      line = ['Clock In works from the estate, no office check'];
    } else if (ATT.state === 'not_in') {
      cls = 'notin';
      if (lv && lv.type === 'AM') { big = 'Morning leave'; bigSm = true; sub = lv.label + ' · AM half day · come in by 1:30 PM'; pill = '🌴 AM leave'; pillCls = 'lv'; line = ['Not late until 1:30 PM', 'no lunch break today']; }
      else if (new Date().getDay() === 0) { big = 'Sunday'; bigSm = true; sub = 'No work today'; pill = clock(new Date()); }
      else {
        big = 'Not clocked in'; bigSm = true; sub = 'Work starts ' + hm(s.start) + ' · tap ▶ Clock In at the office'; pill = clock(new Date());
        line = [s.sat ? 'Sat 8:00 AM – 12:00 PM' : lv && lv.type === 'PM' ? '🌴 PM leave · work 8:00 AM – 12:00 PM' : 'Mon–Fri 8:00 AM – 4:30 PM'];
        if (lvNote && lv.type === 'HOURLY') line.push(lvNote);
      }
      action = planAction;
    } else if (ATT.state === 'lunch') {
      var left = lunchLeftMin(), o = lunchOut();
      cls = left < 0 ? 'over' : 'lunch'; k = 'ON LUNCH' + trial;
      big = left < 0 ? dur(-left) + '<small>over</small>' : dur(left) + '<small>left</small>';
      sub = 'Back by ' + clock(new Date(new Date(o.at).getTime() + LUNCH_MIN * 60000)) + ' · left ' + clock(o.at);
      pill = '🍽 Lunch'; line = ['In ' + clock(inE.at), dur(worked) + ' worked'];
      action = planAction;
    } else if (ATT.state === 'out') {
      var ou = ATT.openWork || ATT.openPersonal;
      cls = 'out'; k = (ATT.openWork ? 'OUT FOR WORK' : 'PERSONAL TIME OFF') + trial;
      big = dur((Date.now() - new Date(ou.time_out).getTime()) / 60000) + '<small>out</small>';
      var what = ATT.openWork ? ATT.openWork.purpose : ATT.openPersonal.reason;
      sub = 'Since ' + clock(ou.time_out) + (ou.planned_time_out ? ' (as planned)' : '') + (what ? ' · ' + what : '');
      pill = ATT.openWork ? '💼 Work' : '🚶 Personal'; line = ['In ' + clock(inE.at), dur(worked) + ' worked'];
      if (ATT.openPersonal && typeof tpCanDidntGo === 'function' && tpCanDidntGo(ATT.openPersonal))
        action = { label: '✕ Didn’t go? Cancel', note: 'No charge · until ' + tpDidntGoUntil(ATT.openPersonal), js: 'tpDidntGo(' + ATT.openPersonal.id + ')', color: '#1F63B0' };
    } else if (ATT.state === 'done') {
      cls = 'done'; k = 'DONE FOR TODAY' + (lv && lv.type === 'PM' ? ' · PM LEAVE' : '') + trial; now = false;
      big = dur(worked) + '<small>worked</small>';
      var lm = lunchMin(segs);
      sub = clock(inE.at) + ' – ' + clock(outE.at) + (lm ? ' · lunch ' + dur(lm) : '') + (lv && lv.type === 'AM' ? ' · AM leave' : '');
      pill = '✓ Done';
      line = ['In: ' + whereText(inE).replace(' from the pin', '').replace(' · ', ' ')];
      line.push(lv && lv.type === 'PM' ? 'PM leave, not leaving early' : 'Out: ' + whereText(outE).replace(' from the pin', '').replace(' · ', ' '));
    } else { // in
      big = clock(inE.at) + '<small>clocked in</small>'; sub = whereText(inE);
      pill = inE.status === 'pending' ? '⏳ Pending' : '✓ At work';
      if (lvNote) line.push(lvNote);
      if (ATT.estate) line.push('🚙 ' + (ATT.estate.estate_name || 'Estate trip'));
      line.push(dur(worked) + ' worked');
      // Half days stay on one line: AM leave ends at the usual time (it's on
      // the bar), so say there's no lunch; PM leave says the early finish
      // (the afternoon shows as leave on the bar).
      if (lv && lv.type === 'AM') line.push('no lunch today');
      else if (lv && lv.type === 'PM') line.push('out at 12:00 PM');
      else line.push('Clock out from ' + hm(s.end));
      action = planAction;
    }
    var lines = live().map(function (e) {
      var chip = e.location === 'office' ? '<span class="att-chip att-c-ok">📍 Office · ' + e.distance_m + ' m</span>'
        : e.location === 'outside' ? '<span class="att-chip att-c-amb">📍 ' + fmtDist(e.distance_m) + (e.reason ? ' · ' + esc(e.reason) : '') + '</span>'
        : e.location === 'not_checked' ? '<span class="att-chip att-c-grey">' + (e.reason === 'As planned' ? '📅 as planned' : 'from outside') + '</span>'
        : '<span class="att-chip att-c-grey">? Location unknown</span>';
      if (e.status === 'pending') chip = '<span class="att-chip att-c-amb">⏳ Waiting for HR</span>';
      if (e.status === 'approved') chip = '<span class="att-chip att-c-ok">✓ Confirmed by HR</span>';
      return { at: new Date(e.at), html: '<div class="att-line"><span class="tt">' + clock(e.at) + '</span><span class="ww">' + esc(kindLabel(e)) + '</span>' + chip + '</div>' };
    }).concat((ATT.backfilled || []).map(function (b) {
      return { at: new Date(b.time_out), html: '<div class="att-line"><span class="tt">' + clock(b.time_out) + '</span><span class="ww">📝 Logged later · ' + esc(b.reason) + ' until ' + clock(b.time_in) + '</span><span class="att-chip att-c-grey">no location</span></div>' };
    })).sort(function (x, y) { return x.at - y.at; });
    var tapCount = lines.length;
    lines = lines.map(function (x) { return x.html; }).join('');
    var rejected = ATT.events.filter(function (e) { return e.status === 'rejected'; });
    c.innerHTML = '<div class="att-st ' + cls + '" onclick="attToggleLines(event)">'
      + '<div class="k">' + k + '</div>'
      + '<div class="row"><div><div class="big' + (bigSm ? ' sm' : '') + '">' + big + '</div><div class="sub">' + esc(sub) + '</div></div><div class="pill ' + pillCls + '">' + esc(pill) + '</div></div>'
      + trackHtml(s, segs, now)
      + (line.length ? '<div class="line">' + esc(line.join('  ·  ')) + '</div>' : '')
      + (action ? '<div class="act"><button onclick="event.stopPropagation();' + action.js + '"' + (action.color ? ' style="color:' + action.color + '"' : '') + '>' + esc(action.label) + '</button><span>' + esc(action.note) + '</span></div>' : '')
      + (rejected.length ? '<div class="note">HR couldn’t confirm your ' + esc(kindLabel(rejected[0]).toLowerCase()) + ' at ' + clock(rejected[0].at) + '. Please speak to HR.</div>' : '')
      + (lines ? (ATT.showLines ? '<div class="lines">' + lines + '</div><div class="more">▴ Hide today’s taps</div>' : '<div class="more">▾ Today’s taps (' + tapCount + ')</div>') : '')
      + '</div>';
  }
  window.attToggleLines = function () { ATT.showLines = !ATT.showLines; renderHomeCard(); };
  window.attOpenTimeOff = function (side) { openTimeOff(side); };
  function fmtDist(m) { return m == null ? '?' : m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m'; }
  function kindLabel(e) {
    return { clock_in: 'Clocked in', clock_out: 'Clocked out', lunch_out: 'Out for lunch', lunch_back: 'Back from lunch', leave_work: 'Out for work', leave_personal: 'Personal time off', back: 'I’m back', switch_lunch: '→ Lunch', switch_work: '→ Out for work', switch_personal: '→ Personal time' }[e.kind] || e.kind;
  }

  // ── UI: sheets ──
  function sheet(html) {
    closeSheet();
    injectCss();
    var ov = document.createElement('div'); ov.className = 'att-ov'; ov.id = 'att-ov';
    ov.innerHTML = '<div class="att-sh" role="dialog">' + html + '</div>';
    ov.addEventListener('click', function (e) { if (e.target === ov && !ATT.busy) closeSheet(); });
    document.body.appendChild(ov);
    return ov;
  }
  function closeSheet() { var o = document.getElementById('att-ov'); if (o) o.remove(); }
  window.attClose = closeSheet;
  function checking(title) { sheet('<h4>' + esc(title) + '</h4><div class="att-spin"></div><p style="text-align:center;">Checking your location… (only now, not tracked)</p>'); }
  function opt(icon, title, sub, onclick, disabled, bg) {
    return '<button type="button" class="att-opt"' + (disabled ? ' disabled' : ' onclick="' + onclick + '"') + '><span class="ic"' + (bg ? ' style="background:' + bg + '"' : '') + '>' + icon + '</span><span><b>' + esc(title) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</span></button>';
  }
  function done(title, sub) {
    sheet('<div class="att-res ok"><div class="big">✓</div><div><b>' + esc(title) + '</b><span>' + esc(sub || '') + '</span></div></div><button class="att-btn" onclick="attClose()">OK</button>');
    setTimeout(function () { var o = document.getElementById('att-ov'); if (o && o.querySelector('.att-res.ok')) closeSheet(); }, 2500);
  }
  function locText(r) { return r.location === 'office' ? '📍 At office · ' + r.distance_m + ' m' : r.location === 'outside' ? '📍 ' + fmtDist(r.distance_m) + ' from the office' : r.distance_m != null ? '📍 About ' + fmtDist(r.distance_m) + ' away (± ' + r.accuracy_m + ' m)' : 'Location not available'; }

  // ── the tap ──
  window.attTap = function () {
    if (ATT.busy) return;
    if (ATT.state === 'not_in' && (ATT.openWork || ATT.openPersonal) && typeof soImBack === 'function') return soImBack(); // js/still-out.js
    if (ATT.state === 'not_in') return needOffice('clock_in', 'Clock In');
    if (ATT.state === 'in') return goingOutSheet();
    if (ATT.state === 'out') return whatNowSheet();
    if (ATT.state === 'lunch') return needOffice('lunch_back', 'Back from lunch');
    if (ATT.state === 'done') return sheet('<h4>Done for today</h4><p>Your day is recorded. See the Home card for the details.</p><button class="att-btn" onclick="attClose()">OK</button>');
    // Full-day leave or Event Day Off: nothing to clock, even if they come
    // in to work (the day is covered by the leave).
    if (ATT.state === 'leave') return sheet((ATT.leave.edo
        ? '<h4>🏆 It’s your Event Day Off</h4><p>' + esc(ATT.leave.event ? ATT.leave.event + ' · reward' : 'Your reward day') + ' (full day).</p>'
        : '<h4>🌴 You’re on leave today</h4><p>' + esc(ATT.leave.label) + ' (full day).</p>')
      + '<div class="att-tips">There’s nothing to clock in or out today, even if you come in to work.</div>'
      + '<button class="att-btn" onclick="attClose()">OK, enjoy my day off</button>');
  };
  window.attClockInOnLeave = function () { needOffice('clock_in', 'Clock In'); };
  // A clock-in on a full-day leave carries a note for HR.
  function leaveNote(kind) { return kind === 'clock_in' && ATT.leave && ATT.leave.type === 'FULL' ? { reason: 'Clocked in on a leave day (' + ATT.leave.label + ')' } : {}; }

  // Clock In / I'm back / Back from lunch: the office is required.
  async function needOffice(kind, title) {
    ATT.busy = true;
    checking(title);
    var r = await checkLocation();
    ATT.busy = false;
    // Estate trip day: tapping is optional and works from wherever they are
    // (the location is still recorded, marked "Estate trip").
    if (ATT.estate && r.location !== 'office') {
      try {
        await finishOffice(kind, r, { status: 'ok', reason: 'Estate trip' });
        done(title + ' · ' + clock(new Date()), '🚙 Estate trip · ' + (ATT.estate.estate_name || '') + (r.distance_m != null ? ' · ' + fmtDist(r.distance_m) + ' from the office' : ''));
      } catch (e) { if (e && e.cancelled) return; sheet('<h4>Couldn’t save</h4><p>Please check your internet connection and try again.</p><button class="att-btn" onclick="attClose()">OK</button>'); }
      return;
    }
    if (r.location === 'office') {
      try {
        await finishOffice(kind, r, Object.assign({ status: 'ok' }, leaveNote(kind)));
        ATT.tries[kind] = 0;
        done(title + ' · ' + clock(new Date()), locText(r));
      } catch (e) { if (e && e.cancelled) return; sheet('<h4>Couldn’t save</h4><p>Please check your internet connection and try again.</p><button class="att-btn" onclick="attClose()">OK</button>'); }
      return;
    }
    ATT.tries[kind] = (ATT.tries[kind] || 0) + 1;
    ATT.lastTries = (ATT.lastTries || []).concat([{ at: new Date().toISOString(), distance_m: r.distance_m, accuracy_m: r.accuracy_m, error: r.error || null }]).slice(-3);
    var n = ATT.tries[kind];
    var why = r.error === 'denied' ? 'Location is turned off for MJMConnect.' : r.error === 'no-office' ? 'The office location hasn’t been set yet (admin → Attendance → Settings).' : r.error ? 'The phone couldn’t get a location.' : locText(r);
    var html = '<div class="att-res bad"><div class="big">✕</div><div><b>' + (n >= 2 ? 'Still can’t confirm your location' : 'Can’t confirm you’re at the office') + '</b><span>' + esc(why) + '</span></div></div>'
      + '<div class="att-tries"><i class="x"></i><i' + (n >= 2 ? ' class="x"' : '') + '></i></div>';
    if (n < 2) {
      html += '<div class="att-tips"><b>Try this:</b> step near a window or the door · make sure <b>Precise location</b> is on for MJMConnect · wait a few seconds, then try again.</div>'
        + '<button class="att-btn" onclick="attRetry(\'' + kind + '\',\'' + esc(title) + '\')">↻ Try again</button><button class="att-btn ghost" onclick="attClose()">Cancel</button>';
    } else {
      html += '<div style="font-size:13px;font-weight:800;margin:4px 0 8px;">I’m at the office: ask HR to confirm</div>'
        + '<select class="att-in" id="att-hr-reason"><option>Phone can’t get my location</option><option>Location is off on my phone</option><option value="other">Other…</option></select>'
        + '<input class="att-in" id="att-hr-other" placeholder="Reason" style="display:none;">'
        + '<button class="att-btn amber" onclick="attAskHr(\'' + kind + '\',\'' + esc(title) + '\')">Send to HR · ' + esc(title.toLowerCase()) + ' ' + clock(new Date()) + '</button>'
        + '<button class="att-btn ghost" onclick="attRetry(\'' + kind + '\',\'' + esc(title) + '\')">↻ Try once more</button>'
        + '<div class="att-tips" style="margin-top:10px;"><b>iPhone:</b> Settings → Privacy &amp; Security → Location Services → Safari Websites → While Using + Precise Location on.<br><b>Android:</b> Settings → Location → App permissions → Chrome → Allow while using + Use precise location.</div>';
    }
    sheet(html);
    var sel = document.getElementById('att-hr-reason');
    if (sel) sel.onchange = function () { document.getElementById('att-hr-other').style.display = sel.value === 'other' ? 'block' : 'none'; };
  }
  window.attRetry = function (kind, title) { needOffice(kind, title); };
  window.attAskHr = async function (kind, title) {
    var sel = document.getElementById('att-hr-reason'), other = document.getElementById('att-hr-other');
    var reason = sel.value === 'other' ? (other.value || '').trim() : sel.value;
    if (!reason) { alert('Please give a reason.'); return; }
    var lastTry = ATT.lastTries && ATT.lastTries[ATT.lastTries.length - 1] || {};
    try {
      await finishOffice(kind, { location: lastTry.error ? 'unknown' : 'unclear', distance_m: lastTry.distance_m, accuracy_m: lastTry.accuracy_m }, { status: 'pending', reason: reason, tries: ATT.lastTries || [] });
      ATT.tries[kind] = 0; ATT.lastTries = [];
      sheet('<div class="att-res pend"><div class="big">⏳</div><div><b>' + esc(title) + ' ' + clock(new Date()) + ' · waiting for HR</b><span>“' + esc(reason) + '”</span></div></div><p>You can carry on with your day. HR will confirm it.</p><button class="att-btn" onclick="attClose()">OK</button>');
    } catch (e) { if (e && e.cancelled) return; alert('Could not send to HR. Please try again.'); }
  };
  // Save the event, and for "I'm back" end the open outing too.
  async function finishOffice(kind, r, extra) {
    if (kind === 'back') {
      // The Time In remark box comes next: don't leave this sheet on top of it.
      closeSheet();
      var ok = await endOpenOuting();
      if (!ok) { var c = new Error('outing not ended'); c.cancelled = true; throw c; } // e.g. Cancel on the remark box
    }
    await record(kind, r, extra);
    computeState(); render();
  }
  // Ends the open Out for Work / personal Time Off with the existing Time In
  // (which asks for the optional remark and applies the Time Off limits).
  async function endOpenOuting() {
    ATT.inBack = true; // attGuardBack lets this Time In through
    try { return await endOpenOutingInner(); } finally { ATT.inBack = false; }
  }
  async function endOpenOutingInner() {
    var u = ATT.me || me();
    if (ATT.openWork && typeof woTimeIn === 'function') {
      await woTimeIn(ATT.openWork.id);
      var still = typeof woMyOpenOuting === 'function' ? await woMyOpenOuting(u.email) : null;
      if (still) return false;
      ATT.openWork = null;
    } else if (ATT.openPersonal) {
      var fn = isAdminPage() ? window.adminTimeInNow : window.timeInNow;
      if (typeof fn === 'function') await fn(ATT.openPersonal.id);
      var p = await req('GET', 'time_off_records?id=eq.' + ATT.openPersonal.id + '&select=time_in');
      if (!p || !p[0] || !p[0].time_in) return false;
      ATT.openPersonal = null;
    }
    return true;
  }

  // In the office: what are you doing next?
  function goingOutSheet() {
    var sat = isSaturday(), lunchOk = lunchAllowedNow(), half = ATT.leave && (ATT.leave.type === 'AM' || ATT.leave.type === 'PM');
    var lunchSub = sat ? 'No lunch break on Saturday' : half ? 'No lunch break on a half day' : lunchTakenToday() ? 'Already taken today' : minsOfDay() < LUNCH_FROM ? 'From 11:00 AM' : minsOfDay() >= LUNCH_TO ? 'Lunch window was 11:00 AM – 2:00 PM' : 'Up to 1½ hours';
    sheet('<h4>Going out?</h4><p>Your location is noted now. Work and personal time are recorded when you tap Time Out on the next screen.</p>'
      + opt('🍽', 'Lunch', lunchSub, 'attLeave(\'lunch_out\')', !lunchOk, '#FFF6E5')
      + opt('💼', 'Out for work', 'Fill in where to & what for on the next screen', 'attLeave(\'leave_work\')', false, '#EEEDFE')
      + opt('🚶', 'Personal time off', 'Counts in your 4 hours this month', 'attLeave(\'leave_personal\')', false)
      + opt('🏠', 'Clock out for the day', '', 'attClockOut()', false, '#FCEBEB')
      + '<button class="att-btn ghost" onclick="attClose()">Cancel</button>');
  }
  window.attLeave = async function (kind) {
    ATT.busy = true; checking(kind === 'lunch_out' ? 'Out for lunch' : 'Going out');
    var r = await checkLocation(10000);
    ATT.busy = false;
    if (kind !== 'lunch_out') {
      // Out for work / personal: nothing is saved yet. The location is kept
      // and recorded once Time Out is tapped on the form (reconcileLeave).
      ATT.pendingLeave = { kind: kind, loc: r, when: Date.now() };
      closeSheet();
      openTimeOff(kind === 'leave_work' ? 'work' : 'personal');
      return;
    }
    try { await record(kind, r, r.location === 'office' ? {} : { reason: 'Left from outside the office' }); } catch (e) { alert('Could not save. Please try again.'); closeSheet(); return; }
    computeState(); render();
    done('Out for lunch · ' + clock(new Date()), 'Back by ' + clock(new Date(Date.now() + LUNCH_MIN * 60000)));
  };
  function openTimeOff(kindSide) {
    if (isAdminPage()) { if (typeof switchTabByName === 'function') switchTabByName('timeoff'); }
    else { if (typeof switchNav === 'function') switchNav('timeoff'); if (typeof loadTimeOff === 'function') loadTimeOff(); }
    setTimeout(function () { if (typeof woSwitchKind === 'function') woSwitchKind(kindSide); }, 400);
  }

  // Out (work or personal): back, or switch from where you are.
  function whatNowSheet() {
    var onWork = !!ATT.openWork;
    sheet('<h4>What now?</h4><p>Coming back to the office is checked by location. Switching what you’re doing can be done from anywhere.</p>'
      + opt('✓', 'I’m back at the office', 'Location checked', 'attBack()', false, '#E3F2EC')
      + opt('🍽', 'Going for lunch from here', lunchAllowedNow() ? 'Lunch 1½ hours starts now' : (isSaturday() ? 'No lunch break on Saturday' : !sched().lunch ? 'No lunch break on a half day' : lunchTakenToday() ? 'Already taken today' : 'Only between 11:00 AM and 2:00 PM'), 'attSwitch(\'switch_lunch\')', !lunchAllowedNow(), '#FFF6E5')
      + (onWork ? opt('🚶', 'Continue with personal time', 'Only this part counts in your 4 hours', 'attSwitch(\'switch_personal\')', false)
                : opt('💼', 'Switch to work from here', 'Fill in where to & what for on the next screen · HR will see it', 'attSwitchWork()', false, '#EEEDFE'))
      + opt('🏠', 'Clock out from here', 'End of day outside, e.g. estate trip', 'attClockOut()', false, '#FCEBEB')
      + '<button class="att-btn ghost" onclick="attClose()">Cancel</button>');
  }
  window.attBack = function () { needOffice('back', 'I’m back'); };
  // Time In on the Time Off screens (personal and 💼 Work) goes through the
  // same office check as ↩ I'm Back. Returns true when the Time In may go
  // ahead as normal (attendance off for this person, not out, or it's the
  // round button itself ending the outing).
  window.attGuardBack = async function () {
    if (ATT.inBack || ATT.state === 'hidden') return true;
    try { await load(); } catch (e) { return true; }
    if (ATT.state !== 'out') return true;
    needOffice('back', 'I’m back');
    return false;
  };
  // Time Out on the Time Off / 💼 Work screens while on lunch: the round
  // button only offers Back from lunch, so these screens follow the same
  // rule instead of starting an outing the round button doesn't know about.
  // Returns true when the Time Out may go ahead.
  window.attGuardLeave = async function () {
    if (ATT.state === 'hidden') return true;
    try { await load(); } catch (e) { return true; }
    if (ATT.state !== 'lunch') return true;
    var o = lunchOut(), backBy = new Date(new Date(o.at).getTime() + LUNCH_MIN * 60000);
    sheet('<h4>🍽 You’re on lunch</h4><p>Back by <b>' + clock(backBy) + '</b>. Tap the round <b>Back</b> button when you’re back from lunch. If you need to go out again after that, Time Out here.</p>'
      + '<button class="att-btn" onclick="attClose()">OK</button>');
    return false;
  };
  window.attSwitch = async function (kind) {
    ATT.busy = true; checking('Switching');
    var r = await checkLocation(8000); // recorded, never blocks
    ATT.busy = false; closeSheet();
    // Straight to lunch: the Time Off / Out for Work ends with the remark
    // "Straight to lunch" (shown with its back-by time), no remark box.
    if (kind === 'switch_lunch') window.tiPresetRemark = typeof TI_STRAIGHT_TO_LUNCH === 'string' ? TI_STRAIGHT_TO_LUNCH : 'Straight to lunch';
    var ok;
    try { ok = await endOpenOuting(); } finally { window.tiPresetRemark = null; }
    if (!ok) return;
    if (kind !== 'switch_lunch') {
      // The new outing is recorded at its Time Out on the form, with this
      // location (reconcileLeave). Where to & what for is asked there.
      ATT.pendingLeave = { kind: kind, loc: r, when: Date.now() };
      computeState(); render();
      openTimeOff(kind === 'switch_work' ? 'work' : 'personal');
      return;
    }
    try { await record(kind, r, {}); } catch (e) { alert('Could not save. Please try again.'); return; }
    computeState(); render();
    done('On lunch since ' + clock(new Date()), 'Back by ' + clock(new Date(Date.now() + LUNCH_MIN * 60000)));
  };
  window.attSwitchWork = function () { attSwitch('switch_work'); };

  // Clock out: at the office it's done; outside it needs a reason.
  // Clock out for the day: asks first (a mis-tap from the menu shouldn't
  // end the day), then checks the location.
  window.attClockOut = function () {
    var now = new Date(), s = sched(), m = minsOfDay(now);
    var o = ATT.openWork || ATT.openPersonal;
    var early = m < s.end && !(ATT.leave && ATT.leave.type === 'FULL');
    sheet('<h4>🏠 Clock out for the day?</h4>'
      + '<p>' + clock(now) + ' · ' + dur(workedMin(segments())) + ' worked today.</p>'
      + (early ? '<div class="att-tips" style="background:#FFF6E5;color:#854F0B;"><b>It’s before ' + hm(s.end) + '.</b> HR will see this as leaving early.</div>' : '')
      + (o ? '<div class="att-tips">Your ' + (ATT.openWork ? 'Out for Work' : 'personal Time Off') + ' (' + esc(ATT.openWork ? ATT.openWork.purpose || '' : ATT.openPersonal.reason || '') + ') ends now too.</div>' : '')
      + '<button class="att-btn" style="background:#C0392B;" onclick="attClockOutGo()">■ Clock Out at ' + clock(now) + '</button>'
      + '<button class="att-btn ghost" onclick="attClose()">Cancel — not yet</button>');
  };
  window.attClockOutGo = async function () {
    ATT.busy = true; checking('Clock Out');
    var r = await checkLocation();
    ATT.busy = false;
    if (r.location === 'office') return saveClockOut(r, {});
    if (ATT.estate) return saveClockOut(r, { reason: 'Estate trip' });
    sheet('<h4>' + (r.location === 'outside' ? '📍 You’re about ' + esc(fmtDist(r.distance_m)) + ' from the office' : 'Location not confirmed') + '</h4>'
      + '<p>You can still clock out. Say why, and HR will see it marked.</p>'
      + '<select class="att-in" id="att-out-reason"><option>Estate trip</option><option>Work visit / client</option><option value="other">Other…</option></select>'
      + '<input class="att-in" id="att-out-other" placeholder="Reason" style="display:none;">'
      + '<button class="att-btn" id="att-out-go">Clock Out</button><button class="att-btn ghost" onclick="attClose()">Cancel</button>');
    var sel = document.getElementById('att-out-reason');
    sel.onchange = function () { document.getElementById('att-out-other').style.display = sel.value === 'other' ? 'block' : 'none'; };
    document.getElementById('att-out-go').onclick = function () {
      var reason = sel.value === 'other' ? document.getElementById('att-out-other').value.trim() : sel.value;
      if (!reason) { alert('Please give a reason.'); return; }
      saveClockOut(r, { reason: reason });
    };
  };
  async function saveClockOut(r, extra) {
    if (ATT.openWork || ATT.openPersonal) { closeSheet(); var ok = await endOpenOuting(); if (!ok) return; }
    try { await record('clock_out', r, extra); } catch (e) { alert('Could not save. Please try again.'); return; }
    computeState(); render();
    done('Clocked out · ' + clock(new Date()), r.location === 'office' ? locText(r) : extra.reason);
  }

  window.attReload = load;
  function start() {
    load();
    document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 300); });
  else setTimeout(start, 300);
})();

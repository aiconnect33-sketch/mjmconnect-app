// ── Personal Time Off: planned ahead, + checks for Log a Missed Time Off ──
// Used by the staff app (js/tab-timeoff.js) and the admin page's own Time Off
// (admin.html), which pass their page key: 'staff' or 'admin'.
//
// Planned ahead: a trip keyed in for a later time is kept in
// time_off_reminders (planned_date + planned_time, used = false) -- NOT in
// time_off_records -- so nothing that reads time_off_records (Currently Out,
// the 4h meter, reports, the Google Sheet) ever sees a trip that hasn't
// started. At the planned time it becomes a normal time_off_records row with
// time_out = the planned time and planned_time_out set, either:
//   * by the work-outing-reminders Edge Function (every minute), or
//   * by the app, whenever it's opened after that time (tpStartDue).
// Both "claim" the reminder first (used: false -> true), so it can only ever
// start once. 10 minutes before, the Edge Function sends a reminder.
//
// Didn't go: for 30 minutes after a planned trip starts, the staff member can
// cancel it themselves with no charge (tpDidntGo). After that, the usual
// "Request Cancellation" (HR approves) applies.
var TP = { list: [], timers: {}, editing: null };
var TP_DIDNT_GO_MIN = 30;
var TP_HEADS_UP_MIN = 10;

var TP_PAGE = {
  staff: {
    ids: { reason: 'timeoff-reason', date: 'timeoff-date', time: 'timeoff-time', hint: 'timeoff-plan-hint', go: 'timeoff-go' },
    cls: { group: 'book-form-group', label: 'book-form-label', input: 'book-form-input', btn: 'book-btn-primary', ghost: 'book-btn-ghost' },
    start: function (d) { return startTimeOff(d); },
    reload: function () { if (typeof loadTimeOff === 'function') loadTimeOff(); },
    monthly: function (email, ms) { return timeOffMonthlyMinutes(email, ms); },
    leaveNow: 'convertReminder', cancel: 'cancelReminder', missed: 'showBackfillForm()'
  },
  admin: {
    ids: { reason: 'admin-timeoff-reason', date: 'admin-timeoff-date', time: 'admin-timeoff-time', hint: 'admin-timeoff-plan-hint', go: 'admin-timeoff-go' },
    cls: { group: 'form-group', label: 'form-label', input: 'form-input no-icon', btn: 'btn-primary', ghost: 'btn-ghost' },
    start: function (d) { return adminStartTimeOff(d); },
    reload: function () {
      if (typeof loadAdminTimeOffSelf === 'function') loadAdminTimeOffSelf();
      if (typeof loadDbTimeOff === 'function') loadDbTimeOff();
    },
    monthly: function (email, ms) { return adminTimeOffMonthlyMinutes(email, ms); },
    leaveNow: 'adminConvertReminder', cancel: 'adminCancelReminder', missed: 'adminShowBackfillForm()'
  }
};

function tpEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function tpPad(n) { return String(n).padStart(2, '0'); }
function tpYmd(d) { d = d || new Date(); return d.getFullYear() + '-' + tpPad(d.getMonth() + 1) + '-' + tpPad(d.getDate()); }
function tpHHMM(d) { return tpPad(d.getHours()) + ':' + tpPad(d.getMinutes()); }
function tpClock(d) { d = new Date(d); var h = d.getHours(); return (h % 12 || 12) + ':' + tpPad(d.getMinutes()) + ' ' + (h >= 12 ? 'PM' : 'AM'); }
function tpMe() { try { return JSON.parse(localStorage.getItem('mjm_user') || '{}') || {}; } catch (e) { return {}; } }
// A reminder's start time, on this device's clock (Malaysia).
function tpAt(r) { return new Date(r.planned_date + 'T' + String(r.planned_time).slice(0, 5) + ':00'); }
function tpDayWord(d, upper) {
  var t = tpYmd(), y = tpYmd(d), tm = new Date(); tm.setDate(tm.getDate() + 1);
  var w = y === t ? 'today' : y === tpYmd(tm) ? 'tomorrow' : d.toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short' });
  return upper ? w.toUpperCase() : w;
}
async function tpReq(method, path, body) {
  var res = await fetch(SURL + '/rest/v1/' + path, {
    method: method,
    headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY, 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
    body: body ? JSON.stringify(body) : undefined
  });
  var text = await res.text(); var data = null; try { data = text ? JSON.parse(text) : null; } catch (e) {}
  if (!res.ok) { var err = new Error((data && data.message) || ('HTTP ' + res.status)); err.code = data && data.code; throw err; }
  return data;
}

// ── loading + starting ──
// My not-yet-started plans (yesterday onwards, so a missed one can be tidied).
async function tpLoadMine(email) {
  if (!email) return [];
  var y = new Date(); y.setDate(y.getDate() - 1);
  try {
    TP.list = (await tpReq('GET', 'time_off_reminders?staff_email=eq.' + encodeURIComponent(email) + '&used=eq.false&planned_date=gte.' + tpYmd(y) + '&order=planned_date.asc,planned_time.asc&limit=20')) || [];
  } catch (e) { TP.list = []; }
  return TP.list;
}
function tpUpcoming() { var now = Date.now(); return TP.list.filter(function (r) { return tpAt(r).getTime() > now; }); }
// Plans whose time has come -> real Time Off records. Returns how many started.
// One that can't start because they're already out stays as it is (its card
// says "Time In your other one first") until that one ends.
async function tpStartDue(email) {
  var started = 0, now = Date.now(), dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  var due = TP.list.filter(function (r) { return tpAt(r).getTime() <= now; });
  for (var i = 0; i < due.length; i++) {
    var r = due[i], at = tpAt(r);
    try {
      if (at < dayStart) { await tpReq('PATCH', 'time_off_reminders?id=eq.' + r.id + '&used=eq.false', { used: true }); continue; } // from an earlier day: never back-date a trip
      var open = await tpReq('GET', 'time_off_records?staff_email=eq.' + encodeURIComponent(email) + '&time_in=is.null&entry_type=neq.cancel_pending&entry_type=neq.voided&limit=1');
      if (open && open.length) continue;
      if (typeof woMyOpenOuting === 'function' && await woMyOpenOuting(email)) continue;
      var claimed = await tpReq('PATCH', 'time_off_reminders?id=eq.' + r.id + '&used=eq.false', { used: true });
      if (!claimed || !claimed.length) continue; // the server (or another device) got there first
      var rec = { staff_name: r.staff_name, staff_email: r.staff_email, reason: r.reason, time_out: at.toISOString(), planned_time_out: at.toISOString() };
      try { await tpReq('POST', 'time_off_records', rec); }
      catch (e) {
        if (e.code === 'PGRST204' || e.code === '42703') { delete rec.planned_time_out; await tpReq('POST', 'time_off_records', rec); }
        else { await tpReq('PATCH', 'time_off_reminders?id=eq.' + r.id, { used: false }); throw e; }
      }
      started++;
    } catch (e) {}
  }
  if (started) TP.list = TP.list.filter(function (r) { return tpAt(r).getTime() > now; });
  return started;
}
// Refresh by itself when the next plan is due to start, if the app is open.
function tpSchedule(reload, key) {
  key = key || 'page';
  clearTimeout(TP.timers[key]);
  var next = tpUpcoming()[0];
  if (!next) return;
  var ms = tpAt(next).getTime() - Date.now() + 1500;
  if (ms > 0 && ms < 24 * 3600000) TP.timers[key] = setTimeout(reload, ms);
}

// ── the form: Reason, Date, Time Out ──
function tpFormHtml(page) {
  var c = TP_PAGE[page].cls, ids = TP_PAGE[page].ids;
  return '<div class="card">'
    + '<div class="' + c.group + '"><label class="' + c.label + '">Reason</label>'
    + '<input class="' + c.input + '" id="' + ids.reason + '" placeholder="e.g. Bank errand, clinic appointment..."></div>'
    + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">'
    + '<div class="' + c.group + '"><label class="' + c.label + '">Date</label><input class="' + c.input + '" type="date" id="' + ids.date + '" onchange="tpFormChanged(\'' + page + '\')" oninput="tpFormChanged(\'' + page + '\')"></div>'
    + '<div class="' + c.group + '"><label class="' + c.label + '">Time Out</label><input class="' + c.input + '" type="time" id="' + ids.time + '" onchange="tpFormChanged(\'' + page + '\')" oninput="tpFormChanged(\'' + page + '\')"></div>'
    + '</div>'
    + '<div id="' + ids.hint + '" style="font-size:12px;font-weight:600;line-height:1.45;margin:-4px 0 10px;display:none;"></div>'
    + '<button class="' + c.btn + '" id="' + ids.go + '" style="margin-bottom:0;" onclick="tpSubmit(\'' + page + '\')">🚶 Time Out Now</button>'
    + '</div>';
}
// Fill in today / now once the form is on screen.
function tpInitForm(page) {
  var ids = TP_PAGE[page].ids;
  setTimeout(function () {
    var d = document.getElementById(ids.date), t = document.getElementById(ids.time);
    if (d && !d.value) d.value = tpYmd();
    if (t && !t.value) t.value = tpHHMM(new Date());
    tpFormChanged(page);
  }, 0);
}
function tpFormWhen(page) {
  var ids = TP_PAGE[page].ids;
  var d = document.getElementById(ids.date), t = document.getElementById(ids.time);
  var dv = d && d.value, tv = t && t.value;
  if (!dv || !tv || !/^\d{2}:\d{2}/.test(tv)) return null;
  return new Date(dv + 'T' + tv.slice(0, 5) + ':00');
}
function tpFormChanged(page) {
  var ids = TP_PAGE[page].ids, when = tpFormWhen(page);
  var hint = document.getElementById(ids.hint), go = document.getElementById(ids.go);
  if (!go) return;
  var now = Date.now(), text = '', color = '#854F0B', label = '🚶 Time Out Now', bg = '';
  if (when) {
    var diff = when.getTime() - now;
    if (tpYmd(when) < tpYmd()) { text = 'For an earlier day, use 📝 Log a Missed Time Off.'; color = '#A32D2D'; label = '🚶 Time Out'; }
    else if (diff > 60000) {
      label = '📅 Plan Time Off · ' + (tpYmd(when) === tpYmd() ? '' : tpDayWord(when) + ' ') + tpClock(when);
      text = '📅 ' + (tpYmd(when) === tpYmd() ? 'Later today' : 'On ' + tpDayWord(when)) + ': it starts by itself at ' + tpClock(when)
        + (diff > TP_HEADS_UP_MIN * 60000 ? '. You’ll get a reminder at ' + tpClock(new Date(when.getTime() - TP_HEADS_UP_MIN * 60000)) + '.' : '.');
      bg = '#1F63B0';
    } else if (diff < -60000) { label = '🚶 Confirm Time Out at ' + tpClock(when); text = '⏱ Left earlier? This records the time you went out.'; color = '#5F6F69'; }
  }
  go.textContent = label;
  go.style.background = bg;
  if (hint) { hint.textContent = text; hint.style.color = color; hint.style.display = text ? 'block' : 'none'; }
}
// Time Out Now / Plan says "Starting…" and ignores more taps until done, so
// a double tap can't save two records.
var TP_SUBMITTING = false;
async function tpSubmit(page) {
  if (TP_SUBMITTING) return;
  TP_SUBMITTING = true;
  var go = document.getElementById(TP_PAGE[page].ids.go), label = go ? go.textContent : '';
  if (go) { go.disabled = true; go.textContent = 'Starting…'; }
  try { return await tpSubmitOnce(page); } finally {
    TP_SUBMITTING = false;
    if (go && go.isConnected) { go.disabled = false; go.textContent = label; }
  }
}
async function tpSubmitOnce(page) {
  var P = TP_PAGE[page], ids = P.ids;
  var reasonEl = document.getElementById(ids.reason);
  var reason = reasonEl ? reasonEl.value.trim() : '';
  if (!reason) { alert('Please describe the reason for this Time Off.'); return; }
  var when = tpFormWhen(page);
  if (!when) { alert('Please choose the date and time.'); return; }
  if (tpYmd(when) < tpYmd()) { alert('That day has passed. Use "Log a Missed Time Off" for an earlier day.'); return; }
  if (when.getTime() > Date.now() + 60000) return tpPlan(page, reason, when);
  if (when.getTime() > Date.now()) when = new Date();
  return P.start(when);
}
async function tpPlan(page, reason, when) {
  var P = TP_PAGE[page], me = tpMe();
  if (!me.email) return;
  try {
    var monthStart = tpYmd(when).slice(0, 8) + '01';
    var used = await P.monthly(me.email, monthStart);
    if (used >= TIMEOFF_MONTHLY_CAP_MIN) {
      alert('Monthly limit reached\n\nYou\'ve used your full 4h Time Off allowance this month. Please go through Annual Leave instead of Time Off.');
      return;
    }
    if (used >= TIMEOFF_NEAR_LIMIT_MIN && !confirm('Low Time Off balance\n\nYou have ' + Math.round((TIMEOFF_MONTHLY_CAP_MIN - used) / 60) + 'h left this month. If this trip runs longer, it\'ll be flagged for HR to review.\n\nPlan it anyway?')) return;
    await tpReq('POST', 'time_off_reminders', { staff_name: me.name || me.email, staff_email: me.email, reason: reason, planned_date: tpYmd(when), planned_time: tpHHMM(when) });
    // Clear the form (it's refilled with today / now).
    [P.ids.reason, P.ids.date, P.ids.time].forEach(function (k) { var el = document.getElementById(k); if (el) el.value = ''; });
    P.reload();
    if (typeof attReload === 'function') attReload();
  } catch (e) { alert('Could not plan this Time Off. Please try again.'); }
}

// ── 📅 Upcoming cards ──
function tpUpcomingHtml(page, hasOpen) {
  var P = TP_PAGE[page], c = P.cls;
  return tpUpcoming().map(function (r) {
    var at = tpAt(r), editing = TP.editing === r.id;
    var mins = (at.getTime() - Date.now()) / 60000;
    return '<div class="to-out-banner" style="border-color:var(--amber-text);background:var(--amber-bg);">'
      + '<div class="to-status-line" style="color:var(--amber-text);"><span class="to-pulse-dot" style="background:var(--amber-text);"></span>📅 UPCOMING · ' + tpEsc(tpDayWord(at, true)) + ' ' + tpClock(at) + '</div>'
      + '<div class="to-reason-line">' + tpEsc(r.reason) + '</div>'
      + '<div class="to-time-line">Starts by itself at ' + tpClock(at) + (mins > TP_HEADS_UP_MIN ? ' · reminder at ' + tpClock(new Date(at.getTime() - TP_HEADS_UP_MIN * 60000)) : '') + '</div>'
      + '<div class="to-charge-pill" style="color:var(--amber-text);border-color:var(--amber-text);">Not charged until it starts</div>'
      + (editing
        ? '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;text-align:left;margin-top:6px;">'
          + '<div class="' + c.group + '"><label class="' + c.label + '">Date</label><input class="' + c.input + '" type="date" id="tp-ch-' + r.id + '-date" value="' + tpEsc(r.planned_date) + '"></div>'
          + '<div class="' + c.group + '"><label class="' + c.label + '">Time Out</label><input class="' + c.input + '" type="time" id="tp-ch-' + r.id + '-time" value="' + tpEsc(String(r.planned_time).slice(0, 5)) + '"></div></div>'
          + '<button class="' + c.btn + '" style="background:#1F63B0;margin-bottom:6px;" onclick="tpSaveChange(' + r.id + ',\'' + page + '\')">Save new time</button>'
          + '<button class="' + c.ghost + '" style="margin:0;" onclick="tpEdit(null,\'' + page + '\')">Keep ' + tpClock(at) + '</button>'
        : '<button class="' + c.btn + '" style="background:#1F63B0;margin-bottom:6px;" onclick="tpEdit(' + r.id + ',\'' + page + '\')">✎ Change time</button>'
          + (hasOpen ? '' : '<button class="' + c.ghost + '" style="margin:0 0 6px;" onclick="' + P.leaveNow + '(' + r.id + ')">🚶 Leaving now instead</button>')
          + '<button class="' + c.ghost + '" style="border-color:var(--red-text);color:var(--red-text);margin:0;" onclick="' + P.cancel + '(' + r.id + ')">✕ Cancel — not going</button>')
      + '</div>';
  }).join('');
}
function tpEdit(id, page) { TP.editing = id; TP_PAGE[page].reload(); }
async function tpSaveChange(id, page) {
  var d = document.getElementById('tp-ch-' + id + '-date'), t = document.getElementById('tp-ch-' + id + '-time');
  var dv = d && d.value, tv = t && t.value;
  if (!dv || !tv) { alert('Please choose the date and time.'); return; }
  var when = new Date(dv + 'T' + tv.slice(0, 5) + ':00');
  if (when.getTime() <= Date.now() + 60000) { alert('Please choose a time later than now. Leaving now? Use "Leaving now instead".'); return; }
  try {
    var patch = { planned_date: dv, planned_time: tv.slice(0, 5) };
    try { await tpReq('PATCH', 'time_off_reminders?id=eq.' + id + '&used=eq.false', Object.assign({ start_reminded_at: null }, patch)); }
    catch (e) { if (e.code === 'PGRST204' || e.code === '42703') await tpReq('PATCH', 'time_off_reminders?id=eq.' + id + '&used=eq.false', patch); else throw e; }
    TP.editing = null;
    TP_PAGE[page].reload();
    if (typeof attReload === 'function') attReload();
  } catch (e) { alert('Could not change the time. Please try again.'); }
}

// ── "I didn't go" on a planned trip that started by itself ──
function tpCanDidntGo(r) {
  return !!(r && r.planned_time_out && !r.time_in && r.entry_type !== 'voided' && r.entry_type !== 'cancel_pending'
    && Date.now() < new Date(r.time_out).getTime() + TP_DIDNT_GO_MIN * 60000);
}
function tpDidntGoUntil(r) { return tpClock(new Date(new Date(r.time_out).getTime() + TP_DIDNT_GO_MIN * 60000)); }
function tpDidntGoHtml(r, page) {
  if (!tpCanDidntGo(r)) return '';
  var c = TP_PAGE[page].cls;
  return '<button class="' + c.ghost + '" style="border-color:var(--red-text);color:var(--red-text);margin:8px 0 0;" onclick="tpDidntGo(' + r.id + ',\'' + page + '\')">✕ I didn’t go — cancel, no charge</button>'
    + '<div style="font-size:11.5px;color:var(--text-secondary,#70827D);text-align:center;margin-top:6px;">Available until ' + tpDidntGoUntil(r) + '. After that, ask HR to cancel.</div>';
}
async function tpDidntGo(id, page) {
  try {
    var rows = await tpReq('GET', 'time_off_records?id=eq.' + id);
    var r = rows && rows[0];
    if (!tpCanDidntGo(r)) { alert('This can only be cancelled here within ' + TP_DIDNT_GO_MIN + ' minutes of the planned time. Please ask HR to cancel it.'); return; }
    if (!confirm('Cancel "' + r.reason + '"?\n\nYou didn’t go, so nothing is charged.')) return;
    var done = await tpReq('PATCH', 'time_off_records?id=eq.' + id + '&time_in=is.null', { entry_type: 'voided', time_in: r.time_out, duration_minutes: 0 });
    if (!done || !done.length) { alert('This Time Off has already ended.'); return; }
    // Remove the "left the office" entry the round button recorded for it.
    try {
      var a = new Date(new Date(r.time_out).getTime() - 120000).toISOString(), b = new Date(new Date(r.time_out).getTime() + 120000).toISOString();
      await tpReq('DELETE', 'attendance_events?staff_email=eq.' + encodeURIComponent((r.staff_email || '').toLowerCase()) + '&kind=in.(leave_personal,switch_personal)&at=gte.' + encodeURIComponent(a) + '&at=lte.' + encodeURIComponent(b));
    } catch (e) {}
    if (page && TP_PAGE[page]) TP_PAGE[page].reload();
    else { var pg = document.getElementById('screen-timeoffreport') ? 'admin' : 'staff'; TP_PAGE[pg].reload(); }
    if (typeof attReload === 'function') attReload();
  } catch (e) { alert('Could not cancel. Please try again.'); }
}

// ── Log a Missed Time Off: checks before saving ──
// Returns '' when fine, else a message saying what's wrong.
async function tpMissedCheck(email, timeOut, timeIn) {
  if (timeIn.getTime() > Date.now()) return 'Time In can’t be in the future. A missed Time Off is one that has already ended.';
  var day = tpYmd(timeOut), a = new Date(day + 'T00:00:00'), z = new Date(a); z.setDate(z.getDate() + 1);
  var range = '&time_out=gte.' + encodeURIComponent(a.toISOString()) + '&time_out=lt.' + encodeURIComponent(z.toISOString());
  function overlaps(s, e) { return timeOut < e && timeIn > s; }
  function span(s, e) { return tpClock(s) + '–' + tpClock(e); }
  try {
    var recs = (await tpReq('GET', 'time_off_records?staff_email=eq.' + encodeURIComponent(email) + range + '&entry_type=neq.voided&entry_type=neq.cancel_pending&select=reason,time_out,time_in')) || [];
    for (var i = 0; i < recs.length; i++) {
      var s = new Date(recs[i].time_out), e = recs[i].time_in ? new Date(recs[i].time_in) : new Date();
      if (overlaps(s, e)) return 'This overlaps your Time Off "' + recs[i].reason + '" (' + span(s, e) + ').';
    }
  } catch (e) {}
  try {
    var wos = (await tpReq('GET', 'work_outings?staff_email=eq.' + encodeURIComponent(email) + range + '&entry_type=neq.voided&select=purpose,time_out,time_in')) || [];
    for (var j = 0; j < wos.length; j++) {
      var s2 = new Date(wos[j].time_out); if (s2.getTime() > Date.now()) continue;
      var e2 = wos[j].time_in ? new Date(wos[j].time_in) : new Date();
      if (overlaps(s2, e2)) return 'This overlaps your Out for Work "' + wos[j].purpose + '" (' + span(s2, e2) + ').';
    }
  } catch (e) {}
  try {
    var evs = (await tpReq('GET', 'attendance_events?staff_email=eq.' + encodeURIComponent(email.toLowerCase()) + '&at=gte.' + encodeURIComponent(a.toISOString()) + '&at=lt.' + encodeURIComponent(z.toISOString()) + '&status=neq.rejected&order=at.asc&select=kind,at')) || [];
    var inE = evs.find(function (x) { return x.kind === 'clock_in'; }), outE = evs.filter(function (x) { return x.kind === 'clock_out'; }).pop();
    if (inE && timeOut < new Date(inE.at)) return 'This starts before you clocked in (' + tpClock(inE.at) + ').';
    if (outE && timeIn > new Date(outE.at)) return 'This ends after you clocked out (' + tpClock(outE.at) + ').';
    var ls = null;
    for (var k = 0; k < evs.length; k++) {
      if (evs[k].kind === 'lunch_out' || evs[k].kind === 'switch_lunch') ls = new Date(evs[k].at);
      if (evs[k].kind === 'lunch_back' && ls) { var le = new Date(evs[k].at); if (overlaps(ls, le)) return 'This overlaps your lunch (' + span(ls, le) + ').'; ls = null; }
    }
    if (ls && overlaps(ls, new Date())) return 'This overlaps your lunch (from ' + tpClock(ls) + ').';
  } catch (e) {}
  return '';
}

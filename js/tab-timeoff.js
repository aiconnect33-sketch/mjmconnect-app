// ── tab-timeoff.js — Time Off tab (time-out/time-in tracking) + Home currently-out ──
//
// Two caps: 120 min per single trip (every trip is charged in whole hours,
// any part of an hour rounding up) IS enforced -- once a still-open trip's
// live elapsed time passes 120 min, Time In is blocked outright and the
// banner swaps to a "Request Cancellation" action instead (see
// renderTimeOffStatus/timeInNow below). A trip's real duration isn't known
// until Time In, so this can only be checked once already out, never at the
// moment of Time Out. 240 min total per calendar month IS enforced at the
// start of a new Time Out / reminder conversion too: blocked outright once
// already used up, a confirm-to-proceed warning once past the near-limit
// threshold (that new trip's own duration can still push the total over --
// see loadTimeOff() for the same accounting after it closes). Both caps are
// compared against CHARGED minutes (chargedMinutes() below), not raw clock
// duration. "Only one open record at a time" is enforced client-side the
// same way.
//
// Going over the per-trip cap no longer self-voids immediately: the staff
// requests a cancellation (requestCancelTimeOff), which HR Admin/a permitted
// staff member approves (approveCancelTimeOff) before it actually moves to
// Voided -- see the 'cancel_pending' entry_type throughout this file.

var TIMEOFF_PER_TRIP_CAP_MIN = 120; // 2h -- hard block once a trip runs longer than this
var TIMEOFF_MONTHLY_CAP_MIN  = 240; // 4h
var TIMEOFF_NEAR_LIMIT_MIN   = 180; // 75% of the monthly cap, used for the amber "near limit" state

// Personal Time Off goes live on 1 Dec 2026. Until then the old system is
// still in use, so the Personal side is greyed out (Out for Work stays open)
// and no personal trip can be started or logged for a date before this.
var TIMEOFF_GO_LIVE = '2026-12-01';
var TIMEOFF_NOT_LIVE_MSG = 'Personal Time Off starts on 1 Dec 2026. Until 30 Nov, please keep using the old system.';
function timeoffNotLiveYet() { return localDateStr() < TIMEOFF_GO_LIVE; }

function formatClock(d) {
  var h = d.getHours(), m = d.getMinutes();
  var ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return h + ':' + String(m).padStart(2, '0') + ' ' + ap;
}

function formatDuration(mins) {
  mins = Math.max(0, Math.round(mins));
  var h = Math.floor(mins / 60), m = mins % 60;
  if (h <= 0) return m + 'm';
  return h + 'h ' + String(m).padStart(2, '0') + 'm';
}

// Whole clock minutes between two times, ignoring seconds -- the same
// minutes the screens show (8:00 AM -> 9:00 AM is 60, even if the taps
// were at 8:00:10 and 9:00:45). What a trip is charged must match the
// times staff see; rounding the raw seconds turned 8:00 -> 9:00 into
// "1h 01m" and charged 2h.
function timeoffMinutesBetween(from, to) {
  var a = new Date(from), b = new Date(to);
  a.setSeconds(0, 0); b.setSeconds(0, 0);
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));
}

// Every trip is charged in whole hours, rounding any part of an hour up --
// 15 min and 40 min both charge "1h". A trip that hasn't closed yet (no
// duration recorded) still charges a minimum 1h, matching what the live
// "will be charged" pill on the Currently Out banner already shows before
// Time In. Used everywhere quota is computed; formatDuration above is kept
// for showing a record's own real clock-time duration alongside it.
function chargedMinutes(durationMinutes) {
  var m = Math.max(0, durationMinutes || 0);
  return Math.max(60, Math.ceil(m / 60) * 60);
}

// chargedMinutes() is always a multiple of 60, so this is just "/60 + h" --
// no need for formatDuration's h/m split.
function formatChargedHours(mins) {
  return Math.round(mins / 60) + 'h';
}

// How much a single record counts for towards the monthly total -- voided
// and pending-cancellation records count for nothing, a closed record uses
// its real duration, and a still-open one counts its LIVE elapsed charge
// (recomputed on every call, same as the Currently Out banner's own pill)
// so the meter keeps up with "will be charged if you Time In now" instead
// of sitting at 0 until Time In.
function timeoffRecordChargedMinutes(r) {
  if (r.entry_type === 'voided' || r.entry_type === 'cancel_pending') return 0;
  // duration_minutes is 0, not falsy-missing, for a trip closed within the
  // same minute it was opened -- a truthy check here was silently charging
  // those as 0 instead of the 1h minimum.
  if (r.duration_minutes != null) return chargedMinutes(r.duration_minutes);
  // Waiting for HR to fix the Time In: count the time they asked for.
  if (!r.time_in && tfFixPending(r)) return chargedMinutes(timeoffMinutesBetween(r.time_out, r.fix_time_in));
  if (!r.time_in) return chargedMinutes(timeoffMinutesBetween(r.time_out, Date.now()));
  return 0;
}

// ── Forgot to tap I'm Back: ask HR to fix the Time In ──
// Offered (a green box) only once I'm Back is locked (over the 2h trip limit or the 4h
// month limit). Staff can't change the time themselves: they send the time
// they came back and why, and HR approves, uses another time or rejects it
// in admin → Time Off Report (docs/timeoff-fix-request.sql). One request per
// trip; a rejected one goes the usual Request Cancellation way.
function tfFixPending(r) { return !!(r && r.fix_status === 'pending' && r.fix_time_in && !r.time_in); }
// Green box between the locked banner and the red Request Cancellation box.
// After a rejection: no box, just a note in the red box (tfFixRejectedHtml).
function tfFixBoxHtml(r) {
  if (r.fix_status === 'rejected') return '';
  return '<div style="background:var(--surface,#fff);border:1.5px solid var(--green-dark);border-radius:var(--radius-lg,14px);padding:12px 14px;margin:10px 0;">'
    + '<div style="font-weight:800;font-size:14px;color:var(--green-dark);">Back earlier but forgot to tap?</div>'
    + '<div style="font-size:12.5px;color:var(--text-secondary);margin:4px 0 10px;line-height:1.45;">Tell HR what time you came back. HR checks it and fixes your Time In. Nothing changes until HR approves.</div>'
    + '<button class="book-btn-primary" style="background:var(--green-dark);margin-bottom:0;" onclick="tfShowFixSheet(' + r.id + ')">🙋 Ask HR to fix my Time In</button></div>';
}
// From 1 hour out (the charge has gone up to 2h): a small line under I'm
// Back for anyone who came back earlier and forgot to tap. Same request as
// the green box past 2 hours.
function tfFixLineHtml(r, elapsedMin) {
  if (elapsedMin < 60) return '';
  if (r.fix_status === 'rejected') return tfFixRejectedHtml(r).replace('Please request a cancellation.', 'Please tap I’m Back.');
  return '<div class="tf-fix-line" style="font-size:12px;color:var(--text-secondary);margin-top:10px;text-align:center;line-height:1.5;">Came back earlier and forgot to tap? '
    + '<a href="javascript:void(0)" style="color:var(--text-secondary);font-weight:700;text-decoration:underline;" onclick="tfShowFixSheet(' + r.id + ')">Ask HR to fix the time</a></div>';
}
function tfFixRejectedHtml(r) {
  if (r.fix_status !== 'rejected') return '';
  return '<div style="font-size:12px;color:var(--red-text);margin-top:10px;text-align:center;">HR didn’t approve the Time In you asked for'
    + (r.fix_time_in ? ' (' + formatClock(new Date(r.fix_time_in)) + ')' : '') + '. Please request a cancellation.</div>';
}
function tfWaitingHtml(r) {
  var out = new Date(r.time_out), tin = new Date(r.fix_time_in);
  return '<div class="to-out-banner" style="background:#FFF8E6;border-color:#E0B85C;">'
    + '<div class="to-status-line" style="color:#8A5A0B;">⏳ WAITING FOR HR</div>'
    + '<div class="to-reason-line">' + escHtml(r.reason) + '</div>'
    + '<div class="to-time-line">Out ' + formatClock(out) + ' · you said you came back at <b>' + formatClock(tin) + '</b></div>'
    + '<div style="font-size:12px;color:var(--text-secondary);margin-top:6px;">Sent ' + formatClock(new Date(r.fix_requested_at || Date.now())) + (r.fix_reason ? ' · “' + escHtml(r.fix_reason) + '”' : '') + '</div>'
    + '<div style="font-size:12px;color:#8A5A0B;margin-top:8px;font-weight:600;">HR will check and fix your Time In. You’ll get a notification when it’s decided.</div></div>';
}
function tfCloseFixSheet() { var el = document.getElementById('tf-fix-sheet'); if (el) el.remove(); }
function tfShowFixSheet(id) {
  var r = (timeoffState.allRecords || []).find(function (x) { return x.id === id; });
  if (!r) return;
  tfCloseFixSheet();
  var out = new Date(r.time_out);
  var el = document.createElement('div');
  el.id = 'tf-fix-sheet';
  el.innerHTML = '<div style="position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:9998;" onclick="tfCloseFixSheet()"></div>'
    + '<div style="position:fixed;left:0;right:0;bottom:0;z-index:9999;background:var(--surface,#fff);border-radius:20px 20px 0 0;padding:18px 18px 26px;max-width:520px;margin:0 auto;box-shadow:0 -6px 24px rgba(0,0,0,.15);">'
    + '<div style="width:40px;height:4px;background:var(--border);border-radius:2px;margin:0 auto 12px;"></div>'
    + '<div style="font-size:17px;font-weight:800;">Ask HR to fix my Time In</div>'
    + '<div style="font-size:12.5px;color:var(--text-secondary);margin:4px 0 14px;">🚶 ' + escHtml(r.reason) + ' · out at ' + formatClock(out) + '</div>'
    + '<label class="book-form-label">What time did you come back?</label>'
    + '<input class="book-form-input" type="time" id="tf-fix-time" oninput="tfFixPreview(' + id + ')" style="font-size:16px;font-weight:700;">'
    + '<div id="tf-fix-note" style="font-size:11.5px;font-weight:700;margin:4px 0 12px;min-height:15px;"></div>'
    + '<label class="book-form-label">Why didn’t you tap I’m Back? <span style="color:var(--red-text);">*</span></label>'
    + '<input class="book-form-input" id="tf-fix-reason" maxlength="200" placeholder="e.g. Went straight into a meeting" style="margin-bottom:12px;">'
    + '<div style="font-size:11.5px;color:var(--text-secondary);background:var(--bg);border-radius:10px;padding:8px 10px;margin-bottom:14px;line-height:1.45;">HR will see this request with your reason. Until HR approves, your Time Off stays open.</div>'
    + '<button class="book-btn-primary" id="tf-fix-send" style="background:var(--green-dark);margin-bottom:8px;" onclick="tfSendFix(' + id + ')">Send to HR</button>'
    + '<button style="width:100%;border:none;background:none;font:inherit;font-weight:700;color:var(--text-secondary);padding:8px;cursor:pointer;" onclick="tfCloseFixSheet()">Cancel</button></div>';
  document.body.appendChild(el);
}
// The time they type, on the trip's own day. null with a message if it can't be used.
function tfFixTime(r) {
  var v = (document.getElementById('tf-fix-time') || {}).value;
  if (!v) return { err: '' };
  var out = new Date(r.time_out), t = new Date(out);
  t.setHours(parseInt(v.slice(0, 2), 10), parseInt(v.slice(3, 5), 10), 0, 0);
  var mins = timeoffMinutesBetween(out, t);
  if (t <= out) return { err: 'That’s before you went out (' + formatClock(out) + ').' };
  if (t.getTime() > Date.now()) return { err: 'That time hasn’t come yet.' };
  if (mins > TIMEOFF_PER_TRIP_CAP_MIN) return { err: 'That’s over 2 hours out. Please request a cancellation instead.' };
  return { t: t, mins: mins };
}
function tfFixPreview(id) {
  var r = (timeoffState.allRecords || []).find(function (x) { return x.id === id; }), note = document.getElementById('tf-fix-note');
  if (!r || !note) return;
  var f = tfFixTime(r);
  if (f.err != null) { note.style.color = 'var(--red-text)'; note.textContent = f.err; return; }
  note.style.color = 'var(--green-dark)';
  note.textContent = 'That’s ' + formatDuration(f.mins) + ' out · ' + formatChargedHours(chargedMinutes(f.mins)) + ' will be charged if HR approves';
}
async function tfSendFix(id) {
  var r = (timeoffState.allRecords || []).find(function (x) { return x.id === id; });
  if (!r) return;
  var f = tfFixTime(r), reason = ((document.getElementById('tf-fix-reason') || {}).value || '').trim();
  if (!f.t) { alert(f.err || 'Please choose the time you came back.'); return; }
  if (!reason) { alert('Please say why you didn’t tap I’m Back.'); return; }
  var btn = document.getElementById('tf-fix-send'); if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
  try {
    await sbWrite('PATCH', 'time_off_records', { fix_time_in: f.t.toISOString(), fix_reason: reason, fix_requested_at: new Date().toISOString(), fix_status: 'pending' }, 'id=eq.' + id + '&time_in=is.null');
    tfCloseFixSheet();
    loadTimeOff();
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = 'Send to HR'; }
    alert('Could not send your request. Please try again.');
  }
}

// Per staff member, walks that month's countable records in chronological
// order and flags the ONE that first pushes the running total past the
// monthly cap -- mirrors the live Currently-Out banner's own check
// (renderTimeOffStatus), but for a record that's already closed (so there
// was no "still open" moment to block Time In on). Only the crossing
// record is flagged, not every record after it, so a month that's already
// over the cap doesn't light up every later trip too. Returns a plain
// object of {id: true} for fast lookup in renderTimeOffRow.
function timeoffComputeMonthlyTriggers(records) {
  // Grouped by staff AND calendar month (not just staff) -- every current
  // caller already passes one month's records, so this changes nothing for
  // them, but it keeps the cumulative sum from bleeding across a month
  // boundary if a caller (e.g. a multi-month report) ever passes more.
  var byStaffMonth = {};
  records.forEach(function (r) {
    var staffKey = (r.staff_email || '').toLowerCase() || r.staff_name;
    var monthKey = (r.time_out || '').slice(0, 7);
    var key = staffKey + '|' + monthKey;
    if (!byStaffMonth[key]) byStaffMonth[key] = [];
    byStaffMonth[key].push(r);
  });
  var triggers = {};
  Object.keys(byStaffMonth).forEach(function (key) {
    var list = byStaffMonth[key].filter(function (r) {
      return r.entry_type !== 'voided' && r.entry_type !== 'cancel_pending';
    }).slice().sort(function (a, b) { return new Date(a.time_out) - new Date(b.time_out); });
    var cumulative = 0;
    list.forEach(function (r) {
      var before = cumulative;
      cumulative += timeoffRecordChargedMinutes(r);
      if (before <= TIMEOFF_MONTHLY_CAP_MIN && cumulative > TIMEOFF_MONTHLY_CAP_MIN) {
        triggers[r.id] = true;
      }
    });
  });
  return triggers;
}

function timeOffMe() {
  var raw = localStorage.getItem('mjm_user');
  return raw ? JSON.parse(raw) : {};
}

// ── Optional Google Sheet sync — see docs/time-off-sheet-sync.md for the
// Apps Script + one-time setup. Skipped entirely while the URL is blank,
// same convention as FC_SHEET_WEBHOOK_URL in js/tab-faulty.js.
var TIMEOFF_SHEET_WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbzQRDxP_90L3Y11d9A6RKZpVWtpkIeer2YSfNCNEW2MPbX5-spOH0sTaPAXFmyZ-XE1/exec';
var TIMEOFF_SHEET_SECRET = 'SeW2cUlObs6M2jCq-xxSrPlhB-MHCj6mqz';

async function timeOffMonthlyMinutes(email, monthStart) {
  try {
    var url = SURL + '/rest/v1/time_off_records?staff_email=eq.' + encodeURIComponent(email)
      + '&time_out=gte.' + monthStart + '&entry_type=neq.voided&entry_type=neq.cancel_pending&select=duration_minutes';
    var res = await fetch(url, { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } });
    var rows = await res.json();
    // null duration_minutes means still-open (correctly excluded here --
    // callers add the in-progress trip's own charge separately); 0 means
    // closed with 0 actual minutes, which still charges the 1h minimum.
    return (rows || []).reduce(function (sum, r) { return sum + (r.duration_minutes != null ? chargedMinutes(r.duration_minutes) : 0); }, 0);
  } catch (e) { return 0; }
}

// Fire-and-forget, like Faulty Complain's sync -- never blocks or fails the
// real Supabase save it accompanies.
function syncTimeOffToSheet(action, record, monthlyMinutes) {
  if (!TIMEOFF_SHEET_WEBHOOK_URL) return;
  fetch(TIMEOFF_SHEET_WEBHOOK_URL, {
    method: 'POST', mode: 'no-cors',
    body: JSON.stringify({
      secret: TIMEOFF_SHEET_SECRET, action: action, id: record.id,
      staffName: record.staff_name, reason: record.reason,
      timeOut: record.time_out, timeIn: record.time_in,
      durationMinutes: record.duration_minutes, entryType: record.entry_type,
      monthlyMinutes: monthlyMinutes
    })
  }).catch(function () {});
}

async function loadTimeOff() {
  if (window.location.protocol === 'file:') return;
  var today = localDateStr();
  var me = timeOffMe();
  var myEmailLow = (me.email || '').toLowerCase();

  // Resolve each staff's CURRENT name by email, rather than trusting the
  // name snapshotted onto each record at the time it was created -- a
  // staff member who renames themselves would otherwise fragment into two
  // separate people wherever records are grouped/labeled by name (the
  // Home "Currently Out" card below, Staff Overview, and everyone else's
  // view of "All Records"). Their own "My Records" is unaffected either
  // way, since that's already filtered by email, not name.
  try {
    var nameMapRows = await fetch(SURL + '/rest/v1/profiles?select=email,full_name&limit=500',
      { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } }).then(function (r) { return r.json(); });
    timeoffNameMap = {};
    (nameMapRows || []).forEach(function (p) { if (p.email && p.full_name) timeoffNameMap[p.email.toLowerCase()] = p.full_name; });
  } catch (e) { timeoffNameMap = {}; }

  // Personal Time Off planned ahead (js/timeoff-plan.js): start any whose
  // time has come before anything below reads time_off_records, and come
  // back by itself when the next one is due.
  if (typeof tpLoadMine === 'function' && me.email && !timeoffNotLiveYet()) {
    await tpLoadMine(me.email);
    await tpStartDue(me.email);
    tpSchedule(loadTimeOff);
  }

  // ── HOME TAB: who's currently out, team-wide (same pattern as Leave/Estate Trip) ──
  var homeEl = document.getElementById('home-timeoff-today');
  if (homeEl) {
    try {
      var url = SURL + '/rest/v1/time_off_records?time_in=is.null&entry_type=neq.voided&entry_type=neq.cancel_pending&order=time_out.asc&limit=20';
      var res = await fetch(url, { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } });
      var data = (await res.json()) || [];
      // Out for Work (js/work-outings.js) -- listed on the same card, with
      // its own purple line so colleagues can tell who's on company business.
      var work = typeof woFetchOpen === 'function' ? await woFetchOpen() : [];
      // Outings planned for later today aren't shown until they start; Home
      // refreshes itself at that time.
      var workLater = typeof woFetchUpcomingToday === 'function' ? await woFetchUpcomingToday() : [];
      if (typeof woHomeRefreshAt === 'function') woHomeRefreshAt(workLater, loadTimeOff);
      if (data.length || work.length) {
        var names = data.concat(work).map(function (r) { return timeoffDisplayName(r); }).join(', ');
        homeEl.innerHTML = '<div class="home-summary-card" onclick="switchNav(\'timeoff\');loadTimeOff()">'
          + '<div class="home-summary-ic" style="background:var(--blue-bg);color:var(--blue-text);"><i class="ti ti-clock"></i></div>'
          + '<div style="flex:1;min-width:0;"><div class="home-summary-title">Currently Out</div>'
          + '<div class="home-summary-sub" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escHtml(names) + '</div>'
          + (typeof woHomeLineHtml === 'function' ? woHomeLineHtml(work) : '') + '</div>'
          + '<div class="home-summary-count">' + (data.length + work.length) + '</div>'
          + '<i class="ti ti-chevron-right home-summary-chev"></i>'
          + '</div>';
      } else {
        homeEl.innerHTML = '<div class="card" style="cursor:pointer;" onclick="switchNav(\'timeoff\');loadTimeOff()"><div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:8px 0;">No one out right now.</div></div>';
      }
    } catch (e) {
      homeEl.innerHTML = '<div class="card"><div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:8px 0;">Could not load Time Off.</div></div>';
    }
  }

  // ── TIME OFF TAB (open to all staff) ──
  var statusEl   = document.getElementById('timeoff-status');
  var mineEl     = document.getElementById('timeoff-mine');
  var overviewEl = document.getElementById('timeoff-overview');
  var allEl      = document.getElementById('timeoff-all');
  if (!statusEl && !mineEl && !allEl) return;
  if (!me.email) return;

  try {
    var monthStart = today.slice(0, 8) + '01';
    // Team-wide, like Leave's own tab list — everyone's Time Off this month,
    // not just mine. Ownership (for the personal meter and the Cancel button)
    // is worked out client-side by filtering this same list by email, rather
    // than firing a second request.
    var url2 = SURL + '/rest/v1/time_off_records?time_out=gte.' + monthStart + '&order=time_out.desc&limit=300';
    var res2 = await fetch(url2, { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } });
    var allRecords = await res2.json();
    if (!allRecords) allRecords = [];
    var myRecords = allRecords.filter(function (r) { return r.staff_email && r.staff_email.toLowerCase() === myEmailLow; });


    // A record pending cancellation is no longer "open" for Time In purposes
    // -- the staff is done acting on it; it just sits waiting for HR.
    var openRecord = myRecords.find(function (r) { return !r.time_in && r.entry_type !== 'cancel_pending'; });
    var monthlyMinutes = myRecords.reduce(function (sum, r) { return sum + timeoffRecordChargedMinutes(r); }, 0);

    timeoffState.today = today;
    timeoffState.myEmailLow = myEmailLow;
    timeoffState.allRecords = allRecords;
    timeoffState.canManageAll = typeof hasEditPermission === 'function' && hasEditPermission('timeoff');
    timeoffState.monthlyTriggers = timeoffComputeMonthlyTriggers(allRecords);

    if (statusEl) {
      // Keep what's being typed in the form if this is just a refresh.
      var keep = {};
      ['timeoff-reason', 'timeoff-date', 'timeoff-time'].forEach(function (k) { var el = document.getElementById(k); if (el && el.value) keep[k] = el.value; });
      statusEl.innerHTML = timeoffApprovalToastHtml(myRecords) + renderTimeOffStatus(openRecord, monthlyMinutes);
      Object.keys(keep).forEach(function (k) { var el = document.getElementById(k); if (el) el.value = keep[k]; });
      if (!openRecord && typeof tpInitForm === 'function') tpInitForm('staff');
    }
    if (mineEl) mineEl.innerHTML = renderTimeOffMineSection();
    if (overviewEl) overviewEl.innerHTML = timeoffState.canManageAll ? renderTimeOffOverview(allRecords) : '';
    if (allEl) allEl.innerHTML = renderTimeOffAllSection();
  } catch (e) {
    if (statusEl) statusEl.innerHTML = '<div class="card"><div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:14px 0;">Could not load your Time Off status.</div></div>';
    if (mineEl) mineEl.innerHTML = '';
    if (overviewEl) overviewEl.innerHTML = '';
    if (allEl) allEl.innerHTML = '';
  }

  // 💼 Work side of this tab -- see js/work-outings.js.
  if (typeof woLoad === 'function') woLoad();

  // Event Day Off credits -- a separate table from time_off_records, so a
  // failure here is kept independent of the rest of the tab above. The note
  // (always visible, if there's anything to say) and the cards (only shown
  // under the "Event Day Off" pill) are rendered separately.
  var noteEl = document.getElementById('timeoff-credit-note');
  var edoEl  = document.getElementById('timeoff-edo');
  if (noteEl || edoEl) {
    try {
      var creditRows = await fetch(SURL + '/rest/v1/event_day_off_credits?staff_email=eq.' + encodeURIComponent(me.email) + '&order=created_at.desc&limit=20',
        { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } }).then(function (r) { return r.json(); });
      timeoffCreditsState.mine = creditRows || [];
      if (noteEl) noteEl.innerHTML = renderTimeOffCreditNote();
      if (edoEl) edoEl.innerHTML = renderTimeOffCredits();
      if (timeoffCreditsState.openPending) {
        timeoffCreditsState.openPending = false;
        if (typeof woSwitchKind === 'function') woSwitchKind('personal');
        switchTimeOffPill('edo');
        var card = timeoffCreditsState.highlight && document.getElementById('to-credit-card-' + timeoffCreditsState.highlight);
        if (card) setTimeout(function () { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 150);
      }
    } catch (e) {
      if (noteEl) noteEl.innerHTML = '';
      if (edoEl) edoEl.innerHTML = '';
    }
  }
}

// ── EVENT DAY OFF CREDITS — admin grants one (no date attached); staff
// redeems it on a date of their own choosing. Exempt from the monthly cap
// above and from Annual Leave by construction: it lives in its own table,
// never time_off_records, so neither is ever touched by this feature. ──
var timeoffCreditsState = { mine: [], highlight: null, openPending: false };

// ── opened from an Event Day Off notification (?open=edo&credit=ID) ──
// Sent by the work-outing-reminders Edge Function ("You've been given…",
// "was moved", "expires in 10 / 3 days"). Goes to Time Off → 🏆 Event Day Off
// with that credit highlighted.
(function () {
  var m = /[?&]open=edo\b/.exec(window.location.search);
  if (!m) return;
  var cm = /[?&]credit=(\d+)/.exec(window.location.search);
  timeoffCreditsState.highlight = cm ? cm[1] : null;
  timeoffCreditsState.openPending = true;
  try { history.replaceState(history.state, '', window.location.pathname + window.location.hash); } catch (e) {}
  window.addEventListener('DOMContentLoaded', function () {
    setTimeout(function () {
      if (typeof switchNav === 'function') switchNav('timeoff');
      if (typeof loadTimeOff === 'function') loadTimeOff();
    }, 0);
  });
})();

// ── opened from a planned Time Off reminder (?open=timeoff) ──
// "Your Time Off starts at 3:00 PM" (work-outing-reminders Edge Function):
// goes to Time Off → 🚶 Personal, where the plan can be changed or cancelled.
(function () {
  if (!/[?&]open=timeoff\b/.test(window.location.search)) return;
  try { history.replaceState(history.state, '', window.location.pathname + window.location.hash); } catch (e) {}
  window.addEventListener('DOMContentLoaded', function () {
    setTimeout(function () {
      if (typeof switchNav === 'function') switchNav('timeoff');
      if (typeof loadTimeOff === 'function') loadTimeOff();
      setTimeout(function () { if (typeof woSwitchKind === 'function') woSwitchKind('personal'); }, 300);
    }, 0);
  });
})();

function renderTimeOffCreditNote() {
  return timeoffCreditsState.mine.length ? '<div class="to-credit-note">🏆 Event Day Off credits don\'t count towards the limit above.</div>' : '';
}

// Never redeemed, and "Must Be Used By" has passed -- redemption is blocked
// from here on, regardless of whether the card above was ever opened.
function timeoffCreditExpired(c) {
  var today = timeoffState.today || localDateStr();
  return !c.redeemed_date && !!c.expires_at && c.expires_at < today;
}

// "Sat 28 Nov" / "Sat 28 Nov 2026".
function timeoffCreditDay(ymd, withYear) {
  var o = { weekday: 'short', day: 'numeric', month: 'short' };
  if (withYear) o.year = 'numeric';
  return new Date(ymd + 'T00:00:00').toLocaleDateString('en-MY', o);
}
function timeoffDaysFrom(a, b) { return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000); }

function renderTimeOffCredits() {
  var rows = timeoffCreditsState.mine;
  if (!rows.length) return '<div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:14px 0;">No Event Day Off credits yet.</div>';
  var today = timeoffState.today || localDateStr();
  var html = '';
  rows.forEach(function (c) {
    var redeemed = !!c.redeemed_date;
    var expired = timeoffCreditExpired(c);
    // Staff can move their picked day only BEFORE that day. From the day
    // itself onwards, HR changes it (admin page → Event Day Off → ✎).
    var canEdit = redeemed ? (c.redeemed_date > today) : !expired;
    var hl = timeoffCreditsState.highlight && String(timeoffCreditsState.highlight) === String(c.id);
    html += '<div class="to-reward-card' + (expired ? ' expired' : '') + (hl ? ' hl' : '') + '" id="to-credit-card-' + c.id + '">'
      + '<div class="to-reward-top"><div class="to-reward-icon">🏆</div>'
      + '<div><div class="to-reward-title">' + (redeemed ? 'Event Reward — Full Day Off' : 'Event Day Off Credit') + '</div>'
      + '<div class="to-reward-sub">' + escHtml(c.reason) + '</div></div></div>';
    if (redeemed) {
      var when = new Date(c.redeemed_date + 'T00:00:00').toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      html += '<div class="to-reward-footer"><span>' + when + ' · Granted by ' + escHtml(c.granted_by || 'HR') + '</span>'
        + '<span class="to-reward-badge">Full Day</span></div>';
    } else if (expired) {
      var wasDue = new Date(c.expires_at + 'T00:00:00').toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' });
      html += '<div class="to-reward-footer"><span>Granted by ' + escHtml(c.granted_by || 'HR') + ' · was due by ' + wasDue + '</span>'
        + '<span class="to-reward-badge expired">Expired</span></div>'
        + '<div class="to-expired-note">This credit expired before it was used and can no longer be redeemed. Contact HR if this looks wrong.</div>';
    } else {
      var expiryNote = c.expires_at ? ('use by ' + new Date(c.expires_at + 'T00:00:00').toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' })) : 'no expiry';
      html += '<div class="to-reward-footer" style="border-top:none;margin-top:0;padding-top:0;"><span>Granted by ' + escHtml(c.granted_by || 'HR') + ' · ' + expiryNote + '</span></div>';
      // Last 10 days before "use by" (from the first reminder): a
      // countdown, so it stands out.
      if (c.expires_at) {
        var left = timeoffDaysFrom(today, c.expires_at);
        if (left >= 0 && left <= 10) html += '<div><span class="to-credit-soon">⏳ ' + (left === 0 ? 'Last day to use' : left === 1 ? '1 day left to use' : left + ' days left to use') + '</span></div>';
      }
    }
    if (canEdit) {
      html += '<div id="to-credit-action-' + c.id + '">'
        + (redeemed
          ? '<div class="to-credit-change" onclick="showCreditRedeemForm(' + c.id + ')">Change date</div>'
          : '<button class="to-credit-btn" onclick="showCreditRedeemForm(' + c.id + ')">📅 Pick a Date</button>')
        + '</div>';
      if (redeemed) {
        var lastDay = new Date(c.redeemed_date + 'T00:00:00'); lastDay.setDate(lastDay.getDate() - 1);
        html += '<div class="to-credit-lock">You can change this until <b>' + escHtml(timeoffCreditDay(localDateStr(lastDay))) + '</b>. From ' + escHtml(timeoffCreditDay(c.redeemed_date)) + ', ask HR to change it.</div>';
      }
    } else if (redeemed && timeoffDaysFrom(c.redeemed_date, today) <= 14) {
      html += c.redeemed_date === today
        ? '<div class="to-credit-lock locked">🔒 This date can no longer be changed here. Came to work instead, or need a different day? <b>Please ask HR</b> to change it for you.</div>'
        : '<div class="to-credit-lock locked">🔒 Need to change this date? Please ask HR.</div>';
    }
    if (c.hr_changed_at) {
      html += '<div class="to-credit-hist">↺ Changed by HR on ' + escHtml(new Date(c.hr_changed_at).toLocaleDateString('en-MY', { day: 'numeric', month: 'short' }))
        + ': ' + escHtml(c.hr_change_from ? timeoffCreditDay(c.hr_change_from) : '—') + ' → ' + escHtml(c.hr_change_to ? timeoffCreditDay(c.hr_change_to) : 'date cleared, pick a new day')
        + (c.hr_change_note ? ' · “' + escHtml(c.hr_change_note) + '”' : '') + '</div>';
    }
    html += '</div>';
  });
  return html;
}

function showCreditRedeemForm(id) {
  var c = timeoffCreditsState.mine.find(function (x) { return x.id === id; });
  var container = document.getElementById('to-credit-action-' + id);
  if (!c || !container) return;
  if (timeoffCreditExpired(c)) return; // defense in depth -- the button isn't rendered once expired
  var today = timeoffState.today || localDateStr();
  // "Must Be Used By" is the latest day OFF allowed, not a deadline to act
  // by -- the day they pick has to fall on or before it, so the date input
  // itself refuses anything past that (and anything already in the past).
  var rangeNote = c.expires_at
    ? ('Pick any date from today up to ' + new Date(c.expires_at + 'T00:00:00').toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' }) + '.')
    : 'Pick any date from today onward.';
  container.innerHTML = '<div class="to-credit-expand">'
    + '<label class="to-credit-label">Which day will you take off?</label>'
    + '<input class="to-credit-input" type="date" id="to-credit-date-' + id + '" min="' + today + '"' + (c.expires_at ? ' max="' + c.expires_at + '"' : '') + ' value="' + (c.redeemed_date && c.redeemed_date >= today ? c.redeemed_date : today) + '">'
    + '<div style="font-size:10.5px;color:var(--text-light);margin:-4px 0 10px;">' + rangeNote + '</div>'
    + '<button class="to-credit-confirm" onclick="confirmCreditRedeem(' + id + ')">Confirm Day Off</button>'
    + '</div>';
}

async function confirmCreditRedeem(id) {
  var c = timeoffCreditsState.mine.find(function (x) { return x.id === id; });
  if (c && timeoffCreditExpired(c)) { alert('This credit has expired and can no longer be redeemed.'); return; }
  var today = timeoffState.today || localDateStr();
  // Already picked and that day has come: only HR can move it now.
  if (c && c.redeemed_date && c.redeemed_date <= today) { alert('This date can no longer be changed here. Please ask HR to change it for you.'); loadTimeOff(); return; }
  var input = document.getElementById('to-credit-date-' + id);
  var date = input ? input.value : '';
  if (!date) { alert('Please choose a date.'); return; }
  if (date < today) { alert('Please pick today or a future date.'); return; }
  if (c && c.expires_at && date > c.expires_at) {
    alert('This credit must be used by ' + new Date(c.expires_at + 'T00:00:00').toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' }) + '. Please pick a date on or before then.');
    return;
  }
  try {
    // The guard is repeated in the filter, in case the page was left open
    // past midnight: an empty reply means that day has already come.
    var res = await fetch(SURL + '/rest/v1/event_day_off_credits?id=eq.' + id + '&or=(redeemed_date.is.null,redeemed_date.gt.' + today + ')', {
      method: 'PATCH',
      headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY, 'Content-Type': 'application/json', 'Prefer': 'return=representation' },
      body: JSON.stringify({ redeemed_date: date, redeemed_at: new Date().toISOString() })
    });
    var updated = await res.json();
    if (!updated || !updated.length) throw new Error('Credit update did not persist');
    loadTimeOff();
  } catch (e) { alert('Could not save your chosen date. Please try again.'); }
}

// Tells the staff member once their own cancellation request was approved --
// shown the next time this tab loads, since there's no live push channel
// for a single-recipient notification like this one (the only existing push
// senders are a broadcast-to-everyone announcement push and a sign-up
// one-off; neither fits). Tracked per-record in localStorage so it only
// shows once per device, then stays gone -- consistent with how
// mjm_push_prompt_dismissed in js/push.js is used for the same purpose.
function timeoffApprovalToastHtml(myRecords) {
  var html = '';
  myRecords.forEach(function (r) {
    if (r.entry_type !== 'voided' || !r.cancel_requested_at) return;
    var ackKey = 'mjm_to_ack_' + r.id;
    var acked = false;
    try { acked = !!localStorage.getItem(ackKey); } catch (e) {}
    if (acked) return;
    var day = new Date(r.time_out).toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });
    // Stays until explicitly dismissed (not auto-acked on render) -- it
    // used to mark itself seen the moment it rendered, so a staff member
    // who opened the tab once and didn't notice it would never see it
    // again, even on a fresh page load.
    html += '<div class="to-toast" id="to-toast-' + r.id + '">'
      + '<div class="to-toast-icon">✓</div>'
      + '<div style="flex:1;min-width:0;"><div class="to-toast-title">Cancellation approved</div>'
      + '<div class="to-toast-body">Your "' + escHtml(r.reason) + '" Time Off was cancelled. Please apply Annual Leave to cover ' + day + '.</div></div>'
      + '<button class="to-toast-dismiss" onclick="dismissTimeOffApprovalToast(' + r.id + ')" aria-label="Dismiss">&times;</button>'
      + '</div>';
  });
  return html;
}

function dismissTimeOffApprovalToast(id) {
  try { localStorage.setItem('mjm_to_ack_' + id, '1'); } catch (e) {}
  var el = document.getElementById('to-toast-' + id);
  if (el) el.remove();
}

function renderTimeOffStatus(openRecord, monthlyMinutes) {
  var pct = Math.min(100, Math.round((monthlyMinutes / TIMEOFF_MONTHLY_CAP_MIN) * 100));
  var mCls = monthlyMinutes > TIMEOFF_MONTHLY_CAP_MIN ? 'over' : (monthlyMinutes >= TIMEOFF_NEAR_LIMIT_MIN ? 'warn' : '');
  var meter = '<div class="to-meter-card">'
    + '<div class="to-meter-top"><span class="to-meter-label">This Month</span>'
    + '<span class="to-meter-value ' + mCls + '">' + formatChargedHours(monthlyMinutes) + ' <span style="color:var(--text-light);font-weight:500;">/ 4h</span></span></div>'
    + '<div class="to-meter-track"><div class="to-meter-fill ' + mCls + '" style="width:' + pct + '%;"></div></div>'
    + '</div>';

  // Log a Missed Time Off sits right under This Month, so it's easy to find.
  var notLive = timeoffNotLiveYet();
  var html = meter
    + (notLive
      ? '<div class="to-warn amber" style="margin-top:0;"><b>🗓 Starts on 1 Dec 2026</b>Until 30 Nov, please keep using the old system for personal Time Off. 💼 Work outings can be logged here already.</div>'
        + '<button class="book-btn-ghost" style="margin:0 0 10px;opacity:0.5;cursor:not-allowed;" disabled>📝 Log a Missed Time Off</button>'
      : '<button class="book-btn-ghost" style="border-color:var(--red-text);color:var(--red-text);margin:0 0 10px;" onclick="showBackfillForm()">📝 Log a Missed Time Off</button>');

  if (openRecord && tfFixPending(openRecord)) {
    html += tfWaitingHtml(openRecord);
  } else if (openRecord) {
    var out = new Date(openRecord.time_out);
    var elapsedMin = timeoffMinutesBetween(out, Date.now());
    var elapsedLabel = formatDuration(elapsedMin);
    // Two independent ways a still-open trip can be over cap: its own
    // elapsed time past the 2h/trip limit, or -- even while well under
    // that -- its live charge (already folded into monthlyMinutes, which
    // loadTimeOff() computes including this open record) pushing the
    // month's total past the 4h/month limit. Either blocks Time In the
    // same way; only the explanation differs.
    var tripOverCap = elapsedMin > TIMEOFF_PER_TRIP_CAP_MIN;
    var monthOverCap = monthlyMinutes > TIMEOFF_MONTHLY_CAP_MIN;
    if (tripOverCap || monthOverCap) {
      var statusLine = tripOverCap ? 'YOU\'VE PASSED THE 2H LIMIT' : 'YOU\'VE PASSED THE MONTHLY LIMIT';
      var warnTitle, warnBody;
      if (tripOverCap) {
        warnTitle = 'This trip has gone over the 2-hour Time Off limit.';
        warnBody = 'This needs to be covered by Annual Leave instead of Time Off. Request a cancellation below — once HR approves it, you\'ll be reminded to apply Annual Leave for today.';
      } else {
        warnTitle = 'Timing in now would push this month\'s total over the 4-hour limit.';
        warnBody = 'This trip is still under the 2h/trip limit on its own, but it would bring this month\'s total to ' + formatChargedHours(monthlyMinutes) + '. The same rule as a single over-cap trip applies here — this needs to go through Annual Leave instead. Request a cancellation below — once HR approves it, you\'ll be reminded to apply Annual Leave for today.';
      }
      html += '<div class="to-out-banner over">'
        + '<div class="to-status-line">⚠ ' + statusLine + '</div>'
        + '<div class="to-reason-line">' + escHtml(openRecord.reason) + '</div>'
        + '<div class="to-time-line">Out since ' + formatClock(out) + ' · ' + elapsedLabel + ' so far</div>'
        + '<button class="book-btn-primary" style="margin-bottom:0;" disabled>✓ I\'m Back — Time In</button>'
        + '</div>'
        + tfFixBoxHtml(openRecord)
        + '<div class="to-warn red">'
        + '<b>⚠ ' + (tripOverCap && openRecord.fix_status !== 'rejected' ? 'Really out more than 2 hours?' : warnTitle) + '</b>' + warnBody
        + '<button style="width:100%;margin-top:10px;background:var(--red-text);color:#fff;border:none;border-radius:var(--radius-sm);padding:9px;font-size:11.5px;font-weight:700;" onclick="requestCancelTimeOff(' + openRecord.id + ')">↩ Request Cancellation</button>'
        + tfFixRejectedHtml(openRecord)
        + '</div>';
    } else {
      var charged = chargedMinutes(elapsedMin);
      html += '<div class="to-out-banner">'
        + '<div class="to-status-line"><span class="to-pulse-dot"></span>YOU\'RE CURRENTLY OUT</div>'
        + '<div class="to-reason-line">' + escHtml(openRecord.reason) + '</div>'
        + '<div class="to-time-line">Out since ' + formatClock(out) + (openRecord.planned_time_out ? ' (as planned)' : '') + ' · ' + elapsedLabel + ' so far</div>'
        + '<div class="to-charge-pill">⏱ ' + formatChargedHours(charged) + ' will be charged if you Time In now</div>'
        + '<button class="book-btn-primary" style="background:var(--green-dark);margin-bottom:0;" onclick="timeInNow(' + openRecord.id + ')">✓ I\'m Back — Time In</button>'
        + tfFixLineHtml(openRecord, elapsedMin)
        + (typeof tpDidntGoHtml === 'function' ? tpDidntGoHtml(openRecord, 'staff') : '')
        + '</div>';
    }
  } else if (notLive) {
    html += '<div class="card" style="opacity:0.55;">'
      + '<div class="book-form-group"><label class="book-form-label">Reason</label>'
      + '<input class="book-form-input" id="timeoff-reason" placeholder="Available from 1 Dec 2026" disabled></div>'
      + '<button class="book-btn-primary" style="margin-bottom:0;" disabled>🚶 Time Out Now</button>'
      + '</div>';
  } else {
    // Reason + Date + Time Out (js/timeoff-plan.js): now, earlier today, or
    // planned for later.
    html += tpFormHtml('staff');
  }

  // 📅 Planned ahead, not started yet.
  if (typeof tpUpcomingHtml === 'function') html += tpUpcomingHtml('staff', !!openRecord);

  return html;
}

// email -> current full_name, refreshed by loadTimeOff() on every load.
// Falls back to the record's own stored staff_name when an email has no
// match (profile deleted, or staff_email missing on an old record).
var timeoffNameMap = {};
function timeoffDisplayName(r) {
  var email = (r.staff_email || '').toLowerCase();
  return (email && timeoffNameMap[email]) || r.staff_name;
}

// Per-staff monthly totals, shown only to whoever can manage all Time Off
// records (HR Admin/Super Admin or a staff member granted the "Time Off"
// edit permission) -- mirrors the Staff Overview list in admin.html.
function renderTimeOffOverview(records) {
  var avColors = ['av-green', 'av-amber', 'av-coral', 'av-blue', 'av-purple', 'av-red'];
  var byStaff = {};
  records.forEach(function (r) {
    // Cancelled (or waiting for the cancel to be approved) doesn't count:
    // someone whose only time off was cancelled isn't listed.
    if (r.entry_type === 'voided' || r.entry_type === 'cancel_pending') return;
    // Grouped by email (falling back to name only if email is ever
    // missing), so a staff member who renamed themselves mid-month still
    // shows as one row, not two.
    var key = (r.staff_email || '').toLowerCase() || r.staff_name;
    if (!byStaff[key]) byStaff[key] = { name: timeoffDisplayName(r), minutes: 0, count: 0 };
    byStaff[key].count++;
    byStaff[key].minutes += timeoffRecordChargedMinutes(r);
  });
  var staffList = Object.keys(byStaff).map(function (key) { return { name: byStaff[key].name, minutes: byStaff[key].minutes, count: byStaff[key].count }; });
  if (!staffList.length) return '';
  staffList.sort(function (a, b) { return b.minutes - a.minutes; });

  var html = '<div class="section-row"><div class="section-title">Staff Overview — This Month</div></div><div class="card">';
  html += staffList.map(function (s, i) {
    var ini = s.name.split(' ').filter(Boolean).slice(0, 2).map(function (p) { return p[0].toUpperCase(); }).join('');
    var avCls = avColors[i % avColors.length];
    var status = s.minutes >= TIMEOFF_MONTHLY_CAP_MIN ? { label: 'Over', cls: 'badge-urgent' }
      : s.minutes >= TIMEOFF_NEAR_LIMIT_MIN ? { label: 'Near limit', cls: 'badge-amber' }
      : { label: 'Within', cls: 'badge-blue' };
    return '<div class="person-row">'
      + '<div class="avatar ' + avCls + '">' + ini + '</div>'
      + '<div style="flex:1;"><div class="person-name">' + escHtml(s.name) + '</div>'
      + '<div class="person-sub">' + s.count + ' time-off' + (s.count === 1 ? '' : 's') + '</div></div>'
      + '<div style="text-align:right;"><div style="font-weight:700;font-size:12.5px;color:var(--text-primary);">' + formatChargedHours(s.minutes) + '</div>'
      + '<span class="badge ' + status.cls + '">' + status.label + '</span></div>'
      + '</div>';
  }).join('');
  html += '</div>';
  return html;
}

// ── My Records / All Records — a pill toggle (same pattern as Book's
// Vehicle/Room) switches which one is visible; both are rendered in full on
// every load, same as Book's two panels, so switching is instant. ──
var timeoffState = {
  today: '', myEmailLow: '', allRecords: [], canManageAll: false,
  mineCancelledOpen: false, allCancelledOpen: false, monthlyTriggers: {}
};

function timeoffCancelToggleHtml(count, isOpen, onclickFn) {
  if (!count) return '';
  return '<button class="to-cancel-toggle" onclick="' + onclickFn + '">' + (isOpen ? 'Hide ' : 'Show ') + count + ' cancelled</button>';
}
function timeoffGroupByDate(records, today) {
  var groups = [], byLabel = {};
  records.forEach(function (r) {
    var out = new Date(r.time_out);
    var label = localDateStr(out) === today ? 'Today' : out.toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });
    if (!byLabel[label]) { byLabel[label] = { label: label, items: [] }; groups.push(byLabel[label]); }
    byLabel[label].items.push(r);
  });
  return groups;
}

// key namespaces the correction row's DOM ids by section ('mine-<id>' /
// 'all-<id>') -- a record the viewer owns shows up in both My Records and
// All Records, and without this, both correction rows would collide on the
// same element id.
function renderTimeOffRow(r, myEmailLow, canManageAll, sectionKey) {
  var isMine = r.staff_email && r.staff_email.toLowerCase() === myEmailLow;
  var canManage = canManageAll || isMine;
  var out = new Date(r.time_out);
  var isPending = r.entry_type === 'cancel_pending';
  var stillOpen = !r.time_in;
  var fixWait = tfFixPending(r);
  var timeLabel = formatClock(out) + (r.time_in ? ' → ' + formatClock(new Date(r.time_in)) : fixWait ? ' → ' + formatClock(new Date(r.fix_time_in)) + '? · HR checking' : ' → still out');
  var actualMin = r.time_in ? r.duration_minutes : fixWait ? timeoffMinutesBetween(out, r.fix_time_in) : timeoffMinutesBetween(out, Date.now());
  var charged = chargedMinutes(actualMin);
  var overCap = actualMin > TIMEOFF_PER_TRIP_CAP_MIN;
  // Even a trip well under the 2h/trip cap can be the one that tipped this
  // month's total past 4h -- timeoffComputeMonthlyTriggers() flags exactly
  // one record per staff member per month for that (the one that crosses
  // the line), computed once in loadTimeOff().
  var monthlyTrigger = !!(timeoffState.monthlyTriggers && timeoffState.monthlyTriggers[r.id]);
  var flagged = overCap || monthlyTrigger;
  var badge = isPending
    ? '<span class="badge badge-amber">Pending Cancellation</span>'
    : fixWait ? '<span class="badge" style="background:#FFF1C9;color:#8A5A0B;">⏳ Waiting for HR</span>'
    : (flagged
      ? '<span class="badge badge-urgent">' + formatChargedHours(charged) + ' charged</span>'
      : '<span class="badge badge-blue">' + formatChargedHours(charged) + ' charged</span>');
  var entryNote = r.entry_type === 'edited' ? ' <span style="color:var(--amber-text);font-weight:700;">(edited)</span>'
    : r.entry_type === 'backfilled' ? ' <span style="color:var(--red-text);font-weight:700;">(backfilled)</span>' : '';
  if (r.fix_status === 'approved') entryNote += ' <span style="color:#1F63B0;font-weight:700;" title="' + escHtml('Asked for ' + (r.fix_time_in ? formatClock(new Date(r.fix_time_in)) : '') + (r.fix_reason ? ' · “' + r.fix_reason + '”' : '') + (r.fix_reviewed_by ? ' · approved by ' + r.fix_reviewed_by : '')) + '">✓ Time In fixed by HR</span>';
  var reasonLabel = isMine ? escHtml(r.reason) : (escHtml(timeoffDisplayName(r)) + ' — ' + escHtml(r.reason));
  if (isPending) reasonLabel = '<span style="text-decoration:line-through;">' + reasonLabel + '</span>';
  var key = sectionKey + '-' + r.id;

  // Correcting Time In/Out is admin/permission-only -- unlike the Cancel
  // button below, ownership alone must NOT unlock it, or every staff member
  // could quietly rewrite their own already-taken Time Off. Not offered on
  // a pending-cancellation row -- it's about to be voided, not corrected.
  var canCorrect = canManageAll && !!r.time_in && !isPending;
  // Admin / Time Off editor actions, same as Out for Work: Edit times and
  // Cancel. Staff never get these on their own records.
  var acts = '';
  if (canCorrect) acts += '<span class="to-act" onclick="toggleTimeOffCorrection(\'' + key + '\', ' + r.id + ')">✎ Edit times</span>';
  if (canManageAll && !isPending) acts += '<span class="to-act red" onclick="cancelTimeOffAsAdmin(' + r.id + ')">✕ Cancel</span>';

  var html = '<div class="to-history-row" data-timeoff-id="' + escHtml(r.id) + '" data-staff-email="' + escHtml(r.staff_email || '') + '">'
    + '<div class="to-history-top">'
    + '<div style="flex:1;min-width:0;display:flex;align-items:center;gap:6px;">'
    + '<div class="to-history-reason">' + reasonLabel + '</div>'
    + '</div>' + badge + '</div>'
    + '<div class="to-history-time">' + timeLabel + (r.time_in ? ' · ' + formatDuration(r.duration_minutes || 0) + ' actual' : '') + entryNote + '</div>'
    + (typeof tiRemarkLineHtml === 'function' ? tiRemarkLineHtml(r) : '')
    + (acts ? '<div class="to-acts">' + acts + '</div>' : '');

  if (canCorrect) {
    var outHH = String(out.getHours()).padStart(2, '0');
    var outMM = String(out.getMinutes()).padStart(2, '0');
    var inD = new Date(r.time_in);
    var inHH = String(inD.getHours()).padStart(2, '0');
    var inMM = String(inD.getMinutes()).padStart(2, '0');
    html += '<div class="to-correct-row" id="to-correct-row-' + key + '" style="display:none;">'
      + '<div class="to-correct-field"><label>Time Out</label><input type="time" id="to-correct-out-' + key + '" value="' + outHH + ':' + outMM + '"></div>'
      + '<div class="to-correct-field"><label>Time In</label><input type="time" id="to-correct-in-' + key + '" value="' + inHH + ':' + inMM + '"></div>'
      + '<button class="book-btn-primary" style="width:100%;margin:0;" onclick="saveTimeOffCorrection(\'' + key + '\', ' + r.id + ')">Save</button>'
      + '</div>';
  }

  if (isPending) {
    html += '<div class="to-warn amber">'
      + (canManageAll
        ? '<b>⏳ Staff requested cancellation.</b>Approve to move this trip to Annual Leave and let them know.'
          + '<button style="width:100%;margin-top:10px;background:var(--green-dark);color:#fff;border:none;border-radius:var(--radius-sm);padding:9px;font-size:11.5px;font-weight:700;" onclick="approveCancelTimeOff(' + r.id + ')">✓ Approve Cancellation</button>'
        : '<b>⏳ Waiting on HR approval.</b>Once approved, you\'ll be reminded to apply Annual Leave to cover this day.')
      + '</div>';
  } else if (canManage && flagged && !stillOpen) {
    // A still-open flagged record already offers Request Cancellation from
    // the Currently Out banner -- no need to repeat the same box here too.
    var flagTitle, flagBody;
    if (overCap) {
      flagTitle = 'This trip ran ' + formatChargedHours(charged) + ' — over the 2h single-trip limit.';
      flagBody = 'This needs to go through Annual Leave instead of Time Off.';
    } else {
      flagTitle = 'This trip pushed the monthly total over the 4h limit.';
      flagBody = 'It\'s only ' + formatChargedHours(charged) + ' on its own — under the 2h/trip limit — but it\'s the one that tipped the month over 4h. The same rule as a single over-cap trip applies here — this needs to go through Annual Leave instead of Time Off.';
    }
    html += '<div class="to-warn red">'
      + '<b>⚠ ' + flagTitle + '</b>' + flagBody
      + '<button style="width:100%;margin-top:10px;background:var(--red-text);color:#fff;border:none;border-radius:var(--radius-sm);padding:9px;font-size:11.5px;font-weight:700;" onclick="requestCancelTimeOff(' + r.id + ')">↩ Request Cancellation</button>'
      + '</div>';
  }
  html += '</div>';
  return html;
}

function renderTimeOffVoidedRow(r, myEmailLow) {
  var isMine = r.staff_email && r.staff_email.toLowerCase() === myEmailLow;
  var reasonLabel = isMine ? escHtml(r.reason) : (escHtml(timeoffDisplayName(r)) + ' — ' + escHtml(r.reason));
  var out = new Date(r.time_out);
  var timeLabel = formatClock(out) + (r.time_in ? ' → ' + formatClock(new Date(r.time_in)) : ' → still out');
  return '<div class="to-history-row" style="opacity:0.6;">'
    + '<div class="to-history-top"><div class="to-history-reason" style="text-decoration:line-through;">' + reasonLabel + '</div>'
    + '<span class="badge" style="background:var(--bg);color:var(--text-light);">Voided</span></div>'
    + '<div class="to-history-time">' + timeLabel + ' — ' + (r.cancel_requested_at ? 'moved to Annual Leave' : 'cancelled by admin') + '</div></div>';
}

function renderTimeOffMineSection() {
  var myEmailLow = timeoffState.myEmailLow;
  var today = timeoffState.today;
  var mine = timeoffState.allRecords.filter(function (r) { return r.staff_email && r.staff_email.toLowerCase() === myEmailLow; });
  var nonVoided = mine.filter(function (r) { return r.entry_type !== 'voided'; });
  var voided = mine.filter(function (r) { return r.entry_type === 'voided'; });
  var totalMinutes = nonVoided.reduce(function (sum, r) { return sum + timeoffRecordChargedMinutes(r); }, 0);
  var summary = mine.length ? (mine.length + (mine.length === 1 ? ' entry' : ' entries') + ' this month · ' + formatChargedHours(totalMinutes)) : 'No entries this month';
  var html = '<div class="to-meta">' + escHtml(summary) + '</div>';
  if (!mine.length) {
    html += '<div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:14px 0;">No Time Off logged this month.</div>';
  } else {
    timeoffGroupByDate(nonVoided, today).forEach(function (g) {
      html += '<div class="to-day-label">' + escHtml(g.label) + '</div>';
      g.items.forEach(function (r) { html += renderTimeOffRow(r, myEmailLow, timeoffState.canManageAll, 'mine'); });
    });
    html += timeoffCancelToggleHtml(voided.length, timeoffState.mineCancelledOpen, "toggleTimeOffCancelled('mine')");
    if (timeoffState.mineCancelledOpen) voided.forEach(function (r) { html += renderTimeOffVoidedRow(r, myEmailLow); });
  }
  return html;
}

function renderTimeOffAllSection() {
  var myEmailLow = timeoffState.myEmailLow;
  var today = timeoffState.today;
  var canManageAll = timeoffState.canManageAll;
  var all = timeoffState.allRecords;
  var nonVoided = all.filter(function (r) { return r.entry_type !== 'voided'; });
  var voided = all.filter(function (r) { return r.entry_type === 'voided'; });
  // Keyed by email -- a distinct-staff count, so a mid-month rename never
  // inflates it the way grouping by staff_name would.
  var staffSet = {}; all.forEach(function (r) { staffSet[(r.staff_email || '').toLowerCase() || r.staff_name] = 1; });
  var staffTotal = Object.keys(staffSet).length;
  var summary = all.length ? (all.length + (all.length === 1 ? ' entry' : ' entries') + ' this month · ' + staffTotal + (staffTotal === 1 ? ' staff' : ' staff')) : 'No entries this month';
  var html = '<div class="to-meta">' + escHtml(summary) + '</div>';
  if (!all.length) {
    html += '<div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:14px 0;">No Time Off logged this month.</div>';
  } else {
    timeoffGroupByDate(nonVoided, today).forEach(function (g) {
      html += '<div class="to-day-label">' + escHtml(g.label) + '</div>';
      g.items.forEach(function (r) { html += renderTimeOffRow(r, myEmailLow, canManageAll, 'all'); });
    });
    html += timeoffCancelToggleHtml(voided.length, timeoffState.allCancelledOpen, "toggleTimeOffCancelled('all')");
    if (timeoffState.allCancelledOpen) voided.forEach(function (r) { html += renderTimeOffVoidedRow(r, myEmailLow); });
  }
  return html;
}

function rerenderTimeOffSections() {
  var mineEl = document.getElementById('timeoff-mine');
  var allEl = document.getElementById('timeoff-all');
  if (mineEl) mineEl.innerHTML = renderTimeOffMineSection();
  if (allEl) allEl.innerHTML = renderTimeOffAllSection();
}
// Mirrors switchBookPill in js/tab-book.js -- both panels are already
// rendered in full, so switching is just a display + pill-style toggle.
function switchTimeOffPill(which) {
  document.getElementById('timeoff-mine').style.display = which === 'mine' ? 'block' : 'none';
  document.getElementById('timeoff-all').style.display  = which === 'all'  ? 'block' : 'none';
  document.getElementById('timeoff-edo').style.display  = which === 'edo'  ? 'block' : 'none';
  [['mine', 'timeoff-pill-mine'], ['all', 'timeoff-pill-all'], ['edo', 'timeoff-pill-edo']].forEach(function (pair) {
    var el = document.getElementById(pair[1]);
    var active = which === pair[0];
    el.style.background = active ? 'var(--green-dark)' : 'transparent';
    el.style.color       = active ? '#fff' : 'var(--text-secondary)';
  });
}
function toggleTimeOffCancelled(which) {
  if (which === 'mine') timeoffState.mineCancelledOpen = !timeoffState.mineCancelledOpen;
  else timeoffState.allCancelledOpen = !timeoffState.allCancelledOpen;
  rerenderTimeOffSections();
}

// HR Admin/Super Admin, or a staff member granted "Time Off" edit permission,
// can manage anyone's record; everyone else can only manage their own -- the
// same ownership signal already used by Leave and Estate Trip. This governs
// self-service actions like cancelling your own over-cap trip.
function canManageTimeOff(id) {
  if (canCorrectTimeOff()) return true;
  var me = timeOffMe();
  var row = document.querySelector('[data-timeoff-id="' + id + '"]');
  var ownerEmail = row ? (row.getAttribute('data-staff-email') || '') : '';
  return !!(me.email && ownerEmail && me.email.toLowerCase() === ownerEmail.toLowerCase());
}

// Correcting Time In/Out is stricter than canManageTimeOff -- admin or the
// granted permission ONLY, never ownership alone, so staff can't quietly
// rewrite their own already-taken Time Off.
function canCorrectTimeOff() {
  return typeof hasEditPermission === 'function' && hasEditPermission('timeoff');
}

function toggleTimeOffCorrection(key, id) {
  if (!canCorrectTimeOff()) return;
  var row = document.getElementById('to-correct-row-' + key);
  if (!row) return;
  row.style.display = row.style.display === 'none' ? 'flex' : 'none';
}

async function saveTimeOffCorrection(key, id) {
  if (!canCorrectTimeOff()) { alert('You do not have permission to edit Time Off records.'); return; }
  var outInput = document.getElementById('to-correct-out-' + key);
  var inInput  = document.getElementById('to-correct-in-' + key);
  if (!outInput || !inInput || !outInput.value || !inInput.value) return;
  try {
    var rows = await fetch(SURL + '/rest/v1/time_off_records?id=eq.' + id, { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } }).then(function (r) { return r.json(); });
    var record = rows && rows[0];
    if (!record) return;
    // Both fields are anchored to the trip's original day -- Time Off never
    // spans midnight, so there's no separate date picker for either one.
    var anchor = new Date(record.time_out);
    var outParts = outInput.value.split(':');
    var inParts  = inInput.value.split(':');
    var newTimeOut = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), parseInt(outParts[0], 10), parseInt(outParts[1], 10));
    var newTimeIn  = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), parseInt(inParts[0], 10), parseInt(inParts[1], 10));
    var duration = timeoffMinutesBetween(newTimeOut, newTimeIn);
    if (duration < 0) { alert('Time In cannot be before Time Out.'); return; }
    var patch = { time_out: newTimeOut.toISOString(), time_in: newTimeIn.toISOString(), duration_minutes: duration, entry_type: 'edited', corrected_at: new Date().toISOString() };
    if (!record.original_time_in) patch.original_time_in = record.time_in;
    await sbWrite('PATCH', 'time_off_records', patch, 'id=eq.' + id);
    loadTimeOff();
    record.time_in = newTimeIn.toISOString(); record.duration_minutes = duration;
    var monthStart = localDateStr().slice(0, 8) + '01';
    timeOffMonthlyMinutes(record.staff_email, monthStart).then(function (mins) { syncTimeOffToSheet('update', record, mins); });
  } catch (e) { alert('Could not save the correction. Please try again.'); }
}

// ── ACTIONS ──

async function timeOutNow() {
  await startTimeOff(new Date());
}

// Lets someone who stepped out a few minutes before opening the app log the
// actual time they left, instead of the time they happen to tap the button.
// Only accepts a time up to now (plus a small grace window for clock skew) --
// this is a correction for "just now", not a future Plan Ahead reminder.
function showTimeOffCustomTime() {
  var now = new Date();
  var timeInput = document.getElementById('timeoff-custom-time');
  if (timeInput) timeInput.value = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  var nowRow = document.getElementById('timeoff-now-row');
  var customRow = document.getElementById('timeoff-custom-row');
  if (nowRow) nowRow.style.display = 'none';
  if (customRow) customRow.style.display = 'block';
}

function hideTimeOffCustomTime() {
  var nowRow = document.getElementById('timeoff-now-row');
  var customRow = document.getElementById('timeoff-custom-row');
  if (nowRow) nowRow.style.display = 'block';
  if (customRow) customRow.style.display = 'none';
}

async function timeOutAtCustomTime() {
  var timeInput = document.getElementById('timeoff-custom-time');
  var val = timeInput ? timeInput.value : '';
  if (!val) { alert('Please choose a time.'); return; }
  var parts = val.split(':');
  var d = new Date();
  d.setHours(parseInt(parts[0], 10), parseInt(parts[1], 10), 0, 0);
  if (d.getTime() > Date.now() + 60000) { alert('Time Out can\'t be in the future.'); return; }
  await startTimeOff(d);
}

// One Time Out at a time: a double tap (or a second tap while the checks
// run) would otherwise pass the "already out?" check twice and save two
// records.
var TIMEOFF_STARTING = false;
async function startTimeOff(timeOutDate) {
  if (TIMEOFF_STARTING) return;
  TIMEOFF_STARTING = true;
  try { return await startTimeOffOnce(timeOutDate); } finally { TIMEOFF_STARTING = false; }
}
async function startTimeOffOnce(timeOutDate) {
  if (timeoffNotLiveYet()) { alert(TIMEOFF_NOT_LIVE_MSG); return; }
  if (typeof attGuardLeave === 'function' && !(await attGuardLeave())) return; // on lunch: see js/attendance.js
  var me = timeOffMe();
  var reasonEl = document.getElementById('timeoff-reason');
  var reason = reasonEl ? reasonEl.value.trim() : '';
  if (!reason) { alert('Please describe the reason for this Time Off.'); return; }
  try {
    var existing = await fetch(SURL + '/rest/v1/time_off_records?staff_email=eq.' + encodeURIComponent(me.email) + '&time_in=is.null&entry_type=neq.cancel_pending&limit=1',
      { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } }).then(function (r) { return r.json(); });
    if (existing && existing.length) { alert(existing.some(function (x) { return x.fix_status === 'pending'; }) ? 'Your last Time Off is waiting for HR to fix its Time In. You can start a new one once HR has decided.' : 'You already have an open Time Off. Time In on that one first.'); return; }
    if (typeof woMyOpenOuting === 'function' && await woMyOpenOuting(me.email)) {
      alert('You\'re out for work right now. Tap I\'m Back on the 💼 Work side first.');
      return;
    }

    var monthStart = localDateStr().slice(0, 8) + '01';
    var monthlyMinutes = await timeOffMonthlyMinutes(me.email, monthStart);
    if (monthlyMinutes >= TIMEOFF_MONTHLY_CAP_MIN) {
      alert('Monthly limit reached\n\nYou\'ve used your full 4h Time Off allowance this month. Please go through Annual Leave instead of Time Off.');
      return;
    }
    if (monthlyMinutes >= TIMEOFF_NEAR_LIMIT_MIN) {
      var remaining = formatChargedHours(TIMEOFF_MONTHLY_CAP_MIN - monthlyMinutes);
      if (!confirm('Low Time Off balance\n\nYou have ' + remaining + ' left this month. If this trip runs longer, it\'ll be flagged for HR to review.\n\nContinue?')) return;
    }

    await sbWrite('POST', 'time_off_records', {
      staff_name: me.name || me.email, staff_email: me.email,
      reason: reason, time_out: timeOutDate.toISOString()
    });
    loadTimeOff();
    if (typeof attReload === 'function') attReload(); // the round button follows (js/attendance.js)
  } catch (e) { alert('Could not start Time Off. Please try again.'); }
}

async function timeInNow(id) {
  // With attendance on, coming back is checked at the office first -- the
  // same as ↩ I'm Back on the round button (js/attendance.js), which then
  // calls this again to record the Time In.
  if (typeof attGuardBack === 'function' && !(await attGuardBack())) return;
  // Optional remark first (js/time-in-remark.js) -- null means Cancel.
  var remark = typeof tiAskRemark === 'function' ? await tiAskRemark() : '';
  if (remark === null) return;
  try {
    var rows = await fetch(SURL + '/rest/v1/time_off_records?id=eq.' + id, { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } }).then(function (r) { return r.json(); });
    var record = rows && rows[0];
    if (!record) return;
    var timeIn = new Date();
    var duration = timeoffMinutesBetween(record.time_out, timeIn);
    // Defense in depth -- the button driving this is normally swapped out
    // for Request Cancellation once a render shows the trip is over either
    // cap (see renderTimeOffStatus), but re-check here too in case this
    // fires against a stale render (e.g. a cap was crossed the instant
    // this was tapped). timeOffMonthlyMinutes() already excludes this
    // still-open record (its duration_minutes is still null), so adding
    // this trip's own charge to it gives the true total Timing In now
    // would produce.
    var monthStart = localDateStr().slice(0, 8) + '01';
    var monthlyBefore = await timeOffMonthlyMinutes(record.staff_email, monthStart);
    if (duration > TIMEOFF_PER_TRIP_CAP_MIN) {
      alert('This trip has run ' + formatDuration(duration) + ' — over the 2-hour Time Off limit.\n\nPlease apply Annual Leave for today instead. Use "Request Cancellation" to let HR cancel this Time Off record.');
      loadTimeOff();
      return;
    }
    if (monthlyBefore + chargedMinutes(duration) > TIMEOFF_MONTHLY_CAP_MIN) {
      alert('Timing in now would push this month\'s total over the 4-hour limit.\n\nPlease apply Annual Leave for today instead. Use "Request Cancellation" to let HR cancel this Time Off record.');
      loadTimeOff();
      return;
    }
    var tiPatch = { time_in: timeIn.toISOString(), duration_minutes: duration };
    if (typeof tiPatchWithRemark === 'function') await tiPatchWithRemark(function (p) { return sbWrite('PATCH', 'time_off_records', p, 'id=eq.' + id); }, tiPatch, remark);
    else await sbWrite('PATCH', 'time_off_records', tiPatch, 'id=eq.' + id);
    loadTimeOff();
    record.time_in = timeIn.toISOString(); record.duration_minutes = duration;
    timeOffMonthlyMinutes(record.staff_email, monthStart).then(function (mins) { syncTimeOffToSheet('create', record, mins); });
  } catch (e) { alert('Could not record Time In. Please try again.'); }
}

// Staff-initiated -- requests cancellation of an over-cap trip instead of
// immediately self-voiding it (the old voidTimeOff behavior). Leaves
// time_in/duration_minutes untouched either way (still null if the trip was
// still open) -- approveCancelTimeOff below is what finally closes it out.
async function requestCancelTimeOff(id) {
  if (!canManageTimeOff(id)) { alert('You can only request cancellation for your own Time Off records.'); return; }
  if (!confirm('Request to cancel this trip?\n\nHR will review and approve it. Once approved, you\'ll need to apply Annual Leave separately to cover this day.')) return;
  try {
    await sbWrite('PATCH', 'time_off_records', { entry_type: 'cancel_pending', cancel_requested_at: new Date().toISOString() }, 'id=eq.' + id);
    loadTimeOff();
  } catch (e) { alert('Could not request cancellation. Please try again.'); }
}

// Fire-and-forget, like notifyAnnouncementPush in js/push.js -- pushes a
// notification to the one staff member whose cancellation was just
// approved, covering the case where they're not in the app to see
// timeoffApprovalToastHtml's in-app toast. See
// docs/cancellation-approved-notify-setup.md for the Edge Function.
function notifyCancellationApprovedPush(email, reason, day) {
  fetch(PUSH_SURL + '/functions/v1/notify-cancellation-approved', {
    method: 'POST', mode: 'no-cors',
    body: JSON.stringify({ secret: PUSH_SEND_SECRET, email: email, reason: reason, day: day })
  }).catch(function () {});
}

// Admin / Time Off editor only -- cancels a record outright (e.g. tapped
// by mistake, or logged twice), the same as Out for Work's Cancel. Unlike
// an approved cancellation request, it doesn't send the staff member an
// "apply Annual Leave" reminder: cancel_requested_at stays empty, so the
// record reads "cancelled by admin" and simply stops counting towards 4h.
async function cancelTimeOffAsAdmin(id) {
  if (!canCorrectTimeOff()) { alert('Only admins can cancel a Time Off record.'); return; }
  var r = (timeoffState.allRecords || []).find(function (x) { return x.id === id; });
  var who = r && r.staff_email && r.staff_email.toLowerCase() !== timeoffState.myEmailLow ? ' for ' + timeoffDisplayName(r) : '';
  if (!confirm('Cancel this Time Off' + who + '?\n\nIt will be marked as cancelled and won\'t count towards the 4h limit. No Annual Leave reminder is sent.')) return;
  try {
    var rows = await fetch(SURL + '/rest/v1/time_off_records?id=eq.' + id, { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } }).then(function (res) { return res.json(); });
    var record = rows && rows[0];
    if (!record) return;
    var patch = { entry_type: 'voided' };
    if (!record.time_in) {
      var timeIn = new Date();
      patch.time_in = timeIn.toISOString();
      patch.duration_minutes = timeoffMinutesBetween(record.time_out, timeIn);
    }
    await sbWrite('PATCH', 'time_off_records', patch, 'id=eq.' + id);
    loadTimeOff();
    Object.assign(record, patch);
    var monthStart = localDateStr().slice(0, 8) + '01';
    timeOffMonthlyMinutes(record.staff_email, monthStart).then(function (mins) { syncTimeOffToSheet('update', record, mins); });
  } catch (e) { alert('Could not cancel this Time Off. Please try again.'); }
}

// HR Admin/permission-only -- approves a pending cancellation request,
// finally moving the trip to Voided. If it was still open (never timed
// back in), this is also what closes it out, timestamped to the moment of
// approval -- matches cancel_requested_at being left alone by
// requestCancelTimeOff above.
async function approveCancelTimeOff(id) {
  if (!canCorrectTimeOff()) { alert('You do not have permission to approve this.'); return; }
  if (!confirm('Approve this cancellation? The trip will be marked Voided and moved to Annual Leave. The staff member will be shown a reminder to apply Annual Leave for this day.')) return;
  try {
    var rows = await fetch(SURL + '/rest/v1/time_off_records?id=eq.' + id, { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } }).then(function (r) { return r.json(); });
    var record = rows && rows[0];
    if (!record) return;
    var patch = { entry_type: 'voided' };
    if (!record.time_in) {
      var timeIn = new Date();
      patch.time_in = timeIn.toISOString();
      patch.duration_minutes = timeoffMinutesBetween(record.time_out, timeIn);
    }
    await sbWrite('PATCH', 'time_off_records', patch, 'id=eq.' + id);
    loadTimeOff();
    Object.assign(record, patch);
    var day = new Date(record.time_out).toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });
    notifyCancellationApprovedPush(record.staff_email, record.reason, day);
    var monthStart = localDateStr().slice(0, 8) + '01';
    timeOffMonthlyMinutes(record.staff_email, monthStart).then(function (mins) { syncTimeOffToSheet('update', record, mins); });
  } catch (e) { alert('Could not approve this cancellation. Please try again.'); }
}

// ── PLAN AHEAD reminders (time_off_reminders) ──
// Creating new ones was removed in favor of keying in a time directly on
// the main Time Out card (see showTimeOffCustomTime/timeOutAtCustomTime
// above); convertReminder/cancelReminder stay so any reminder already on
// file from before still has a way to be acted on.

async function convertReminder(id) {
  if (timeoffNotLiveYet()) { alert(TIMEOFF_NOT_LIVE_MSG); return; }
  var me = timeOffMe();
  try {
    var existing = await fetch(SURL + '/rest/v1/time_off_records?staff_email=eq.' + encodeURIComponent(me.email) + '&time_in=is.null&entry_type=neq.cancel_pending&limit=1',
      { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } }).then(function (r) { return r.json(); });
    if (existing && existing.length) { alert(existing.some(function (x) { return x.fix_status === 'pending'; }) ? 'Your last Time Off is waiting for HR to fix its Time In. You can start a new one once HR has decided.' : 'You already have an open Time Off. Time In on that one first.'); return; }
    if (typeof woMyOpenOuting === 'function' && await woMyOpenOuting(me.email)) {
      alert('You\'re out for work right now. Tap I\'m Back on the 💼 Work side first.');
      return;
    }

    var monthStart = localDateStr().slice(0, 8) + '01';
    var monthlyMinutes = await timeOffMonthlyMinutes(me.email, monthStart);
    if (monthlyMinutes >= TIMEOFF_MONTHLY_CAP_MIN) {
      alert('Monthly limit reached\n\nYou\'ve used your full 4h Time Off allowance this month. Please go through Annual Leave instead of Time Off.');
      return;
    }
    if (monthlyMinutes >= TIMEOFF_NEAR_LIMIT_MIN) {
      var remaining = formatChargedHours(TIMEOFF_MONTHLY_CAP_MIN - monthlyMinutes);
      if (!confirm('Low Time Off balance\n\nYou have ' + remaining + ' left this month. If this trip runs longer, it\'ll be flagged for HR to review.\n\nContinue?')) return;
    }

    var rows = await fetch(SURL + '/rest/v1/time_off_reminders?id=eq.' + id, { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } }).then(function (r) { return r.json(); });
    var reminder = rows && rows[0];
    if (!reminder) return;
    await sbWrite('POST', 'time_off_records', {
      staff_name: reminder.staff_name, staff_email: reminder.staff_email,
      reason: reminder.reason, time_out: new Date().toISOString()
    });
    await sbWrite('PATCH', 'time_off_reminders', { used: true }, 'id=eq.' + id);
    loadTimeOff();
    if (typeof attReload === 'function') attReload();
  } catch (e) { alert('Could not start this Time Off. Please try again.'); }
}

async function cancelReminder(id) {
  if (!confirm('Cancel this planned Time Off? No trip will be recorded.')) return;
  try {
    await sbWrite('DELETE', 'time_off_reminders', null, 'id=eq.' + id);
    loadTimeOff();
  } catch (e) { alert('Could not cancel this reminder. Please try again.'); }
}

// ── LOG A MISSED TIME OFF (backfill) ──

function showBackfillForm() {
  if (timeoffNotLiveYet()) { alert(TIMEOFF_NOT_LIVE_MSG); return; }
  document.getElementById('timeoff-bf-reason').value = '';
  document.getElementById('timeoff-bf-date').value = localDateStr();
  document.getElementById('timeoff-bf-out').value = '';
  document.getElementById('timeoff-bf-in').value = '';
  document.getElementById('timeoff-backfill-form').style.display = 'block';
  document.getElementById('timeoff-backfill-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function hideBackfillForm() {
  document.getElementById('timeoff-backfill-form').style.display = 'none';
}
async function saveBackfillEntry() {
  var me = timeOffMe();
  var reason = document.getElementById('timeoff-bf-reason').value.trim();
  var date   = document.getElementById('timeoff-bf-date').value;
  var outT   = document.getElementById('timeoff-bf-out').value;
  var inT    = document.getElementById('timeoff-bf-in').value;
  if (!reason || !date || !outT || !inT) { alert('Please fill in the reason, date, and both times.'); return; }
  if (date < TIMEOFF_GO_LIVE) { alert('Personal Time Off before 1 Dec 2026 goes in the old system, not here.'); return; }
  var outParts = outT.split(':'), inParts = inT.split(':');
  var timeOut = new Date(date + 'T00:00:00'); timeOut.setHours(parseInt(outParts[0], 10), parseInt(outParts[1], 10));
  var timeIn  = new Date(date + 'T00:00:00'); timeIn.setHours(parseInt(inParts[0], 10), parseInt(inParts[1], 10));
  if (timeIn <= timeOut) { alert('Time In must be after Time Out.'); return; }
  var duration = timeoffMinutesBetween(timeOut, timeIn);
  if (typeof tpMissedCheck === 'function') {
    var problem = await tpMissedCheck(me.email, timeOut, timeIn);
    if (problem) { alert(problem); return; }
  }
  try {
    var created = await sbWrite('POST', 'time_off_records', {
      staff_name: me.name || me.email, staff_email: me.email,
      reason: reason, time_out: timeOut.toISOString(), time_in: timeIn.toISOString(),
      duration_minutes: duration, entry_type: 'backfilled'
    });
    hideBackfillForm();
    loadTimeOff();
    if (typeof attReload === 'function') attReload();
    var newRecord = created && created[0];
    if (newRecord) {
      var monthStart = localDateStr().slice(0, 8) + '01';
      timeOffMonthlyMinutes(me.email, monthStart).then(function (mins) { syncTimeOffToSheet('create', newRecord, mins); });
    }
  } catch (e) { alert('Could not log this Time Off. Please try again.'); }
}

// ── board.js — 📺 Event Hall TV board (board.html) ──
//
// A touch screen in the Event Hall. View only: nothing on it can lodge,
// book, approve, edit or delete anything. Opened by the account whose role
// is 'board' (Manage Admins → Assign Role → 📺 TV Board); Super Admin and
// HR Admin can open it too, to preview.
//
// Tabs: 🏢 Office today (who's not in, who's out right now, events coming
// up, who's on duty this month) · 🛠️ Faulty Complain · 📇 Staff Directory ·
// 📅 Events · 🚗 Bookings today. The announcement strip (last 7 days) is on
// every tab; tapping it shows them in full.
//
// Public screen, so only what's safe to show: no leave type (just Full day /
// Morning / Afternoon), no Time Off reasons, no emails. Birthdays follow the
// same "Hide birthday from staff" tick as the staff app.
//
// Looks after itself: data refreshes every 2 minutes and at midnight, and
// after 2 minutes untouched it goes back to Office today. A new version of
// the page is picked up the next time it's back on Office today and idle.

// Shared with js/tab-leave.js (fetchOpisproLeaves), which this page loads
// instead of core.js -- core.js boots the whole staff app.
var SURL = 'https://hbxzbowkucpqlhxdomap.supabase.co';
var SKEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhieHpib3drdWNwcWxoeGRvbWFwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY5OTEwMjYsImV4cCI6MjEwMjU2NzAyNn0.tZMdtKy92OUdLEOxKkO2XAa2bgXzkEeQtCAjtYF8yGA';
function localDateStr(d) {
  d = d || new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function escHtml(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}

var BD = {
  tab: 'today', letter: null, fcFilter: 'active',
  data: {}, loading: false, day: null, lastTouch: Date.now(), preview: false
};
var BD_REFRESH_MS = 2 * 60 * 1000;
var BD_IDLE_MS = 2 * 60 * 1000;
var BD_EVENT_DAYS = 14;   // Today & coming up: events up to 14 days ahead
var BD_ANN_DAYS = 7;      // announcement strip: last 7 days
var BD_TINTS = [['#E1F5EE', '#0F6E5C'], ['#E3EEFA', '#1F63B0'], ['#EDE7FB', '#5B3FB8'], ['#FCEBD9', '#9A5A12'], ['#FBE4EC', '#A3305A'], ['#FDE7DF', '#B5562B'], ['#FFF3D6', '#8A6400']];

// ── small helpers ──
function bdGet(path) {
  return fetch(SURL + '/rest/v1/' + path, { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY }, cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
}
function bdSafe(p, fallback) { return p.then(function (x) { return x; }, function () { return fallback; }); }
function bdPad(n) { return String(n).padStart(2, '0'); }
function bdClock(d) { d = new Date(d); var h = d.getHours(); return (h % 12 || 12) + ':' + bdPad(d.getMinutes()) + ' ' + (h >= 12 ? 'PM' : 'AM'); }
function bdTime(t) { if (!t) return ''; var p = String(t).split(':'), h = parseInt(p[0], 10); return (h % 12 || 12) + ':' + p[1] + ' ' + (h >= 12 ? 'PM' : 'AM'); }
function bdAddDays(ds, n) { var d = new Date(ds + 'T00:00:00'); d.setDate(d.getDate() + n); return localDateStr(d); }
function bdDayLabel(ds) { return new Date(ds + 'T00:00:00').toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short' }); }
function bdInitials(n) { return String(n || '?').replace(/\(.*?\)/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0].toUpperCase(); }).join('') || '?'; }
function bdTint(s) { var h = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return BD_TINTS[h % BD_TINTS.length]; }
function bdAv(name, tint) { var c = tint || bdTint(name); return '<div class="bd-av" style="background:' + c[0] + ';color:' + c[1] + '">' + escHtml(bdInitials(name)) + '</div>'; }
function bdEmpty(t) { return '<div class="bd-empty">' + t + '</div>'; }
function bdName(email, fallback) { var p = email && BD.data.byEmail && BD.data.byEmail[String(email).toLowerCase()]; return (p && p.full_name) || fallback || email || ''; }
function bdIsStaffRole(r) { return r !== 'pending' && r !== 'board'; }
function bdWhen(ds, today) {
  if (ds === today) return 'Today';
  if (ds === bdAddDays(today, 1)) return 'Tomorrow';
  return bdDayLabel(ds);
}
// "today 8:20 AM" / "yesterday" / "Tue" / "4 Jan"
function bdRelDay(iso) {
  if (!iso) return '';
  var d = new Date(iso), ds = localDateStr(d), today = localDateStr();
  if (ds === today) return 'today ' + bdClock(d);
  if (ds === bdAddDays(today, -1)) return 'yesterday';
  if (ds >= bdAddDays(today, -6)) return d.toLocaleDateString('en-MY', { weekday: 'short' });
  return d.toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });
}

// ── who may see this page ──
function bdUser() { try { return JSON.parse(localStorage.getItem('mjm_user') || 'null'); } catch (e) { return null; } }
function bdGuard() {
  var u = bdUser();
  if (!u || !u.email) { location.replace('login.html'); return false; }
  if (u.role === 'board') return true;
  if (u.role === 'superadmin' || u.role === 'hradmin') { BD.preview = true; return true; }
  location.replace('index.html');
  return false;
}
// The TV stays signed in for months: if its role is changed or removed in
// Manage Admins, follow that instead of carrying on as the board.
function bdCheckRole() {
  var u = bdUser();
  if (!u || u.role !== 'board') return Promise.resolve();
  return bdGet('profiles?email=eq.' + encodeURIComponent(u.email) + '&select=role,full_name,permissions,opispro_location').then(function (rows) {
    if (!Array.isArray(rows)) return;
    if (!rows.length) { localStorage.removeItem('mjm_user'); location.replace('login.html'); return; }
    var p = rows[0];
    if (p.role && p.role !== 'board') {
      localStorage.setItem('mjm_user', JSON.stringify({ email: u.email, role: p.role, name: p.full_name, permissions: p.permissions || null, opispro_location: p.opispro_location }));
      location.replace(p.role === 'superadmin' || p.role === 'hradmin' ? 'admin.html' : 'index.html');
    }
  }, function () {});
}

// ── data ──
function bdLoad() {
  if (BD.loading) return Promise.resolve();
  BD.loading = true;
  var today = localDateStr(), now = new Date();
  var dayStart = new Date(today + 'T00:00:00').toISOString(), nowIso = now.toISOString();
  BD.day = today;
  var profilesP = bdGet('profiles?select=email,full_name,role,ext,birth_day,birth_month,hide_birthday&order=full_name.asc&limit=1000')
    .catch(function () { return bdGet('profiles?select=email,full_name,role&order=full_name.asc&limit=1000'); })
    .catch(function () { return null; });
  var leavesP = typeof fetchOpisproLeaves === 'function' ? fetchOpisproLeaves(today, 31).catch(function () { return null; }) : Promise.resolve(null);
  var q = {
    profiles: profilesP,
    leaves: leavesP,
    specials: bdSafe(bdGet('attendance_special_days?day=gte.' + today + '&day=lte.' + bdAddDays(today, 40) + '&select=day,kind'), []),
    trips: bdSafe(bdGet('estate_trips?trip_date=eq.' + today + '&order=staff_name.asc&limit=100'), null),
    timeoff: bdSafe(bdGet('time_off_records?time_in=is.null&time_out=gte.' + encodeURIComponent(dayStart) + '&time_out=lte.' + encodeURIComponent(nowIso) + '&select=staff_name,staff_email,time_out,entry_type&order=time_out.asc&limit=100'), null),
    work: bdSafe(bdGet('work_outings?time_in=is.null&time_out=gte.' + encodeURIComponent(dayStart) + '&time_out=lte.' + encodeURIComponent(nowIso) + '&select=staff_name,staff_email,time_out,back_by,rest_of_day,entry_type&order=time_out.asc&limit=100'), []),
    events: bdSafe(bdGet('events?event_date=gte.' + today + '&order=event_date.asc,event_time.asc&limit=200'), null),
    duty: bdSafe(bdGet('duty_roster?date_from=lte.' + today + '&date_to=gte.' + today + '&order=duty_role.asc&select=duty_role,staff_name,staff_email&limit=300'), null),
    faultyRoles: bdSafe(bdGet('duty_roles?notify_faulty=eq.true&select=name'), []),
    faulty: bdSafe(bdGet('faulty_complaints?order=created_at.desc&limit=300'), null),
    contacts: bdSafe(bdGet('directory_contacts?select=*&order=name.asc&limit=500'), []),
    cars: bdSafe(bdGet('vehicle_bookings?booking_date=eq.' + today + '&order=time_from.asc&limit=200'), null),
    rooms: bdSafe(bdGet('room_bookings?booking_date=eq.' + today + '&order=time_from.asc&limit=200'), null),
    ann: bdSafe(bdGet('announcements?order=created_at.desc&limit=200'), null)
  };
  var keys = Object.keys(q);
  return Promise.all(keys.map(function (k) { return q[k]; })).then(function (vals) {
    var d = {};
    keys.forEach(function (k, i) { d[k] = vals[i]; });
    d.byEmail = {};
    (d.profiles || []).forEach(function (p) { if (p.email) d.byEmail[p.email.toLowerCase()] = p; });
    d.loadedAt = new Date();
    BD.data = d;
    bdRenderAll();
  }).finally(function () { BD.loading = false; });
}

// ── 🏢 Office today ──
// Next day they're in: skips Sundays, company days off and their own
// full-day leave. Half days still count as back.
function bdBackOn(user, today) {
  var off = {};
  (user.leaves || []).forEach(function (lv) { if (!lv.day_type || lv.day_type === 'FULL') off[lv.date] = true; });
  // Same working days as Attendance: Mon–Sat, minus Company days off, plus make-up Working days.
  var specials = {};
  (BD.data.specials || []).forEach(function (s) { specials[s.day] = s.kind; });
  var last = bdAddDays(today, 30);
  for (var d = bdAddDays(today, 1); d <= last; d = bdAddDays(d, 1)) {
    var working = specials[d] === 'day_off' ? false : specials[d] === 'working' ? true : new Date(d + 'T00:00:00').getDay() !== 0;
    if (!working || off[d]) continue;
    return 'Back ' + bdDayLabel(d);
  }
  return 'Away until after ' + bdDayLabel(last);
}
function bdAwayCard(name, desc, tag, tagCls) {
  return '<div class="bd-p">' + bdAv(name) + '<div class="bd-who"><div class="bd-nm">' + escHtml(name) + '</div><div class="bd-ds">' + escHtml(desc) + '</div></div>'
    + (tag ? '<span class="bd-tag ' + tagCls + '">' + tag + '</span>' : '') + '</div>';
}
function bdRenderToday() {
  var d = BD.data, today = BD.day;
  var html = '', seen = {}, n = 0;
  // On leave (OPISPRO + Event Day Off). Leave type is never shown here.
  var users = d.leaves && Array.isArray(d.leaves.users) ? d.leaves.users : null;
  var onLeave = (users || []).map(function (u) {
    var lv = (u.leaves || []).filter(function (x) { return x.date === today; })[0];
    return lv ? { u: u, lv: lv } : null;
  }).filter(Boolean).sort(function (a, b) { return String(a.u.name).localeCompare(String(b.u.name)); });
  if (onLeave.length) {
    html += '<div class="bd-grp"><div class="bd-gh g-leave">🌴 On leave · ' + onLeave.length + '</div><div class="bd-people">'
      + onLeave.map(function (x) {
        var lv = x.lv, dt = lv.day_type || 'FULL';
        seen[String(x.u.name).toLowerCase()] = true;
        if (lv.leave_type === 'EVENT_DAY_OFF') return bdAwayCard(x.u.name, bdBackOn(x.u, today), '🏆 Event Day Off', 't-half');
        if (dt === 'AM') return bdAwayCard(x.u.name, 'In from 1:30 PM', 'Morning', 't-half');
        if (dt === 'PM') return bdAwayCard(x.u.name, 'Leaves at 12:00 PM', 'Afternoon', 't-half');
        if (dt === 'HOURLY') return bdAwayCard(x.u.name, 'Out part of the day', 'A few hours', 't-half');
        return bdAwayCard(x.u.name, bdBackOn(x.u, today), 'Full day', 't-full');
      }).join('') + '</div></div>';
  }
  var trips = (d.trips || []).map(function (t) { return { name: bdName(t.staff_email, t.staff_name), estate: t.estate_name }; });
  if (trips.length) {
    html += '<div class="bd-grp"><div class="bd-gh g-trip">🚙 Estate trip · ' + trips.length + '</div><div class="bd-people">'
      + trips.map(function (t) { return bdAwayCard(t.name, t.estate || 'Estate trip', '', ''); }).join('') + '</div></div>';
  }
  onLeave.forEach(function () { n++; });
  trips.forEach(function (t) { if (!seen[String(t.name).toLowerCase()]) { seen[String(t.name).toLowerCase()] = true; n++; } });
  var awayEl = document.getElementById('bd-away');
  if (users === null && d.trips === null) awayEl.innerHTML = bdEmpty('Could not load today’s list. It will try again shortly.');
  else awayEl.innerHTML = html || bdEmpty('Everyone is in the office today.');
  document.getElementById('bd-away-n').textContent = n ? String(n) : '';
  document.getElementById('bd-updated').textContent = d.loadedAt ? 'Updated ' + bdClock(d.loadedAt) : '';

  // Out right now: Time Off (reason never shown) and Out for Work.
  var now = Date.now(), rows = [];
  (d.timeoff || []).forEach(function (r) {
    if (r.entry_type === 'voided' || r.entry_type === 'cancel_pending') return;
    rows.push({ at: r.time_out, name: bdName(r.staff_email, r.staff_name), what: '🚶 Time off', when: '' });
  });
  (d.work || []).forEach(function (r) {
    if (r.entry_type === 'voided') return;
    if (r.rest_of_day) {
      var c = new Date(r.time_out); if (c.getDay() === 6) c.setHours(12, 0, 0, 0); else c.setHours(16, 30, 0, 0);
      if (now >= c.getTime()) return; // their day out has ended by itself
    }
    rows.push({ at: r.time_out, name: bdName(r.staff_email, r.staff_name), what: '💼 Out for work',
      when: r.rest_of_day ? 'Not back<br>today' : r.back_by ? 'Back by<br>' + bdClock(r.back_by) : '' });
  });
  rows.sort(function (a, b) { return new Date(a.at) - new Date(b.at); });
  document.getElementById('bd-out-n').textContent = rows.length ? String(rows.length) : '';
  document.getElementById('bd-out').innerHTML = d.timeoff === null ? bdEmpty('Could not load.')
    : rows.length ? rows.map(function (r) {
      return '<div class="bd-row">' + bdAv(r.name) + '<div class="bd-who"><div class="bd-nm">' + escHtml(r.name) + '</div><div class="bd-ds">' + r.what + ' · since ' + bdClock(r.at) + '</div></div>'
        + (r.when ? '<div class="bd-when">' + r.when + '</div>' : '') + '</div>';
    }).join('') : bdEmpty('No one out right now.');

  // Today & coming up: birthdays today (unless hidden), then events in the next 14 days.
  var dt = new Date(today + 'T00:00:00'), items = [];
  (d.profiles || []).forEach(function (p) {
    if (!bdIsStaffRole(p.role) || p.hide_birthday || !p.birth_day || !p.birth_month) return;
    if (Number(p.birth_day) === dt.getDate() && Number(p.birth_month) === dt.getMonth() + 1)
      items.push('<div class="bd-row"><div class="em">🎂</div><div class="bd-who"><div class="bd-nm">Happy birthday, ' + escHtml(p.full_name || p.email) + '!</div><div class="bd-ds">Today</div></div></div>');
  });
  var soon = (d.events || []).filter(function (e) { return e.event_date >= today && e.event_date <= bdAddDays(today, BD_EVENT_DAYS); });
  soon.forEach(function (e) {
    items.push('<div class="bd-row"><div class="em">📅</div><div class="bd-who"><div class="bd-nm">' + escHtml(e.title) + '</div><div class="bd-ds">'
      + escHtml(bdWhen(e.event_date, today) + (e.event_time ? ' · ' + bdTime(e.event_time) : '')) + '</div></div></div>');
  });
  var comingEl = document.getElementById('bd-coming');
  if (d.events === null && !items.length) comingEl.innerHTML = bdEmpty('Could not load events.');
  else if (!items.length) comingEl.innerHTML = bdEmpty('No events coming up.');
  else comingEl.innerHTML = items.slice(0, 3).join('') + (items.length > 3 ? '<div class="bd-more">+' + (items.length - 3) + ' more · see Events tab</div>' : '');

  // On duty this month (Duty Roster, whoever is on duty today).
  document.getElementById('bd-duty-month').textContent = dt.toLocaleDateString('en-MY', { month: 'long' });
  var faultyRoles = {};
  (d.faultyRoles || []).forEach(function (r) { faultyRoles[r.name] = true; });
  var duty = (d.duty || []).map(function (r) { return { name: bdName(r.staff_email, r.staff_name), role: r.duty_role || 'Duty' }; });
  document.getElementById('bd-duty').innerHTML = d.duty === null ? bdEmpty('Could not load.')
    : duty.length ? duty.map(function (r) {
      return '<div class="bd-row">' + bdAv(r.name) + '<div class="bd-who"><div class="bd-nm">' + escHtml(r.name) + '</div><div class="bd-ds">'
        + escHtml(r.role + (faultyRoles[r.role] ? ' · Faulty Complain' : '')) + '</div></div></div>';
    }).join('') : bdEmpty('No duty set for this month.');
}

// ── 🛠️ Faulty Complain ──
function bdFcIcon(c) {
  var t = ((c.item || '') + ' ' + (c.item_other || '') + ' ' + (c.description || '')).toLowerCase();
  var map = [[/air.?con|aircond|\bac\b|cool/, '❄️'], [/light|lamp|bulb/, '💡'], [/tap|pipe|water|leak|sink|plumb/, '🚰'], [/toilet|wc|flush/, '🚽'],
    [/print/, '🖨️'], [/door|lock|key/, '🚪'], [/wifi|wi-fi|internet|network/, '📶'], [/computer|pc|laptop|monitor|screen/, '💻'],
    [/phone|ext/, '☎️'], [/fan/, '🌀'], [/power|socket|plug|electric/, '🔌'], [/chair|table|desk|furniture/, '🪑'], [/clean|dirty|rubbish|bin/, '🧹']];
  for (var i = 0; i < map.length; i++) if (map[i][0].test(t)) return map[i][1];
  return '🛠️';
}
function bdRenderFaulty() {
  var d = BD.data, cut = Date.now() - 5 * 24 * 3600 * 1000;
  // Same rule as the Faulty Complain page: resolved ones stay 5 days.
  var all = (d.faulty || []).filter(function (c) { return c.status !== 'resolved' || !c.resolved_at || new Date(c.resolved_at).getTime() >= cut; });
  var cnt = { active: 0, open: 0, in_progress: 0, resolved: 0 };
  all.forEach(function (c) { var s = c.status === 'resolved' ? 'resolved' : c.status === 'in_progress' ? 'in_progress' : 'open'; cnt[s]++; if (s !== 'resolved') cnt.active++; });
  var chips = [['active', 'Open &amp; in progress'], ['open', '🔴 Open'], ['in_progress', '🟡 In progress'], ['resolved', '✅ Resolved (last 5 days)']];
  document.getElementById('bd-fc-chips').innerHTML = chips.map(function (c) {
    return '<div class="bd-chip' + (BD.fcFilter === c[0] ? ' on' : '') + '" onclick="bdFcSet(\'' + c[0] + '\')">' + c[1] + ' · ' + cnt[c[0]] + '</div>';
  }).join('');
  var order = { open: 0, in_progress: 1, resolved: 2 };
  var list = all.filter(function (c) {
    var s = c.status === 'resolved' ? 'resolved' : c.status === 'in_progress' ? 'in_progress' : 'open';
    return BD.fcFilter === 'active' ? s !== 'resolved' : s === BD.fcFilter;
  }).sort(function (a, b) {
    var sa = order[a.status] != null ? order[a.status] : 0, sb = order[b.status] != null ? order[b.status] : 0;
    if (sa !== sb) return sa - sb;
    if ((a.urgency === 'urgent') !== (b.urgency === 'urgent')) return a.urgency === 'urgent' ? -1 : 1;
    return new Date(b.created_at) - new Date(a.created_at);
  });
  var el = document.getElementById('bd-fc');
  if (d.faulty === null) { el.innerHTML = bdEmpty('Could not load Faulty Complain.'); }
  else if (!list.length) { el.innerHTML = bdEmpty(BD.fcFilter === 'resolved' ? 'Nothing resolved in the last 5 days.' : 'Nothing reported right now. 👍'); }
  else el.innerHTML = list.map(function (c) {
    var title = c.item === 'Other Issues' && c.item_other ? c.item_other : (c.item || 'Faulty report');
    var s = c.status === 'resolved' ? ['s-done', 'Resolved'] : c.status === 'in_progress' ? ['s-prog', 'In progress'] : ['s-open', 'Open'];
    var meta = [c.location || ''];
    if (c.status === 'resolved') meta.push('resolved ' + bdRelDay(c.resolved_at));
    else if (c.status === 'in_progress') meta.push((c.handled_by ? c.handled_by + ' on it' : 'Being fixed') + (c.handled_at ? ' since ' + bdRelDay(c.handled_at) : ''));
    else meta.push('reported ' + bdRelDay(c.created_at));
    var desc = c.description ? String(c.description) : '';
    if (desc.length > 140) desc = desc.slice(0, 137) + '…';
    return '<div class="bd-fc' + (c.status === 'resolved' ? ' done' : '') + '"><div class="ic">' + bdFcIcon(c) + '</div><div class="bd-who"><div class="bd-nm">' + escHtml(title) + '</div>'
      + '<div class="bd-ds">' + escHtml(meta.filter(Boolean).join(' · ')) + (c.urgency === 'urgent' && c.status !== 'resolved' ? ' · 🔥 Urgent' : '') + '</div>'
      + (desc ? '<div class="bd-ds" style="color:#7C8C86;">' + escHtml(desc) + '</div>' : '') + '</div>'
      + '<span class="bd-st ' + s[0] + '">' + s[1] + '</span></div>';
  }).join('');
  // Who's on duty for Faulty Complain today.
  var roles = {};
  (d.faultyRoles || []).forEach(function (r) { roles[r.name] = true; });
  var on = (d.duty || []).filter(function (r) { return roles[r.duty_role]; });
  document.getElementById('bd-fc-duty').innerHTML = on.length
    ? 'On duty: <b>' + escHtml(on.map(function (r) { return bdName(r.staff_email, r.staff_name); }).join(', ')) + '</b> · ' + escHtml(on[0].duty_role) : '';
}
function bdFcSet(f) { BD.fcFilter = f; bdRenderFaulty(); document.getElementById('bd-fc').scrollTop = 0; }

// ── 📇 Staff Directory (tap a letter: any word of the name) ──
function bdLetters(name) { return String(name || '').replace(/\(.*?\)/g, ' ').split(/[\s\-\/]+/).filter(Boolean).map(function (w) { return w[0].toUpperCase(); }); }
function bdRenderDir() {
  var d = BD.data;
  var staff = (d.profiles || []).filter(function (p) { return bdIsStaffRole(p.role) && (p.full_name || '').trim(); });
  var contacts = d.contacts || [];
  var have = {};
  staff.forEach(function (p) { bdLetters(p.full_name).forEach(function (l) { have[l] = true; }); });
  var AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  if (!BD.letter || !have[BD.letter]) BD.letter = AZ.filter(function (l) { return have[l]; })[0] || 'A';
  document.getElementById('bd-az').innerHTML = AZ.map(function (l) {
    return '<div class="' + (l === BD.letter ? 'on' : have[l] ? '' : 'off') + '" onclick="bdLetter(\'' + l + '\')">' + l + '</div>';
  }).join('');
  var hits = staff.filter(function (p) { return bdLetters(p.full_name).indexOf(BD.letter) !== -1; })
    .sort(function (a, b) { return String(a.full_name).localeCompare(String(b.full_name)); });
  function ext(v) { return v ? '<div class="bd-ext"><small>EXT</small>' + escHtml(v) + '</div>' : '<div class="bd-ext no">No Ext.</div>'; }
  var html = d.profiles === null ? bdEmpty('Could not load the directory.')
    : '<div class="bd-people">' + hits.map(function (p) {
      return '<div class="bd-p">' + bdAv(p.full_name) + '<div class="bd-who"><div class="bd-nm">' + escHtml(p.full_name) + '</div></div>' + ext(p.ext) + '</div>';
    }).join('') + '</div>';
  if (contacts.length) {
    html += '<div class="bd-gh" style="margin:24px 0 8px;color:#5B6B65;">🏢 Others</div><div class="bd-people">' + contacts.map(function (c) {
      var right = c.ext ? ext(c.ext) : c.phone ? '<div class="bd-ext ph"><small>PHONE</small>' + escHtml(c.phone) + '</div>' : '';
      return '<div class="bd-p" style="padding-left:24px;"><div class="bd-who"><div class="bd-nm">' + escHtml(c.name) + '</div>' + (c.role ? '<div class="bd-ds">' + escHtml(c.role) + '</div>' : '') + '</div>' + right + '</div>';
    }).join('') + '</div>';
  }
  document.getElementById('bd-dir').innerHTML = html;
}
function bdLetter(l) { BD.letter = l; bdRenderDir(); document.getElementById('bd-dir').scrollTop = 0; }

// ── 📅 Events (all upcoming) ──
function bdRenderEvents() {
  var d = BD.data, today = BD.day;
  var el = document.getElementById('bd-events');
  if (d.events === null) { el.innerHTML = bdEmpty('Could not load events.'); return; }
  if (!d.events.length) { el.innerHTML = bdEmpty('No upcoming events.'); return; }
  el.innerHTML = d.events.map(function (e) {
    var dt = new Date(e.event_date + 'T00:00:00');
    var desc = e.description ? String(e.description) : '';
    if (desc.length > 220) desc = desc.slice(0, 217) + '…';
    return '<div class="bd-ev"><div class="bd-date' + (e.event_date === today ? ' today' : '') + '"><div class="d">' + dt.getDate() + '</div><div class="m">' + dt.toLocaleDateString('en-MY', { month: 'short' }) + '</div></div>'
      + '<div class="bd-who"><div class="bd-nm">' + escHtml(e.title) + '</div><div class="bd-ds">' + escHtml(bdWhen(e.event_date, today) + (e.event_date !== today && dt.getFullYear() !== new Date().getFullYear() ? ' ' + dt.getFullYear() : '') + (e.event_time ? ' · ' + bdTime(e.event_time) : '')) + '</div>'
      + (desc ? '<div class="bd-ds" style="color:#7C8C86;">' + escHtml(desc) + '</div>' : '') + '</div></div>';
  }).join('');
}

// ── 🚗 Bookings today ──
function bdBookRows(rows, nameKey, emptyText) {
  if (rows === null) return bdEmpty('Could not load bookings.');
  if (!rows.length) return bdEmpty(emptyText);
  rows = rows.slice().sort(function (a, b) {
    if (a[nameKey] !== b[nameKey]) return String(a[nameKey]).localeCompare(String(b[nameKey]));
    if (!!a.is_full_day !== !!b.is_full_day) return a.is_full_day ? -1 : 1;
    return String(a.time_from || '').localeCompare(String(b.time_from || ''));
  });
  return rows.map(function (r) {
    var who = bdName(r.booked_by_email, r.booked_by);
    var tm = r.is_full_day || !r.time_from ? 'Full day' : bdTime(r.time_from) + (r.time_to ? ' – ' + bdTime(r.time_to) : '');
    return '<div class="bd-bk"><div class="h"><div class="bd-nm">' + escHtml(r[nameKey]) + '</div><div class="tm">' + escHtml(tm) + '</div></div>'
      + '<div class="bd-ds">' + escHtml(who + (r.purpose ? ' · ' + r.purpose : '')) + '</div></div>';
  }).join('');
}
function bdRenderBook() {
  document.getElementById('bd-cars').innerHTML = bdBookRows(BD.data.cars, 'vehicle_name', 'No cars booked today.');
  document.getElementById('bd-rooms').innerHTML = bdBookRows(BD.data.rooms, 'room_name', 'No rooms booked today.');
}

// ── 📢 Announcements: last 7 days (and anything still on the Home banner) ──
function bdAnnList() {
  var today = BD.day, from = bdAddDays(today, -(BD_ANN_DAYS - 1));
  function pub(a) { return a.publish_date || localDateStr(new Date(a.created_at)); }
  return (BD.data.ann || []).filter(function (a) {
    var p = pub(a);
    if (p > today) return false;
    var until = a.active_until_date || bdAddDays(p, 2);
    return p >= from || today <= until;
  }).sort(function (a, b) { return pub(a) < pub(b) ? 1 : pub(a) > pub(b) ? -1 : new Date(b.created_at) - new Date(a.created_at); });
}
function bdRenderAnn() {
  var list = bdAnnList(), tick = document.getElementById('bd-tick'), inEl = document.getElementById('bd-tick-in');
  tick.classList.toggle('none', !list.length);
  if (!list.length) { inEl.innerHTML = ''; return; }
  var one = list.map(function (a) { return escHtml(a.title || ''); }).join('<span class="sep">•</span>');
  inEl.classList.remove('run'); inEl.style.animationDuration = '';
  inEl.innerHTML = one;
  // Too long to fit: scroll it slowly, like a news ticker.
  var box = inEl.parentNode;
  if (inEl.scrollWidth > box.clientWidth) {
    inEl.innerHTML = one + '<span class="sep">•</span>' + one + '<span class="sep">•</span>';
    inEl.style.animationDuration = Math.max(12, Math.round(inEl.scrollWidth / 2 / 90)) + 's';
    inEl.classList.add('run');
  }
  if (document.getElementById('bd-ann').classList.contains('on')) bdFillAnn();
}
function bdFillAnn() {
  document.getElementById('bd-ann-list').innerHTML = bdAnnList().map(function (a) {
    var when = a.publish_date ? new Date(a.publish_date + 'T00:00:00').toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' })
      : new Date(a.created_at).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + bdClock(a.created_at);
    return '<div class="bd-an"><div class="t">' + escHtml(a.title || '') + '</div><div class="d">' + escHtml(when) + '</div>'
      + (a.body ? '<div class="bdy">' + escHtml(a.body) + '</div>' : '') + '</div>';
  }).join('') || bdEmpty('No announcements in the last 7 days.');
}
function bdOpenAnn() { bdFillAnn(); document.getElementById('bd-ann').classList.add('on'); document.getElementById('bd-ann-list').scrollTop = 0; }
function bdCloseAnn() { document.getElementById('bd-ann').classList.remove('on'); }

// ── tabs, clock, idle, scaling ──
var BD_RENDER = { today: bdRenderToday, faulty: bdRenderFaulty, dir: bdRenderDir, events: bdRenderEvents, book: bdRenderBook };
function bdRenderAll() {
  if (!BD.data.loadedAt) return;
  Object.keys(BD_RENDER).forEach(function (k) { try { BD_RENDER[k](); } catch (e) { if (window.console) console.error(e); } });
  try { bdRenderAnn(); } catch (e) {}
}
function bdTab(t) {
  BD.tab = t;
  document.querySelectorAll('.bd-tab').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-t') === t); });
  document.querySelectorAll('.bd-page').forEach(function (p) { p.classList.toggle('on', p.id === 'pg-' + t); });
  document.querySelectorAll('.bd-page.on .bd-scroll').forEach(function (s) { s.scrollTop = 0; });
}
function bdTick() {
  var now = new Date();
  document.getElementById('bd-clock').textContent = bdClock(now);
  document.getElementById('bd-date').textContent = now.toLocaleDateString('en-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (BD.day && localDateStr(now) !== BD.day) bdLoad(); // new day: start fresh
  if (Date.now() - BD.lastTouch >= BD_IDLE_MS) {
    var annOpen = document.getElementById('bd-ann').classList.contains('on');
    if (BD.tab !== 'today' || annOpen) { bdCloseAnn(); BD.letter = null; BD.fcFilter = 'active'; bdTab('today'); bdRenderDir(); bdRenderFaulty(); }
    if (BD.updateReady) location.reload();
  }
}
function bdTouched() { BD.lastTouch = Date.now(); }
function bdFit() {
  var st = document.getElementById('stage');
  var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  var x = (window.innerWidth - 1920 * s) / 2, y = (window.innerHeight - 1080 * s) / 2;
  st.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')';
}
// New version of the board: same check as the app (two matching looks, so
// a half-published update doesn't count); applied when idle on Office today.
function bdVersionWatch() {
  var files = ['board.html', 'js/board.js', 'js/tab-leave.js'], known = null, seen = null;
  function check() {
    Promise.all(files.map(function (f) {
      return fetch(f, { method: 'HEAD', cache: 'no-store' }).then(function (r) { return r.ok ? (r.headers.get('etag') || r.headers.get('last-modified') || '') : null; }, function () { return null; });
    })).then(function (tags) {
      if (tags.indexOf(null) !== -1) return;
      var tag = tags.join('|');
      if (!tag.replace(/\|/g, '')) return;
      if (known === null) { known = tag; return; }
      if (tag === known) { seen = null; return; }
      if (tag !== seen) { seen = tag; setTimeout(check, 30000); return; }
      BD.updateReady = true;
    });
  }
  check();
  setInterval(check, 10 * 60 * 1000);
}

function bdStart() {
  if (!bdGuard()) return;
  if (BD.preview) document.getElementById('bd-preview').style.display = '';
  bdFit();
  window.addEventListener('resize', bdFit);
  ['pointerdown', 'touchstart', 'mousedown', 'keydown', 'wheel'].forEach(function (ev) { document.addEventListener(ev, bdTouched, { capture: true, passive: true }); });
  document.addEventListener('scroll', bdTouched, true);
  bdTick();
  setInterval(bdTick, 5000);
  bdLoad();
  setInterval(function () { bdLoad(); bdCheckRole(); }, BD_REFRESH_MS);
  bdCheckRole();
  bdVersionWatch();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bdStart); else bdStart();

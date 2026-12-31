// ── 👀 Staff Activity (admin, Super Admin only) ──
// When each person last used MJMConnect and on which device (set by
// js/activity.js; docs/staff-activity.sql), and whether they have
// notifications on (a push_subscriptions row). Most recent first; chips for
// Active today / Not seen 7+ days / No visit yet. Read-only.

var SAC = { rows: null, q: '', f: 'all' };
var SAC_DEV = { app: '📱 Phone · app installed', browser: '📱 Phone · browser', laptop: '💻 Laptop' };
var SAC_NOW_MIN = 20; // visits are noted at most every 15 min

(function () {
  var st = document.createElement('style'); st.id = 'sac-css';
  st.textContent = ''
    + '.sa-head{font-size:18px;font-weight:800;color:var(--text)}.sa-sub{font-size:12.5px;color:var(--text3);margin:3px 0 12px}'
    + '.sa-lock{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:800;color:#6B4BB8;background:#F0EBFB;border-radius:6px;padding:2px 7px;margin-left:8px;vertical-align:3px}'
    + '.sa-tbl{width:100%;max-width:1100px;border-collapse:separate;border-spacing:0;background:var(--surface);border:1px solid var(--border);border-radius:14px;overflow:hidden}'
    + '.sa-tbl th{font-size:10.5px;text-transform:uppercase;letter-spacing:.3px;color:var(--text3);text-align:left;padding:10px 14px;background:var(--bg);border-bottom:1px solid var(--border)}'
    + '.sa-tbl td{padding:10px 14px;border-bottom:1px solid var(--border);font-size:13px;color:var(--text);vertical-align:middle}'
    + '.sa-tbl tr:last-child td{border-bottom:none}'
    + '.sa-who{display:flex;align-items:center;gap:11px}.sa-who .sd-av{width:36px;height:36px;font-size:13px}'
    + '.sa-nm{font-weight:700}.sa-em{font-size:12px;color:var(--text3)}'
    + '.sa-last{font-weight:700}.sa-last small{display:block;font-weight:500;font-size:11.5px;color:var(--text3)}'
    + '.sa-last.now{color:#0F6E5C}.sa-last.old{color:#B26A00}.sa-last.old small{color:#B26A00;opacity:.8}.sa-last.none{color:#A32D2D}.sa-last.none small{color:#A32D2D;opacity:.75}'
    + '.sa-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#1E9E7E;margin-right:6px;box-shadow:0 0 0 3px rgba(30,158,126,.18)}'
    + '.sa-dev{font-size:12.5px;color:var(--text2)}.sa-off{color:#A32D2D;font-weight:700}.sa-on{color:#0F6E5C;font-weight:700}'
    + '.sa-card{display:flex;gap:11px;align-items:center;background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:11px 13px;margin-bottom:8px}'
    + '.sa-card .sd-av{width:38px;height:38px}.sa-card .sa-info{flex:1;min-width:0}.sa-card .sa-meta{font-size:11.5px;color:var(--text3);margin-top:3px}'
    + '.sa-card .sa-last{text-align:right;font-size:12.5px;white-space:nowrap}'
    + '.sa-note{font-size:11.5px;color:var(--text3);margin-top:10px;max-width:1100px;line-height:1.5}'
    + '.sa-cards{display:none}'
    + '@media (max-width:959px){.sa-tbl{display:none}.sa-cards{display:block}}';
  document.head.appendChild(st);
})();

function sacIsSuper() {
  try { return (JSON.parse(localStorage.getItem('mjm_user') || '{}').role) === 'superadmin'; } catch (e) { return false; }
}
// Menu item + Setting button: Super Admin only.
document.addEventListener('DOMContentLoaded', function () {
  if (!sacIsSuper()) return;
  ['dsknav-staffactivity', 'settings-staffactivity-link'].forEach(function (id) {
    var el = document.getElementById(id); if (el) el.style.display = '';
  });
});

function sacTime(d) { var h = d.getHours(), m = d.getMinutes(), ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + String(m).padStart(2, '0') + ' ' + ap; }
function sacLast(r, now) {
  if (!r.last_active_at) return { cls: 'none', main: 'No visit yet', sub: 'Not opened since this was set up', min: null };
  var d = new Date(r.last_active_at), min = Math.max(0, (now - d) / 60000);
  if (min <= SAC_NOW_MIN) return { cls: 'now', main: '<span class="sa-dot"></span>Active now', sub: '', min: min };
  var day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  var days = Math.round((day0 - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  if (days <= 0) return { cls: '', main: 'Today, ' + sacTime(d), sub: '', min: min, today: true };
  if (days === 1) return { cls: '', main: 'Yesterday, ' + sacTime(d), sub: '', min: min };
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var label = DOW[d.getDay()] + ', ' + d.getDate() + ' ' + MON[d.getMonth()] + (d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : '');
  return { cls: days >= 7 ? 'old' : '', main: label, sub: days + ' days ago', min: min, old: days >= 7 };
}

async function sacLoad() {
  var box = document.getElementById('staffactivity');
  if (!box) return;
  if (!sacIsSuper()) { box.innerHTML = '<div class="card"><div style="font-size:13px;color:var(--text3);text-align:center;padding:10px 0;">Only Super Admin can see Staff Activity.</div></div>'; return; }
  box.innerHTML = '<div class="sa-head">Staff Activity<span class="sa-lock">🔒 Super Admin only</span></div><div class="sa-sub">Loading…</div>';
  var rows, subs = [];
  try {
    rows = await sbFetch('GET', '/rest/v1/profiles?role=not.in.(pending,board)&select=full_name,email,last_active_at,last_device&limit=1000');
  } catch (e) {
    box.innerHTML = '<div class="sa-head">Staff Activity<span class="sa-lock">🔒 Super Admin only</span></div>'
      + '<div class="card" style="margin-top:12px;"><div style="font-size:13px;color:var(--text2);line-height:1.5;">Not set up yet. Run <b>docs/staff-activity.sql</b> once in the Supabase SQL Editor, then open this page again.</div></div>';
    return;
  }
  try { subs = await sbFetch('GET', '/rest/v1/push_subscriptions?select=user_email&limit=5000') || []; } catch (e) { subs = null; }
  var on = {};
  (subs || []).forEach(function (s) { if (s.user_email) on[String(s.user_email).toLowerCase()] = true; });
  SAC.pushKnown = !!subs;
  SAC.rows = (rows || []).filter(function (r) { return r.email; }).map(function (r) {
    r.push = !!on[String(r.email).toLowerCase()]; return r;
  });
  box.innerHTML = '<div class="sa-head">Staff Activity<span class="sa-lock">🔒 Super Admin only</span></div>'
    + '<div class="sa-sub">When each person last used MJMConnect, on which device, and whether notifications are on.</div>'
    + '<div class="sd-search" style="max-width:1100px;box-sizing:border-box;"><i class="ti ti-search"></i><input id="sac-q" placeholder="Search name or email" autocomplete="off" value="' + sdEsc(SAC.q) + '" oninput="SAC.q=this.value;sacList()"></div>'
    + '<div class="sd-chips" id="sac-chips" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;"></div><div id="sac-list"></div>'
    + '<div class="sa-note">Most recently active first. A visit is noted when someone opens or uses the app (at most once every 15 minutes). Which screens they look at is not recorded.</div>';
  sacList();
}

function sacList() {
  var box = document.getElementById('sac-list'), chips = document.getElementById('sac-chips');
  if (!box || !SAC.rows) return;
  var now = new Date();
  var all = SAC.rows.map(function (r) { return { r: r, L: sacLast(r, now) }; });
  all.sort(function (a, b) {
    var x = a.L.min == null ? Infinity : a.L.min, y = b.L.min == null ? Infinity : b.L.min;
    return x - y || String(a.r.full_name || a.r.email).localeCompare(String(b.r.full_name || b.r.email));
  });
  var n = {
    all: all.length,
    today: all.filter(function (x) { return x.L.cls === 'now' || x.L.today; }).length,
    old: all.filter(function (x) { return x.L.old; }).length,
    none: all.filter(function (x) { return x.L.min == null; }).length
  };
  var chip = function (f, label, warn) {
    return '<button type="button" class="sd-chip' + (SAC.f === f ? ' on' : (warn ? ' warn' : '')) + '" data-f="' + f + '" onclick="SAC.f=\'' + f + '\';sacList()">' + label + ' · ' + n[f] + '</button>';
  };
  chips.innerHTML = chip('all', 'All') + chip('today', '🟢 Active today') + (n.old ? chip('old', '⚠ Not seen 7+ days', true) : '') + (n.none ? chip('none', 'No visit yet', true) : '');
  if ((SAC.f === 'old' && !n.old) || (SAC.f === 'none' && !n.none)) { SAC.f = 'all'; return sacList(); }
  var q = SAC.q.trim().toLowerCase();
  var list = all.filter(function (x) {
    if (SAC.f === 'today' && !(x.L.cls === 'now' || x.L.today)) return false;
    if (SAC.f === 'old' && !x.L.old) return false;
    if (SAC.f === 'none' && x.L.min != null) return false;
    return !q || ((x.r.full_name || '') + ' ' + x.r.email).toLowerCase().indexOf(q) !== -1;
  });
  if (!list.length) { box.innerHTML = '<div class="card"><div style="font-size:12.5px;color:var(--text3);text-align:center;padding:10px 0;">No one here.</div></div>'; return; }
  var av = function (r) { var c = sdTint(r.email); return '<div class="sd-av" style="background:' + c[0] + ';color:' + c[1] + '">' + sdEsc(sdInitials(r.full_name || r.email)) + '</div>'; };
  var last = function (L) { return '<div class="sa-last ' + L.cls + '">' + L.main + (L.sub ? '<small>' + L.sub + '</small>' : '') + '</div>'; };
  var push = function (x) { return !SAC.pushKnown || x.L.min == null ? '–' : x.r.push ? '<span class="sa-on">✓ On</span>' : '<span class="sa-off">🔕 Off</span>'; };
  var dev = function (r) { return SAC_DEV[r.last_device] || '–'; };
  box.innerHTML = '<table class="sa-tbl"><tr><th>Staff</th><th>Last active</th><th>Device</th><th>Notifications</th></tr>'
    + list.map(function (x) {
      return '<tr class="sa-row"><td><div class="sa-who">' + av(x.r) + '<div><div class="sa-nm">' + sdEsc(x.r.full_name || x.r.email) + '</div><div class="sa-em">' + sdEsc(x.r.email) + '</div></div></div></td>'
        + '<td>' + last(x.L) + '</td><td class="sa-dev">' + dev(x.r) + '</td><td>' + push(x) + '</td></tr>';
    }).join('') + '</table>'
    + '<div class="sa-cards">' + list.map(function (x) {
      var meta = x.L.min == null ? 'Not opened yet' : dev(x.r) + (SAC.pushKnown ? ' · ' + (x.r.push ? '🔔 On' : '<span class="sa-off">🔕 Off</span>') : '');
      return '<div class="sa-card">' + av(x.r) + '<div class="sa-info"><div class="sa-nm">' + sdEsc(x.r.full_name || x.r.email) + '</div><div class="sa-meta">' + meta + '</div></div>' + last(x.L.min == null ? { cls: 'none', main: 'No visit yet' } : x.L) + '</div>';
    }).join('') + '</div>';
}

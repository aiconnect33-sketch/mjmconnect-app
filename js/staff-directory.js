// ── 📇 Staff Directory (staff app; the cards are shared with admin) ──
// Everyone's name, email, extension and birthday (day and month), as HR
// keeps them in admin -> Staff Directory (js/staff-details-admin.js;
// docs/staff-directory-birthday.sql). Birthdays HR has hidden aren't shown.
// Staff can't change anything here. An extension can only be dialled from
// an office desk phone, so it's just shown. Email opens the phone's mail
// app; on a laptop (where there's often no mail program set up) it offers
// Gmail, Outlook, the mail program or copying the address.

var SD = { rows: null, q: '' };
var SD_TINTS = [['#E3F2EC', '#0F6E5C'], ['#FCEFD9', '#8A5A0B'], ['#E6EEFB', '#1F63B0'], ['#F6E3EF', '#8A1C5C'], ['#EDE7FB', '#5B3CB0']];
var SD_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

var SD_CSS = ''
  + '.sd-search{display:flex;align-items:center;gap:8px;background:var(--surface);border:1.5px solid var(--border);border-radius:12px;padding:10px 12px;margin-bottom:10px}'
  + '.sd-search i{color:var(--text-secondary,var(--text3));font-size:18px}'
  + '.sd-search input{border:none;outline:none;font:inherit;font-size:15px;flex:1;min-width:0;background:none;color:var(--text-primary,var(--text))}'
  + '.sd-count{font-size:11.5px;color:var(--text-secondary,var(--text3));margin:0 4px 2px}'
  + '.sd-letter{font-size:11px;font-weight:800;color:var(--text-secondary,var(--text3));margin:12px 4px 6px}'
  + '.sd-row{display:flex;align-items:center;gap:11px;background:var(--surface);border-radius:14px;padding:11px 12px;margin-bottom:7px;border:1px solid var(--border)}'
  + '.sd-av{width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:14px;flex-shrink:0}'
  + '.sd-info{min-width:0;flex:1}'
  + '.sd-nm{font-weight:800;font-size:14px;color:var(--text-primary,var(--text))}'
  + '.sd-em{font-size:11.5px;color:var(--text-secondary,var(--text3));margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.sd-bd{font-size:12px;color:var(--text-secondary,var(--text3));margin-top:4px}'
  + '.sd-today{background:#FCEFD9;color:#8A5A0B;font-weight:800;border-radius:6px;padding:1px 7px;white-space:nowrap;display:inline-block}'
  + '.sd-ext{color:var(--green-dark,var(--green));font-weight:800;white-space:nowrap}.sd-ext i{font-size:12px}'
  + '.sd-dot{margin:0 6px;color:var(--border)}'
  + '.sd-hidden{font-style:italic}.sd-miss{color:#A32D2D;font-weight:700}'
  + '.sd-act{display:flex;gap:6px;margin-left:auto;flex-shrink:0;align-items:center}'
  + '.sd-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:50px;height:44px;border-radius:11px;font:inherit;font-size:10px;font-weight:800;gap:1px;border:none;cursor:pointer;text-decoration:none;padding:0 6px;box-sizing:border-box}'
  + '.sd-btn i{font-size:17px}'
  + '.sd-mail{background:#E6EEFB;color:#1F63B0}'
  + '.sd-edit{background:var(--surface);color:var(--text2,var(--text-secondary));border:1.5px solid var(--border);min-width:36px;width:36px;height:36px;border-radius:10px;padding:0}.sd-edit i{font-size:16px}'
  + '.sd-chip{font-size:12px;font-weight:700;padding:7px 12px;border-radius:20px;background:var(--surface);border:1px solid var(--border);color:var(--text2,var(--text-secondary));cursor:pointer;font-family:inherit}'
  + '.sd-chip.on{background:var(--green-dark,var(--green));border-color:var(--green-dark,var(--green));color:#fff}'
  + '.sd-chip.warn{color:#A32D2D;border-color:#F0C4C4}'
  + '.sd-menu{position:fixed;z-index:10000;background:var(--surface);border:1px solid var(--border);border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.18);padding:6px;min-width:220px}'
  + '.sd-menu a,.sd-menu button{display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;padding:10px 12px;border:none;background:none;border-radius:8px;font:inherit;font-size:13px;font-weight:600;color:var(--text-primary,var(--text));text-decoration:none;cursor:pointer;text-align:left}'
  + '.sd-menu a:hover,.sd-menu button:hover{background:var(--bg)}'
  + '.sd-menu .sd-menu-to{font-size:11px;color:var(--text-secondary,var(--text3));padding:6px 12px 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}'
  + '@media (min-width:960px){.sd-search,.sd-count,.sd-chips{max-width:1100px}.sd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));column-gap:10px;max-width:1100px}.sd-grid .sd-letter{display:none}.sd-count{margin-bottom:8px}}';
(function () { var st = document.createElement('style'); st.id = 'sd-css'; st.textContent = SD_CSS; document.head.appendChild(st); })();

function sdEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function sdInitials(n) { return String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0].toUpperCase(); }).join(''); }
function sdTint(s) { var h = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return SD_TINTS[h % SD_TINTS.length]; }
function sdBdayToday(r, now) { return typeof bdayIsOn === 'function' && bdayIsOn(r.birth_day, r.birth_month, now || new Date()); }

// One card. opts.admin: show missing details and hidden birthdays, and a ✏️
// button calling opts.edit + '(' + i + ')'.
function sdCardHtml(r, i, opts) {
  opts = opts || {};
  var name = r.full_name || r.email, t = sdTint(r.email), meta = [];
  if (r.ext) meta.push('<span class="sd-ext"><i class="ti ti-phone"></i> Ext ' + sdEsc(r.ext) + '</span>');
  else if (opts.admin) meta.push('<span class="sd-miss">No Ext.</span>');
  if (r.birth_day && r.birth_month) {
    var label = r.birth_day + ' ' + SD_MONTHS[r.birth_month - 1];
    if (r.hide_birthday && opts.admin) meta.push('<span class="sd-hidden">🎂 ' + label + ' · hidden from staff</span>');
    else if (!r.hide_birthday) meta.push(sdBdayToday(r) ? '<span class="sd-today">🎂 Birthday today</span>' : '🎂 ' + label);
  } else if (opts.admin) meta.push('<span class="sd-miss">No birthday</span>');
  return '<div class="sd-row"><div class="sd-av" style="background:' + t[0] + ';color:' + t[1] + ';">' + sdEsc(sdInitials(name)) + '</div>'
    + '<div class="sd-info"><div class="sd-nm">' + sdEsc(name) + '</div><div class="sd-em">' + sdEsc(r.email) + '</div>'
    + (meta.length ? '<div class="sd-bd">' + meta.join('<span class="sd-dot">·</span>') + '</div>' : '') + '</div>'
    + '<div class="sd-act"><a class="sd-btn sd-mail" href="mailto:' + sdEsc(r.email) + '" onclick="return sdMail(event,this)" data-to="' + sdEsc(r.email) + '"><i class="ti ti-mail"></i>Email</a>'
    + (opts.edit ? '<button type="button" class="sd-btn sd-edit" title="Edit" onclick="' + opts.edit + '(' + i + ')"><i class="ti ti-pencil"></i></button>' : '')
    + '</div></div>';
}

// Laptop: a small menu instead of handing the address to a mail program
// that often isn't set up. Phone: the normal mailto (opens the mail app).
function sdCloseMenu() { var m = document.getElementById('sd-menu'); if (m) m.remove(); }
function sdMail(ev, a) {
  var wide = window.matchMedia && window.matchMedia('(min-width: 960px) and (pointer: fine)').matches;
  if (!wide) return true;
  ev.preventDefault(); ev.stopPropagation();
  sdCloseMenu();
  var to = a.getAttribute('data-to'), enc = encodeURIComponent(to);
  var m = document.createElement('div'); m.id = 'sd-menu'; m.className = 'sd-menu';
  m.innerHTML = '<div class="sd-menu-to">To ' + sdEsc(to) + '</div>'
    + '<a href="https://mail.google.com/mail/?view=cm&fs=1&to=' + enc + '" target="_blank" rel="noopener" onclick="sdCloseMenu()"><i class="ti ti-brand-gmail"></i>Open in Gmail</a>'
    + '<a href="https://outlook.office.com/mail/deeplink/compose?to=' + enc + '" target="_blank" rel="noopener" onclick="sdCloseMenu()"><i class="ti ti-brand-windows"></i>Open in Outlook</a>'
    + '<a href="mailto:' + sdEsc(to) + '" onclick="sdCloseMenu()"><i class="ti ti-mail"></i>Open email program</a>'
    + '<button type="button" onclick="sdCopyEmail(this,\'' + sdEsc(to.replace(/['\\]/g, '')) + '\')"><i class="ti ti-copy"></i>Copy email address</button>';
  document.body.appendChild(m);
  var r = a.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
  m.style.top = (r.bottom + 6 + h > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  setTimeout(function () { document.addEventListener('click', function off(e) { if (!m.contains(e.target)) { sdCloseMenu(); document.removeEventListener('click', off, true); } }, true); }, 0);
  return false;
}
function sdCopyEmail(btn, v) {
  var done = function () { btn.innerHTML = '<i class="ti ti-check"></i>Copied'; setTimeout(sdCloseMenu, 900); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(v).then(done, function () { sdCopyOld(v); done(); });
  else { sdCopyOld(v); done(); }
}
function sdCopyOld(v) {
  var t = document.createElement('textarea'); t.value = v; t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (e) {} t.remove();
}

// ── Staff app screen ──
async function sdLoad() {
  try { localStorage.setItem('mjm_sd_seen', '1'); } catch (e) {}
  var nb = document.getElementById('qa-staffdir-new'); if (nb) nb.style.display = 'none';
  var el = document.getElementById('staffdir');
  if (!el) return;
  if (!SD.rows) el.innerHTML = '<div class="card"><div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:8px 0;">Loading…</div></div>';
  var rows = null;
  try {
    rows = await sbGet('profiles', 'role=neq.pending&select=full_name,email,ext,birth_day,birth_month,hide_birthday&order=full_name.asc&limit=1000');
    if (!Array.isArray(rows)) rows = await sbGet('profiles', 'role=neq.pending&select=full_name,email&order=full_name.asc&limit=1000'); // SQL not run yet
  } catch (e) { rows = null; }
  if (!Array.isArray(rows)) { el.innerHTML = '<div class="card"><div style="font-size:12px;color:var(--red-text);text-align:center;padding:8px 0;">Could not load the directory. Pull down to try again.</div></div>'; return; }
  SD.rows = rows.filter(function (r) { return r.email; });
  el.innerHTML = '<div class="sd-search"><i class="ti ti-search"></i><input id="sd-q" type="search" placeholder="Search name or ext." autocomplete="off" oninput="SD.q=this.value;sdList()" value="' + sdEsc(SD.q) + '"></div><div id="sd-list"></div>';
  sdList();
}

function sdList() {
  var box = document.getElementById('sd-list');
  if (!box || !SD.rows) return;
  var q = SD.q.trim().toLowerCase();
  var list = SD.rows.filter(function (r) { return !q || ((r.full_name || '') + ' ' + (r.email || '') + ' ' + (r.ext || '')).toLowerCase().indexOf(q) !== -1; });
  var html = '<div class="sd-count">' + list.length + ' staff</div><div class="sd-grid">', last = '';
  list.forEach(function (r) {
    var letter = (r.full_name || r.email)[0].toUpperCase();
    if (!q && letter !== last) { last = letter; html += '<div class="sd-letter">' + sdEsc(letter) + '</div>'; }
    html += sdCardHtml(r, SD.rows.indexOf(r));
  });
  html += '</div>';
  if (!list.length) html += '<div class="card"><div style="font-size:12.5px;color:var(--text-secondary);text-align:center;padding:10px 0;">No one matches “' + sdEsc(SD.q) + '”.</div></div>';
  box.innerHTML = html;
}

document.addEventListener('DOMContentLoaded', function () {
  var seen = false; try { seen = !!localStorage.getItem('mjm_sd_seen'); } catch (e) {}
  var nb = document.getElementById('qa-staffdir-new'); if (nb && seen) nb.style.display = 'none';
});

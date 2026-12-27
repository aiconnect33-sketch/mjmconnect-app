// ── 📇 Staff Directory (staff app; the cards are shared with admin) ──
// Everyone's name, email, extension and birthday (day and month), as HR
// keeps them in admin -> Staff Directory (js/staff-details-admin.js;
// docs/staff-directory-birthday.sql). Birthdays HR has hidden aren't shown.
// 🏢 Others: people without MJMConnect (reception, building management…)
// that HR adds (directory_contacts, docs/directory-others.sql), listed
// below the staff. A phone number gets a Call button on phones.
// Staff can't change anything here. An extension can only be dialled from
// an office desk phone, so it's just shown. The email address is shown
// as text (no Email button).

var SD = { rows: null, contacts: [], q: '' };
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
  + '.sd-em{font-size:13px;color:var(--text-secondary,var(--text3));margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.sd-bd{font-size:12px;color:var(--text-secondary,var(--text3));margin-top:4px}'
  + '.sd-today{background:#FCEFD9;color:#8A5A0B;font-weight:800;border-radius:6px;padding:1px 7px;white-space:nowrap;display:inline-block}'
  + '.sd-ext{color:var(--green-dark,var(--green));font-weight:800;white-space:nowrap}.sd-ext i{font-size:12px}'
  + '.sd-dot{margin:0 6px;color:var(--border)}'
  + '.sd-hidden{font-style:italic}.sd-miss{color:#A32D2D;font-weight:700}'
  + '.sd-act{display:flex;gap:6px;margin-left:auto;flex-shrink:0;align-items:center}'
  + '.sd-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:50px;height:44px;border-radius:11px;font:inherit;font-size:10px;font-weight:800;gap:1px;border:none;cursor:pointer;text-decoration:none;padding:0 6px;box-sizing:border-box}'
  + '.sd-btn i{font-size:17px}'
  + '.sd-edit{background:var(--surface);color:var(--text2,var(--text-secondary));border:1.5px solid var(--border);min-width:36px;width:36px;height:36px;border-radius:10px;padding:0}.sd-edit i{font-size:16px}'
  + '.sd-chip{font-size:12px;font-weight:700;padding:7px 12px;border-radius:20px;background:var(--surface);border:1px solid var(--border);color:var(--text2,var(--text-secondary));cursor:pointer;font-family:inherit}'
  + '.sd-chip.on{background:var(--green-dark,var(--green));border-color:var(--green-dark,var(--green));color:#fff}'
  + '.sd-chip.warn{color:#A32D2D;border-color:#F0C4C4}'
  + '.sd-sec{font-size:11.5px;font-weight:800;color:var(--text-secondary,var(--text3));margin:14px 4px 8px;letter-spacing:.3px;text-transform:uppercase;grid-column:1/-1}'
  + '.sd-sec.first{margin-top:4px}'
  + '.sd-cav{background:#EEF1F5;font-size:19px}'
  + '.sd-role{font-size:12px;font-weight:700;color:#1F63B0;margin-top:1px}'
  + '.sd-phone{color:var(--text-primary,var(--text));font-weight:700;white-space:nowrap}'
  + '.sd-call{background:#E3F2EC;color:#0F6E5C}'
  + '.sd-tag{font-size:10px;font-weight:800;color:#1F63B0;background:#E6EEFB;border-radius:5px;padding:1px 6px;margin-left:6px;vertical-align:2px}'
  + '.sd-add{display:inline-flex;align-items:center;gap:6px;border:1.5px dashed #0F6E5C;color:#0F6E5C;background:var(--surface);border-radius:20px;padding:6px 13px;font:inherit;font-size:12px;font-weight:800;margin-left:auto;cursor:pointer}'
  + '@media (min-width:960px){.sd-call{display:none}}'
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
    + (opts.edit ? '<div class="sd-act"><button type="button" class="sd-btn sd-edit" title="Edit" onclick="' + opts.edit + '(' + i + ')"><i class="ti ti-pencil"></i></button></div>' : '')
    + '</div>';
}

// 🏢 Others: icon from the name / role.
function sdContactIcon(c) {
  var t = ((c.name || '') + ' ' + (c.role || '')).toLowerCase();
  if (/nursery|seedling|oil palm|plantation|estate|farm|garden/.test(t)) return '🌱';
  if (/recept|front desk|lobby/.test(t)) return '🛎️';
  if (/secur|guard|access/.test(t)) return '🛡️';
  if (/\bit\b|helpdesk|computer|network|tech/.test(t)) return '💻';
  if (/\bhall\b|meeting|conference|event|function room/.test(t)) return '🏛️';
  if (/\bhr\b|human resource/.test(t)) return '🧑‍💼';
  if (/build|management|landlord|facilit|maint/.test(t)) return '🏢';
  if (/clean/.test(t)) return '🧹';
  if (/clinic|doctor|medic|\bnurse\b|hospital/.test(t)) return '🩺';
  if (/driver|transport|parking|car park/.test(t)) return '🚗';
  if (/canteen|cafe|caf\u00e9|kitchen|pantry|food/.test(t)) return '🍽️';
  return '☎️';
}
function sdTel(p) { return String(p || '').replace(/[^\d+]/g, ''); }
// opts.edit: admin, a ✏️ button calling opts.edit + '(' + i + ')' and a CONTACT tag.
function sdContactHtml(c, i, opts) {
  opts = opts || {};
  var meta = [];
  if (c.ext) meta.push('<span class="sd-ext"><i class="ti ti-phone"></i> Ext ' + sdEsc(c.ext) + '</span>');
  if (c.phone) meta.push('<span class="sd-phone">📱 ' + sdEsc(c.phone) + '</span>');
  var call = c.phone && sdTel(c.phone) ? '<a class="sd-btn sd-call" href="tel:' + sdEsc(sdTel(c.phone)) + '"><i class="ti ti-phone-call"></i>Call</a>' : '';
  var edit = opts.edit ? '<button type="button" class="sd-btn sd-edit" title="Edit" onclick="' + opts.edit + '(' + i + ')"><i class="ti ti-pencil"></i></button>' : '';
  return '<div class="sd-row sd-other"><div class="sd-av sd-cav">' + sdContactIcon(c) + '</div><div class="sd-info">'
    + '<div class="sd-nm">' + sdEsc(c.name) + (opts.edit ? '<span class="sd-tag">CONTACT</span>' : '') + '</div>'
    + (c.role ? '<div class="sd-role">' + sdEsc(c.role) + '</div>' : '')
    + (c.email ? '<div class="sd-em">' + sdEsc(c.email) + '</div>' : '')
    + (meta.length ? '<div class="sd-bd">' + meta.join('<span class="sd-dot">·</span>') + '</div>' : '') + '</div>'
    + (call || edit ? '<div class="sd-act">' + call + edit + '</div>' : '') + '</div>';
}
function sdContactMatches(c, q) { return !q || [c.name, c.role, c.email, c.ext, c.phone].join(' ').toLowerCase().indexOf(q) !== -1; }
async function sdLoadContacts(get) {
  try { var c = await get(); return Array.isArray(c) ? c : null; } catch (e) { return null; } // null: SQL not run yet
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
  SD.contacts = (await sdLoadContacts(function () { return sbGet('directory_contacts', 'select=*&order=name.asc&limit=500'); })) || [];
  el.innerHTML = '<div class="sd-search"><i class="ti ti-search"></i><input id="sd-q" type="search" placeholder="Search name, role or ext." autocomplete="off" oninput="SD.q=this.value;sdList()" value="' + sdEsc(SD.q) + '"></div><div id="sd-list"></div>';
  sdList();
}

function sdList() {
  var box = document.getElementById('sd-list');
  if (!box || !SD.rows) return;
  var q = SD.q.trim().toLowerCase();
  var list = SD.rows.filter(function (r) { return !q || ((r.full_name || '') + ' ' + (r.email || '') + ' ' + (r.ext || '')).toLowerCase().indexOf(q) !== -1; });
  var others = (SD.contacts || []).filter(function (c) { return sdContactMatches(c, q); });
  var hasOthers = (SD.contacts || []).length > 0;
  var html = '<div class="sd-count">' + list.length + ' staff' + (hasOthers ? ' · ' + others.length + ' other' + (others.length === 1 ? '' : 's') : '') + '</div><div class="sd-grid">', last = '';
  if (hasOthers && list.length) html += '<div class="sd-sec first">👥 Staff</div>';
  list.forEach(function (r) {
    var letter = (r.full_name || r.email)[0].toUpperCase();
    if (!q && letter !== last) { last = letter; html += '<div class="sd-letter">' + sdEsc(letter) + '</div>'; }
    html += sdCardHtml(r, SD.rows.indexOf(r));
  });
  if (others.length) {
    html += '<div class="sd-sec' + (list.length ? '' : ' first') + '">🏢 Others</div>';
    others.forEach(function (c) { html += sdContactHtml(c, SD.contacts.indexOf(c)); });
  }
  html += '</div>';
  if (!list.length && !others.length) html += '<div class="card"><div style="font-size:12.5px;color:var(--text-secondary);text-align:center;padding:10px 0;">No one matches “' + sdEsc(SD.q) + '”.</div></div>';
  box.innerHTML = html;
}

document.addEventListener('DOMContentLoaded', function () {
  var seen = false; try { seen = !!localStorage.getItem('mjm_sd_seen'); } catch (e) {}
  var nb = document.getElementById('qa-staffdir-new'); if (nb && seen) nb.style.display = 'none';
});

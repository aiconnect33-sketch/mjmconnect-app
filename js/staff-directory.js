// ── 📇 Staff Directory (staff app) ──
// Everyone's name, email, extension and birthday (day and month), as HR
// keeps them in admin -> Staff Details (docs/staff-directory-birthday.sql).
// Birthdays HR has hidden aren't shown. Staff can't change anything here.
// An extension can only be dialled from a desk phone, so Ext shows the
// number large with a Copy button rather than trying to call it.

var SD = { rows: null, q: '' };
var SD_TINTS = [['#E3F2EC', '#0F6E5C'], ['#FCEFD9', '#8A5A0B'], ['#E6EEFB', '#1F63B0'], ['#F6E3EF', '#8A1C5C'], ['#EDE7FB', '#5B3CB0']];

function sdInitials(n) { return String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0].toUpperCase(); }).join(''); }
function sdTint(s) { var h = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return SD_TINTS[h % SD_TINTS.length]; }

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
  el.innerHTML = '<div class="sd-search"><i class="ti ti-search"></i><input id="sd-q" type="search" placeholder="Search name or ext." autocomplete="off" oninput="SD.q=this.value;sdList()" value="' + escHtml(SD.q) + '"></div><div id="sd-list"></div>';
  sdList();
}

function sdList() {
  var box = document.getElementById('sd-list');
  if (!box || !SD.rows) return;
  var q = SD.q.trim().toLowerCase(), now = new Date();
  var list = SD.rows.filter(function (r) { return !q || ((r.full_name || '') + ' ' + (r.email || '') + ' ' + (r.ext || '')).toLowerCase().indexOf(q) !== -1; });
  var html = '<div class="sd-count">' + list.length + ' staff</div>', last = '';
  list.forEach(function (r) {
    var name = r.full_name || r.email, letter = name[0].toUpperCase(), t = sdTint(r.email);
    if (!q && letter !== last) { last = letter; html += '<div class="sd-letter">' + escHtml(letter) + '</div>'; }
    var bd = '';
    if (!r.hide_birthday && r.birth_day && r.birth_month) {
      bd = typeof bdayIsOn === 'function' && bdayIsOn(r.birth_day, r.birth_month, now)
        ? '<span class="sd-today">🎂 Birthday today</span>'
        : '🎂 ' + r.birth_day + ' ' + BDAY_MONTHS[r.birth_month - 1];
    }
    html += '<div class="sd-row"><div class="sd-av" style="background:' + t[0] + ';color:' + t[1] + ';">' + escHtml(sdInitials(name)) + '</div>'
      + '<div class="sd-info"><div class="sd-nm">' + escHtml(name) + '</div><div class="sd-em">' + escHtml(r.email) + '</div>' + (bd ? '<div class="sd-bd">' + bd + '</div>' : '') + '</div>'
      + '<div class="sd-act">'
      + (r.ext ? '<button type="button" class="sd-btn sd-ext" onclick="sdExt(' + SD.rows.indexOf(r) + ')"><i class="ti ti-phone"></i>Ext ' + escHtml(r.ext) + '</button>' : '')
      + '<a class="sd-btn sd-mail" href="mailto:' + encodeURIComponent(r.email).replace(/%40/g, '@') + '"><i class="ti ti-mail"></i>Email</a></div></div>';
  });
  if (!list.length) html += '<div class="card"><div style="font-size:12.5px;color:var(--text-secondary);text-align:center;padding:10px 0;">No one matches “' + escHtml(SD.q) + '”.</div></div>';
  box.innerHTML = html;
}

function sdCloseExt() { var el = document.getElementById('sd-ext-sheet'); if (el) el.remove(); }
function sdExt(i) {
  var r = SD.rows && SD.rows[i];
  if (!r || !r.ext) return;
  sdCloseExt();
  var el = document.createElement('div'); el.id = 'sd-ext-sheet';
  el.innerHTML = '<div class="sd-sheet-bg" onclick="sdCloseExt()"></div><div class="sd-sheet">'
    + '<div class="sd-sheet-grab"></div>'
    + '<div style="font-size:14px;font-weight:700;color:var(--text-secondary);">' + escHtml(r.full_name || r.email) + '</div>'
    + '<div class="sd-sheet-ext">Ext ' + escHtml(r.ext) + '</div>'
    + '<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:16px;">Dial this from your desk phone.</div>'
    + '<button type="button" class="book-btn-primary" id="sd-copy" style="background:var(--green-dark);margin-bottom:8px;" onclick="sdCopy(\'' + escHtml(String(r.ext).replace(/[\\']/g, '')) + '\')"><i class="ti ti-copy"></i> Copy number</button>'
    + '<button type="button" class="sd-sheet-close" onclick="sdCloseExt()">Close</button></div>';
  document.body.appendChild(el);
}
function sdCopy(v) {
  var done = function () { var b = document.getElementById('sd-copy'); if (b) b.innerHTML = '<i class="ti ti-check"></i> Copied'; };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(v).then(done, function () { sdCopyOld(v); done(); });
  else { sdCopyOld(v); done(); }
}
function sdCopyOld(v) {
  var t = document.createElement('textarea'); t.value = v; t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (e) {} t.remove();
}

document.addEventListener('DOMContentLoaded', function () {
  var seen = false; try { seen = !!localStorage.getItem('mjm_sd_seen'); } catch (e) {}
  var nb = document.getElementById('qa-staffdir-new'); if (nb && seen) nb.style.display = 'none';
});

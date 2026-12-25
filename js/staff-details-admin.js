// ── 📇 Staff Details (admin page, Admin Only) ──
// HR keeps each person's extension and birthday (day and month, no year)
// here; the staff app shows them in 📇 Staff Directory (js/staff-directory.js)
// and uses the birthday for the birthday wish (js/birthday.js). "Hide
// birthday" keeps it out of the directory; the wish still happens.
// Every change saves straight away. docs/staff-directory-birthday.sql.

var SDA = { rows: null, q: '' };
var SDA_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var SDA_MAXDAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function sdaEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

async function sdaLoad() {
  var el = document.getElementById('staffdetails');
  if (!el) return;
  el.innerHTML = '<div class="card"><div style="font-size:12px;color:var(--text3);text-align:center;padding:8px 0;">Loading…</div></div>';
  var rows;
  try { rows = await sbFetch('GET', '/rest/v1/profiles?role=neq.pending&select=full_name,email,ext,birth_day,birth_month,hide_birthday&order=full_name.asc&limit=1000'); }
  catch (e) {
    el.innerHTML = '<div class="card" style="font-size:13px;line-height:1.5;"><b>Staff Details isn’t set up yet.</b><br>Run <code>docs/staff-directory-birthday.sql</code> once in the Supabase SQL Editor, then open this page again.</div>';
    return;
  }
  SDA.rows = (rows || []).filter(function (r) { return r.email; });
  el.innerHTML = '<div class="sec-title" style="margin-bottom:4px;">Staff Details</div>'
    + '<div style="font-size:11.5px;color:var(--text3);line-height:1.5;margin-bottom:14px;max-width:760px;">Ext., email and birthday (day and month, no year) are shown to all staff in 📇 Staff Directory. Tick <b>Hide birthday</b> for anyone who would rather keep theirs private: they still get their birthday wish. Changes save straight away.</div>'
    + '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;">'
    + '<input type="search" id="sda-q" placeholder="🔍 Search staff" value="' + sdaEsc(SDA.q) + '" oninput="SDA.q=this.value;sdaTable()" style="padding:9px 12px;border:1.5px solid var(--border);border-radius:10px;font:inherit;font-size:13px;width:260px;max-width:100%;background:var(--surface);color:var(--text);">'
    + '<span id="sda-missing" style="margin-left:auto;font-size:12px;color:var(--text3);"></span></div>'
    + '<div style="background:var(--surface);border-radius:14px;border:1px solid var(--border);overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:13px;min-width:640px;">'
    + '<thead><tr>' + ['Name', 'Email', 'Ext.', 'Birthday (day & month)', 'Hide birthday'].map(function (t, i) {
      return '<th style="text-align:' + (i === 4 ? 'center' : 'left') + ';font-size:11.5px;color:var(--text3);font-weight:700;padding:10px 12px;border-bottom:1px solid var(--border);white-space:nowrap;">' + t + '</th>';
    }).join('') + '<th style="border-bottom:1px solid var(--border);"></th></tr></thead><tbody id="sda-body"></tbody></table></div>';
  sdaTable();
}

function sdaTable() {
  var body = document.getElementById('sda-body');
  if (!body || !SDA.rows) return;
  var q = SDA.q.trim().toLowerCase(), now = new Date();
  var missing = SDA.rows.filter(function (r) { return !r.ext || !r.birth_day || !r.birth_month; }).length;
  var m = document.getElementById('sda-missing');
  if (m) m.textContent = missing ? missing + ' staff missing Ext. or birthday' : 'Everyone’s details are filled in ✓';
  var sel = 'padding:7px;border:1.5px solid var(--border);border-radius:8px;font:inherit;font-size:13px;background:var(--surface);color:var(--text);';
  body.innerHTML = SDA.rows.map(function (r, i) {
    if (q && ((r.full_name || '') + ' ' + r.email + ' ' + (r.ext || '')).toLowerCase().indexOf(q) === -1) return '';
    var today = typeof bdayIsOn === 'function' && bdayIsOn(r.birth_day, r.birth_month, now);
    var days = '<option value="">Day</option>';
    for (var d = 1; d <= 31; d++) days += '<option value="' + d + '"' + (r.birth_day === d ? ' selected' : '') + '>' + d + '</option>';
    var months = '<option value="">Month</option>' + SDA_MONTHS.map(function (mn, k) { return '<option value="' + (k + 1) + '"' + (r.birth_month === k + 1 ? ' selected' : '') + '>' + mn + '</option>'; }).join('');
    return '<tr style="border-bottom:1px solid var(--border);' + (today ? 'background:#FFFBEF;' : '') + '">'
      + '<td style="padding:8px 12px;font-weight:700;white-space:nowrap;">' + sdaEsc(r.full_name || r.email) + (today ? ' <span style="font-size:11px;">🎂 today</span>' : '') + '</td>'
      + '<td style="padding:8px 12px;color:var(--text3);">' + sdaEsc(r.email) + '</td>'
      + '<td style="padding:6px 12px;"><input id="sda-ext-' + i + '" value="' + sdaEsc(r.ext || '') + '" placeholder="Ext" maxlength="12" inputmode="numeric" onchange="sdaSave(' + i + ',\'ext\',this.value)" style="width:72px;padding:7px 9px;border:1.5px solid var(--border);border-radius:8px;font:inherit;font-size:13px;background:var(--surface);color:var(--text);"></td>'
      + '<td style="padding:6px 12px;white-space:nowrap;"><select id="sda-day-' + i + '" onchange="sdaBirthday(' + i + ')" style="' + sel + '">' + days + '</select> '
      + '<select id="sda-mon-' + i + '" onchange="sdaBirthday(' + i + ')" style="' + sel + '">' + months + '</select></td>'
      + '<td style="padding:6px 12px;text-align:center;"><input type="checkbox" id="sda-hide-' + i + '"' + (r.hide_birthday ? ' checked' : '') + ' onchange="sdaSave(' + i + ',\'hide_birthday\',this.checked)" style="width:17px;height:17px;accent-color:#0F6E5C;cursor:pointer;"></td>'
      + '<td style="padding:6px 8px;width:60px;font-size:11px;font-weight:700;" id="sda-st-' + i + '"></td></tr>';
  }).join('');
}

function sdaStatus(i, ok) {
  var el = document.getElementById('sda-st-' + i);
  if (!el) return;
  el.style.color = ok ? 'var(--green)' : '#A32D2D';
  el.textContent = ok ? 'Saved ✓' : 'Not saved';
  clearTimeout(el._t); if (ok) el._t = setTimeout(function () { el.textContent = ''; }, 2000);
}

async function sdaPatch(i, patch) {
  var r = SDA.rows[i];
  try {
    await sbFetch('PATCH', '/rest/v1/profiles?email=eq.' + encodeURIComponent(r.email), patch, { Prefer: '' });
    Object.assign(r, patch); sdaStatus(i, true);
    var m = document.getElementById('sda-missing');
    if (m) { var n = SDA.rows.filter(function (x) { return !x.ext || !x.birth_day || !x.birth_month; }).length; m.textContent = n ? n + ' staff missing Ext. or birthday' : 'Everyone’s details are filled in ✓'; }
  } catch (e) { sdaStatus(i, false); alert('Could not save. Please try again.'); }
}

function sdaSave(i, field, value) {
  var patch = {};
  patch[field] = field === 'ext' ? (String(value).trim() || null) : value;
  if (field === 'ext') { var el = document.getElementById('sda-ext-' + i); if (el) el.value = patch.ext || ''; }
  sdaPatch(i, patch);
}

// Saved once both are picked (or both cleared).
function sdaBirthday(i) {
  var d = parseInt(document.getElementById('sda-day-' + i).value, 10) || null;
  var m = parseInt(document.getElementById('sda-mon-' + i).value, 10) || null;
  if (!!d !== !!m) return;
  if (d && d > SDA_MAXDAY[m - 1]) {
    alert(SDA_MONTHS[m - 1] + ' has only ' + SDA_MAXDAY[m - 1] + ' days.');
    document.getElementById('sda-day-' + i).value = '';
    return;
  }
  sdaPatch(i, { birth_day: d, birth_month: m });
}

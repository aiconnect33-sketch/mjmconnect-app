// ── 📇 Staff Directory (admin page, Admin Only) ──
// The same cards staff see in 📇 Staff Directory (sdCardHtml in
// js/staff-directory.js), plus what only HR needs: missing Ext. / birthday
// in red, birthdays that are hidden from staff, a "Missing details" filter
// and a ✏️ button per card. Nothing changes until HR taps Save in the edit
// window, so a stray click can't alter anyone's details.
// Birthday is day and month only (no year); "Hide birthday from staff"
// keeps it out of the staff directory, and the birthday wish still happens
// (js/birthday.js). docs/staff-directory-birthday.sql.
// 🏢 Others: ＋ Add contact for people without MJMConnect (reception,
// building management…), listed below the staff (directory_contacts,
// docs/directory-others.sql). Same rule: nothing saves until Save.

var SDA = { rows: null, contacts: [], contactsReady: false, q: '', missing: false };
var SDA_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var SDA_MAXDAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

(function () {
  var st = document.createElement('style');
  st.textContent = ''
    + '.sda-head{font-size:15px;font-weight:800;color:var(--text);margin-bottom:2px}'
    + '.sda-sub{font-size:12px;color:var(--text3);margin-bottom:14px;line-height:1.5}'
    + '.sd-chips{display:flex;gap:8px;margin:0 0 12px;flex-wrap:wrap}'
    + '.sda-bg{position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:9998}'
    + '.sda-ed{position:fixed;z-index:9999;background:var(--surface);border-radius:18px;padding:20px;width:380px;max-width:calc(100vw - 32px);left:50%;top:50%;transform:translate(-50%,-50%);box-shadow:0 20px 50px rgba(0,0,0,.25);box-sizing:border-box}'
    + '.sda-ed label.l{display:block;font-size:11.5px;font-weight:700;color:var(--text3);margin:12px 0 5px;text-transform:uppercase;letter-spacing:.3px}'
    + '.sda-ed input[type=text],.sda-ed select{padding:10px 11px;border:1.5px solid var(--border);border-radius:10px;font:inherit;font-size:14px;background:var(--surface);color:var(--text)}'
    + '.sda-ed .sda-err{font-size:12px;color:#A32D2D;font-weight:700;margin-top:10px;min-height:0}'
    + '.sda-ed .b{border-radius:10px;padding:11px;font:inherit;font-weight:800;cursor:pointer}';
  document.head.appendChild(st);
})();

function sdaEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function sdaIsMissing(r) { return !r.ext || !r.birth_day || !r.birth_month; }

async function sdaLoad() {
  var el = document.getElementById('staffdetails');
  if (!el) return;
  if (!SDA.rows) el.innerHTML = '<div class="card"><div style="font-size:12px;color:var(--text3);text-align:center;padding:8px 0;">Loading…</div></div>';
  var rows;
  try { rows = await sbFetch('GET', '/rest/v1/profiles?role=not.in.(pending,board)&select=full_name,email,ext,birth_day,birth_month,hide_birthday&order=full_name.asc&limit=1000'); }
  catch (e) {
    el.innerHTML = '<div class="card" style="font-size:13px;line-height:1.5;"><b>Staff Directory isn’t set up yet.</b><br>Run <code>docs/staff-directory-birthday.sql</code> once in the Supabase SQL Editor, then open this page again.</div>';
    return;
  }
  SDA.rows = (rows || []).filter(function (r) { return r.email; });
  var cs = await sdLoadContacts(function () { return sbFetch('GET', '/rest/v1/directory_contacts?select=*&order=name.asc&limit=500'); });
  SDA.contactsReady = !!cs; SDA.contacts = cs || [];
  el.innerHTML = '<div class="sda-head">Staff Directory</div>'
    + '<div class="sda-sub">What staff see in 📇 Staff Directory. Tap ✏️ to change details. Use <b>＋ Add contact</b> for people without MJMConnect (reception, building management…).</div>'
    + '<div class="sd-search"><i class="ti ti-search"></i><input id="sda-q" type="search" placeholder="Search name, role or ext." autocomplete="off" value="' + sdaEsc(SDA.q) + '" oninput="SDA.q=this.value;sdaList()"></div>'
    + '<div class="sd-chips" id="sda-chips"></div><div id="sda-list"></div>';
  sdaList();
}

function sdaList() {
  var box = document.getElementById('sda-list'), chips = document.getElementById('sda-chips');
  if (!box || !SDA.rows) return;
  var miss = SDA.rows.filter(sdaIsMissing).length;
  if (!miss) SDA.missing = false;
  chips.innerHTML = '<button type="button" class="sd-chip' + (SDA.missing ? '' : ' on') + '" onclick="SDA.missing=false;sdaList()">All · ' + SDA.rows.length + '</button>'
    + (miss ? '<button type="button" class="sd-chip' + (SDA.missing ? ' on' : ' warn') + '" id="sda-miss-chip" onclick="SDA.missing=true;sdaList()">⚠ Missing details · ' + miss + '</button>'
      : '<span style="font-size:12px;color:var(--green);font-weight:700;align-self:center;">✓ Everyone’s details are filled in</span>')
    + '<button type="button" class="sd-add" id="sda-add" onclick="sdaEditContact(-1)">＋ Add contact</button>';
  var q = SDA.q.trim().toLowerCase();
  var list = SDA.rows.filter(function (r) {
    if (SDA.missing && !sdaIsMissing(r)) return false;
    return !q || ((r.full_name || '') + ' ' + r.email + ' ' + (r.ext || '')).toLowerCase().indexOf(q) !== -1;
  });
  var others = SDA.missing ? [] : SDA.contacts.filter(function (c) { return sdContactMatches(c, q); });
  var sections = SDA.contacts.length > 0 && !SDA.missing;
  var html = '';
  if (list.length) html += (sections ? '<div class="sd-sec first">👥 Staff</div>' : '') + list.map(function (r) { return sdCardHtml(r, SDA.rows.indexOf(r), { admin: true, edit: 'sdaEdit' }); }).join('');
  if (others.length) html += '<div class="sd-sec' + (list.length ? '' : ' first') + '">🏢 Others · ' + others.length + '</div>' + others.map(function (c) { return sdContactHtml(c, SDA.contacts.indexOf(c), { edit: 'sdaEditContact' }); }).join('');
  box.innerHTML = html
    ? '<div class="sd-grid">' + html + '</div>'
    : '<div class="card"><div style="font-size:12.5px;color:var(--text3);text-align:center;padding:10px 0;">No one matches “' + sdaEsc(SDA.q) + '”.</div></div>';
}

// ✏️ Edit window -- nothing is saved until Save.
function sdaClose() { ['sda-bg', 'sda-ed'].forEach(function (id) { var e = document.getElementById(id); if (e) e.remove(); }); }
function sdaEdit(i) {
  var r = SDA.rows[i];
  if (!r) return;
  sdaClose();
  var days = '<option value="">Day</option>';
  for (var d = 1; d <= 31; d++) days += '<option value="' + d + '"' + (r.birth_day === d ? ' selected' : '') + '>' + d + '</option>';
  var months = '<option value="">Month</option>' + SDA_MONTHS.map(function (mn, k) { return '<option value="' + (k + 1) + '"' + (r.birth_month === k + 1 ? ' selected' : '') + '>' + mn + '</option>'; }).join('');
  var bg = document.createElement('div'); bg.id = 'sda-bg'; bg.className = 'sda-bg'; bg.onclick = sdaClose;
  var ed = document.createElement('div'); ed.id = 'sda-ed'; ed.className = 'sda-ed'; ed.setAttribute('role', 'dialog');
  ed.innerHTML = '<div style="font-size:17px;font-weight:800;color:var(--text);">✏️ Edit details</div>'
    + '<div style="font-size:12.5px;color:var(--text3);margin-top:3px;word-break:break-all;">' + sdaEsc(r.full_name || r.email) + ' · ' + sdaEsc(r.email) + '</div>'
    + '<label class="l" for="sda-ext">Ext.</label><input type="text" id="sda-ext" value="' + sdaEsc(r.ext || '') + '" maxlength="12" inputmode="numeric" placeholder="e.g. 209" style="width:120px;">'
    + '<label class="l">Birthday (day & month)</label><div style="display:flex;gap:8px;"><select id="sda-day">' + days + '</select><select id="sda-mon">' + months + '</select></div>'
    + '<label style="font-size:13px;color:var(--text);font-weight:600;display:flex;align-items:center;gap:8px;margin-top:14px;cursor:pointer;"><input type="checkbox" id="sda-hide"' + (r.hide_birthday ? ' checked' : '') + ' style="width:17px;height:17px;accent-color:#0F6E5C;"> Hide birthday from staff</label>'
    + '<div class="sda-err" id="sda-err"></div>'
    + '<div style="display:flex;gap:8px;margin-top:14px;"><button type="button" class="b" style="flex:1;border:1.5px solid var(--border);background:var(--surface);color:var(--text2);" onclick="sdaClose()">Cancel</button>'
    + '<button type="button" class="b" id="sda-save" style="flex:1.4;border:none;background:var(--green);color:#fff;" onclick="sdaSaveEdit(' + i + ')">Save</button></div>';
  document.body.appendChild(bg); document.body.appendChild(ed);
  document.addEventListener('keydown', sdaEsc_);
}
function sdaEsc_(e) { if (e.key === 'Escape') { sdaClose(); document.removeEventListener('keydown', sdaEsc_); } }

async function sdaSaveEdit(i) {
  var r = SDA.rows[i], err = document.getElementById('sda-err'), btn = document.getElementById('sda-save');
  var ext = document.getElementById('sda-ext').value.trim() || null;
  var d = parseInt(document.getElementById('sda-day').value, 10) || null;
  var m = parseInt(document.getElementById('sda-mon').value, 10) || null;
  var hide = document.getElementById('sda-hide').checked;
  if (!!d !== !!m) { err.textContent = 'Pick both the day and the month, or leave both empty.'; return; }
  if (d && d > SDA_MAXDAY[m - 1]) { err.textContent = SDA_MONTHS[m - 1] + ' has only ' + SDA_MAXDAY[m - 1] + ' days.'; return; }
  var patch = { ext: ext, birth_day: d, birth_month: m, hide_birthday: hide };
  btn.disabled = true; btn.textContent = 'Saving…'; err.textContent = '';
  try {
    await sbFetch('PATCH', '/rest/v1/profiles?email=eq.' + encodeURIComponent(r.email), patch, { Prefer: '' });
    Object.assign(r, patch);
    sdaClose(); sdaList();
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Save';
    err.textContent = 'Could not save. Please try again.';
  }
}

// 🏢 Others: add (i = -1) / edit a contact. Nothing is saved until Save.
function sdaEditContact(i) {
  if (!SDA.contactsReady) { alert('Run docs/directory-others.sql once in the Supabase SQL Editor first, then open this page again.'); return; }
  var c = i >= 0 ? SDA.contacts[i] : {};
  if (!c) return;
  sdaClose();
  var f = function (id, label, val, ph, extra) {
    return '<div style="' + (extra || '') + '"><label class="l" for="' + id + '">' + label + '</label><input type="text" id="' + id + '" value="' + sdaEsc(val || '') + '" placeholder="' + ph + '" style="width:100%;box-sizing:border-box;"></div>';
  };
  var bg = document.createElement('div'); bg.id = 'sda-bg'; bg.className = 'sda-bg'; bg.onclick = sdaClose;
  var ed = document.createElement('div'); ed.id = 'sda-ed'; ed.className = 'sda-ed'; ed.setAttribute('role', 'dialog');
  ed.innerHTML = '<div style="font-size:17px;font-weight:800;color:var(--text);">' + (i >= 0 ? '✏️ Edit contact' : '🏢 Add contact') + '</div>'
    + '<div style="font-size:12.5px;color:var(--text3);margin-top:3px;">For people without MJMConnect: reception, building management, security…</div>'
    + f('sdc-name', 'Name *', c.name, 'e.g. Reception')
    + f('sdc-role', 'Role', c.role, 'e.g. Front desk, Level 3')
    + '<div style="display:flex;gap:10px;">' + f('sdc-ext', 'Ext.', c.ext, 'e.g. 100', 'flex:0 0 110px;') + f('sdc-phone', 'Phone', c.phone, 'e.g. 082-123 456', 'flex:1;') + '</div>'
    + f('sdc-email', 'Email', c.email, 'e.g. reception@company.com')
    + '<div style="font-size:11.5px;color:var(--text3);margin-top:10px;">Fill in at least one of Ext., phone or email.</div>'
    + '<div class="sda-err" id="sda-err"></div>'
    + '<div style="display:flex;gap:8px;margin-top:14px;"><button type="button" class="b" style="flex:1;border:1.5px solid var(--border);background:var(--surface);color:var(--text2);" onclick="sdaClose()">Cancel</button>'
    + '<button type="button" class="b" id="sda-save" style="flex:1.4;border:none;background:var(--green);color:#fff;" onclick="sdaSaveContact(' + i + ')">Save</button></div>'
    + (i >= 0 ? '<button type="button" id="sdc-del" style="width:100%;margin-top:10px;border:none;background:none;color:#A32D2D;font:inherit;font-size:13px;font-weight:700;cursor:pointer;padding:6px;" onclick="sdaDeleteContact(' + i + ')">🗑 Delete contact</button>' : '');
  document.body.appendChild(bg); document.body.appendChild(ed);
  ed.addEventListener('input', function () { var e = document.getElementById('sda-err'); if (e) e.textContent = ''; });
  document.addEventListener('keydown', sdaEsc_);
  setTimeout(function () { var n = document.getElementById('sdc-name'); if (n && !c.name) n.focus(); }, 50);
}

async function sdaSaveContact(i) {
  var v = function (id) { var t = document.getElementById(id).value.replace(/\s+/g, ' ').trim(); return t || null; };
  var row = { name: v('sdc-name'), role: v('sdc-role'), ext: v('sdc-ext'), phone: v('sdc-phone'), email: v('sdc-email') };
  var err = document.getElementById('sda-err'), btn = document.getElementById('sda-save');
  if (!row.name) { err.textContent = 'Please fill in the name.'; return; }
  if (!row.ext && !row.phone && !row.email) { err.textContent = 'Fill in at least one of Ext., phone or email.'; return; }
  if (row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) { err.textContent = 'That email doesn’t look right.'; return; }
  btn.disabled = true; btn.textContent = 'Saving…'; err.textContent = '';
  try {
    if (i >= 0) {
      row.updated_at = new Date().toISOString();
      await sbFetch('PATCH', '/rest/v1/directory_contacts?id=eq.' + SDA.contacts[i].id, row);
      Object.assign(SDA.contacts[i], row);
    } else {
      var made = await sbFetch('POST', '/rest/v1/directory_contacts', row);
      SDA.contacts.push(made && made[0] ? made[0] : row);
    }
    SDA.contacts.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    sdaClose(); sdaList();
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Save';
    err.textContent = 'Could not save. Please try again.';
  }
}

async function sdaDeleteContact(i) {
  var c = SDA.contacts[i];
  if (!c || !confirm('Delete ' + c.name + ' from the Staff Directory?')) return;
  try {
    await sbFetch('DELETE', '/rest/v1/directory_contacts?id=eq.' + c.id, null, { Prefer: '' });
    SDA.contacts.splice(i, 1);
    sdaClose(); sdaList();
  } catch (e) { var err = document.getElementById('sda-err'); if (err) err.textContent = 'Could not delete. Please try again.'; }
}

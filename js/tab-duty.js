// ── tab-duty.js — Duty tab ──

// Resolves a duty assignment's CURRENT staff name by email rather than
// trusting the name snapshotted when it was assigned -- same pattern as
// timeoffDisplayName in js/tab-timeoff.js. Display-only: the assignment
// itself is still grouped/edited by role + date range, never by name, so
// this doesn't touch editDutyAssignment/deleteDutyAssignment at all.
var dutyNameMap = {};
function dutyDisplayName(r) {
  var email = (r.staff_email || '').toLowerCase();
  return (email && dutyNameMap[email]) || r.staff_name;
}

// Month band label for a duty date range, e.g. "NOVEMBER 2026", or
// "NOVEMBER – DECEMBER 2026" / "DECEMBER 2026 – JANUARY 2027" when the
// range runs across months. Shown as a coloured band at the top of each
// group so the months don't run together.
function dutyMonthLabel(from, to) {
  var a = new Date(from + 'T00:00:00'), b = new Date((to || from) + 'T00:00:00');
  function m(d) { return d.toLocaleDateString('en-MY', { month: 'long' }).toUpperCase(); }
  if (a.getFullYear() !== b.getFullYear()) return m(a) + ' ' + a.getFullYear() + ' – ' + m(b) + ' ' + b.getFullYear();
  if (a.getMonth() !== b.getMonth()) return m(a) + ' – ' + m(b) + ' ' + b.getFullYear();
  return m(a) + ' ' + a.getFullYear();
}

// Short dates under the band, e.g. "1 Nov – 30 Nov" (the band already has the year).
function dutyShortRange(from, to) {
  function d(s) { return new Date(s + 'T00:00:00').toLocaleDateString('en-MY', { day: 'numeric', month: 'short' }); }
  return (!to || to === from) ? d(from) : d(from) + ' – ' + d(to);
}

async function loadDuty() {
  if (window.location.protocol === 'file:') return;
  var today = localDateStr();
  var avColors = ['av-green','av-amber','av-coral','av-blue','av-purple','av-red'];

  try {
    var nameMapRows = await fetch(SURL + '/rest/v1/profiles?select=email,full_name&limit=500',
      { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } }).then(function (r) { return r.json(); });
    dutyNameMap = {};
    (nameMapRows || []).forEach(function (p) { if (p.email && p.full_name) dutyNameMap[p.email.toLowerCase()] = p.full_name; });
  } catch (e) { dutyNameMap = {}; }

  // ── DUTY TAB: collapsed to "who's on now" per role, tap to expand ──
  var tabEl = document.getElementById('duty-tab-list');
  var canEdit = typeof hasEditPermission === 'function' && hasEditPermission('duty');
  // Creating/editing duty assignments and managing the duty role list are
  // separate permissions -- someone can have one without the other.
  var canManageDutyRoles = typeof hasEditPermission === 'function' && hasEditPermission('dutyRoles');
  var addTrigger = document.getElementById('duty-add-trigger');
  if (addTrigger) addTrigger.style.display = (canEdit || canManageDutyRoles) ? 'block' : 'none';
  var addBtn = document.getElementById('duty-add-btn');
  if (addBtn) addBtn.style.display = canEdit ? 'flex' : 'none';
  var planBtn = document.getElementById('duty-plan-btn');
  if (planBtn) planBtn.style.display = canEdit ? 'flex' : 'none';
  var rolesGearBtn = document.getElementById('duty-roles-gear-btn');
  if (rolesGearBtn) rolesGearBtn.style.display = canManageDutyRoles ? 'flex' : 'none';

  if (tabEl) {
    try {
      // Fill in the next few months from any yearly plans first (see
      // js/duty-plan.js), then load the plans for the "Show full year" view.
      if (typeof dutyPlanEnsure === 'function') { await dutyPlanEnsure(); await dutyPlanLoad(); }
      // Sorted by role first so each role's date ranges land together in one section.
      var url2 = SURL + '/rest/v1/duty_roster?date_to=gte.' + today + '&order=duty_role.asc,date_from.asc&limit=500';
      var res2 = await fetch(url2, { headers: { 'apikey': SKEY, 'Authorization': 'Bearer ' + SKEY } });
      var data2 = await res2.json();
      if (!Array.isArray(data2)) data2 = [];
      // Two-level grouping: role -> date-range groups within that role.
      var roles = {};
      var roleOrder = [];
      data2.forEach(function(r) {
        var role = r.duty_role || 'General Duty';
        if (!roles[role]) { roles[role] = { groups: {}, order: [] }; roleOrder.push(role); }
        var rr = roles[role];
        var key = (r.date_from || '') + '||' + (r.date_to || '');
        if (!rr.groups[key]) { rr.groups[key] = { date_from: r.date_from, date_to: r.date_to, members: [], ids: [] }; rr.order.push(key); }
        rr.groups[key].members.push(r);
        rr.groups[key].ids.push(r.id);
      });
      // Roles with a yearly plan but nothing saved yet still get a section.
      if (typeof dutyPlan === 'object') Object.keys(dutyPlan).forEach(function (role) {
        if (!roles[role] && dutyPlanHas(role)) { roles[role] = { groups: {}, order: [] }; roleOrder.push(role); }
      });
      roleOrder.sort(function (a, b) { return a.localeCompare(b); });
      if (!roleOrder.length) {
        tabEl.innerHTML = '<div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:14px 0;">No upcoming duty assignments.</div>';
        return;
      }

      function renderGroup(role, g, gi, first) {
        var from = g.date_from ? new Date(g.date_from+'T00:00:00').toLocaleDateString('en-MY',{day:'numeric',month:'short',year:'numeric'}) : '';
        var to   = g.date_to   ? new Date(g.date_to+'T00:00:00').toLocaleDateString('en-MY',{day:'numeric',month:'short',year:'numeric'}) : '';
        var dateLabel  = from === to ? from : from + ' – ' + to;
        var isActive   = g.date_from <= today && today <= (g.date_to || g.date_from);
        var badgeCls   = isActive ? 'badge-success' : 'badge-info';
        var badgeLabel = isActive ? 'On duty now' : 'Upcoming';
        var memberNames = g.members.map(function(m){ return dutyDisplayName(m); }).join(', ');
        var delBtn = canEdit
          ? '<div style="cursor:pointer;color:var(--red-text);" onclick="event.stopPropagation();deleteDutyAssignment(\'' + escJsAttr(g.ids.join(',')) + '\',\'' + escJsAttr(role) + '\',\'' + escJsAttr(dateLabel) + '\',\'' + escJsAttr(memberNames) + '\')"><i class="ti ti-trash"></i></div>'
          : '';
        var changedTag = canEdit && typeof dutyPlanChangedTag === 'function' ? dutyPlanChangedTag(g) : '';
        // Each month starts with a full-width coloured band (green for the
        // one on duty now, grey for later ones) so months don't run together.
        return '<div style="' + (first ? '' : 'margin-top:10px;') + '">'
          + '<div class="duty-month-band' + (isActive ? ' now' : '') + '" style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0 -14px 0 -33px;padding:8px 14px 8px 33px;background:' + (isActive ? 'var(--green-bg)' : '#F1F4F3') + ';">'
          + '<div style="font-size:11.5px;font-weight:800;letter-spacing:.8px;color:' + (isActive ? 'var(--green-text)' : '#4B5A54') + ';">' + escHtml(dutyMonthLabel(g.date_from, g.date_to)) + '</div>'
          + '<div style="display:flex;align-items:center;gap:8px;">' + changedTag + '<span class="badge ' + badgeCls + '" style="background:#fff;">' + badgeLabel + '</span>' + delBtn + '</div></div>'
          + '<div style="font-size:10.5px;color:var(--text-secondary);margin:6px 0 2px;">' + dutyShortRange(g.date_from, g.date_to) + '</div>'
          + g.members.map(function(r, mi) {
            var displayName = dutyDisplayName(r);
            var pIni   = displayName.split(' ').filter(Boolean).slice(0,2).map(function(p){ return p[0].toUpperCase(); }).join('');
            var avCls  = avColors[(gi + mi) % avColors.length];
            var editBtn = canEdit
              ? '<div style="cursor:pointer;color:var(--text-secondary);margin-left:6px;" onclick="event.stopPropagation();editDutyAssignment(\'' + escJsAttr(r.id) + '\',\'' + escJsAttr(displayName) + '\',\'' + escJsAttr(r.duty_role || '') + '\',\'' + escJsAttr(r.date_from) + '\',\'' + escJsAttr(r.date_to) + '\')"><i class="ti ti-pencil"></i></div>'
              : '';
            return '<div class="person-row" style="padding:5px 0;">'
              + '<div class="avatar ' + avCls + '" style="font-size:10px;">' + pIni + '</div>'
              + '<div style="flex:1;"><div class="person-name" style="font-size:12px;">' + escHtml(displayName) + '</div></div>'
              + editBtn
              + '</div>';
          }).join('')
          + '</div>';
      }

      // This month + the next 2 show straight away; anything later sits
      // behind "Show full year" (js/duty-plan.js).
      function renderItems(role, items) {
        return items.map(function (it, i) {
          // "Take turns" plans: a purple "Round 2 starts" line above the month Turn 1 comes back.
          var round = typeof dutyPlanRoundHtml === 'function' ? dutyPlanRoundHtml(it, i === 0) : '';
          var first = i === 0 || !!round;
          return round + (it.group ? renderGroup(role, it.group, i, first) : dutyPlanCompactHtml(it, first));
        }).join('');
      }

      tabEl.innerHTML = roleOrder.map(function(role) {
        var rr = roles[role];
        var roleGroups = rr.order.map(function(k) { return rr.groups[k]; });
        var split = typeof dutyPlanSplit === 'function'
          ? dutyPlanSplit(role, roleGroups, function (m) { return dutyDisplayName({ staff_email: m.email, staff_name: m.name }); })
          : { near: roleGroups.map(function (g) { return { start: g.date_from, group: g }; }), later: [] };
        var bodyHtml = split.near.length ? renderItems(role, split.near)
          : '<div style="font-size:11.5px;color:var(--text-secondary);padding:6px 0;">Nobody on duty in the next 3 months.</div>';
        if (split.later.length) bodyHtml += dutyPlanLaterHtml(renderItems(role, split.later), split.later[split.later.length - 1].start);

        return '<div class="card" style="margin-bottom:10px;padding:0;overflow:hidden;">'
          + '<div style="display:flex;align-items:center;gap:8px;padding:12px 14px;cursor:pointer;" onclick="toggleDutySection(this)">'
          + '<i class="ti ti-chevron-right" style="font-size:11px;color:var(--text-secondary);flex-shrink:0;transition:transform .15s ease;"></i>'
          + '<div style="flex:1;font-size:12px;font-weight:600;color:var(--text-primary);">' + escHtml(role) + '</div>'
          + '</div>'
          + '<div style="display:none;padding:0 14px 12px 33px;">' + (typeof dutyPlanRotLineHtml === 'function' ? dutyPlanRotLineHtml(role).replace('class="dp-rot"', 'class="dp-rot" style="margin:0 0 10px;"') : '') + bodyHtml + '</div>'
          + '</div>';
      }).join('');
    } catch(e) {
      tabEl.innerHTML = '<div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:14px 0;">Could not load duty roster.</div>';
    }
  }
}

// Called by js/duty-plan.js after a yearly plan is saved or stopped.
function dutyPlanAfterChange() { loadDuty(); }

function toggleDutySection(headerEl) {
  var body = headerEl.nextElementSibling;
  var chev = headerEl.querySelector('.ti-chevron-right');
  var open = body.style.display !== 'block';
  body.style.display = open ? 'block' : 'none';
  if (chev) chev.style.transform = open ? 'rotate(90deg)' : 'rotate(0deg)';
}

// ── DUTY — STAFF EDIT (Duty module permission) ──
var editingDutyId = null;
var editingDutyOriginal = null;
var dutyStaffOptions = [];
var dutyStaffEmailMap = {}; // full_name -> email, captured onto duty_roster.staff_email at save time
                             // so a later profile rename can't break Faulty Complain notify (see admin.html)

// Staff Name is a picker sourced from registered accounts only (matches
// Admin's behaviour) -- not free text, so duty can't be assigned to
// someone who hasn't signed up yet. `preserveName` keeps an existing
// assignment's name selectable even if that account was later removed.
async function loadDutyStaffOptions(preserveName) {
  var sel = document.getElementById('duty-form-name');
  if (!sel) return;
  try {
    var data = await sbGet('profiles', 'role=not.in.(pending,board)&order=full_name.asc&select=full_name,email');
    dutyStaffOptions = (data || []).map(function(p){ return p.full_name; }).filter(Boolean);
    dutyStaffEmailMap = {};
    (data || []).forEach(function(p){ if (p.full_name) dutyStaffEmailMap[p.full_name] = p.email || null; });
  } catch(e) { dutyStaffOptions = []; dutyStaffEmailMap = {}; }
  var names = dutyStaffOptions.slice();
  if (preserveName && names.indexOf(preserveName) === -1) names.push(preserveName);
  sel.innerHTML = '<option value="" disabled' + (preserveName ? '' : ' selected') + '>Select staff…</option>'
    + names.map(function(n){ return '<option value="' + escHtml(n) + '">' + escHtml(n) + '</option>'; }).join('');
  if (preserveName) sel.value = preserveName;
}

async function showDutyForm() {
  editingDutyId = null;
  document.getElementById('duty-form-title').textContent = 'New Duty Assignment';
  await Promise.all([loadDutyStaffOptions(), loadDutyRoleOptions()]);
  document.getElementById('duty-form-from').value = '';
  document.getElementById('duty-form-to').value   = '';
  document.getElementById('duty-form').style.display = 'block';
  document.getElementById('duty-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function hideDutyForm() {
  document.getElementById('duty-form').style.display = 'none';
  editingDutyId = null;
  editingDutyOriginal = null;
}

async function editDutyAssignment(id, name, role, from, to) {
  if (!hasEditPermission('duty')) return;
  editingDutyId = id;
  editingDutyOriginal = { name: name, role: role, from: from, to: to };
  document.getElementById('duty-form-title').textContent = 'Edit Duty Assignment';
  await Promise.all([loadDutyStaffOptions(name), loadDutyRoleOptions(role)]);
  document.getElementById('duty-form-from').value = from;
  document.getElementById('duty-form-to').value   = to;
  document.getElementById('duty-form').style.display = 'block';
  document.getElementById('duty-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function saveDutyAssignment() {
  if (!hasEditPermission('duty')) return;
  var name = document.getElementById('duty-form-name').value.trim();
  var role = document.getElementById('duty-form-role').value.trim();
  var from = document.getElementById('duty-form-from').value;
  var to   = document.getElementById('duty-form-to').value;
  if (!name || !role || !from || !to) { alert('Please fill in staff name, duty role, and dates.'); return; }
  if (from > to) { alert('The "From" date must be before the "To" date.'); return; }
  try {
    if (editingDutyId) {
      await sbWrite('PATCH', 'duty_roster', { staff_name: name, staff_email: dutyStaffEmailMap[name] || null, duty_role: role, date_from: from, date_to: to, period: from + ' to ' + to }, 'id=eq.' + editingDutyId);
      var diffs = [];
      if (editingDutyOriginal) {
        var o = editingDutyOriginal;
        if (o.name !== name) diffs.push({ label: 'Staff', from: o.name, to: name });
        if ((o.role || 'General Duty') !== role) diffs.push({ label: 'Role', from: o.role || 'General Duty', to: role });
        if (o.from !== from || o.to !== to) diffs.push({ label: 'Dates', from: o.from + ' – ' + o.to, to: from + ' – ' + to });
      }
      if (diffs.length) logAudit('duty', editingDutyId, 'edited', role, diffs, null);
      if (diffs.length && typeof dutyPlanMarkChanged === 'function') await dutyPlanMarkChanged([editingDutyId]);
      editingDutyId = null;
      editingDutyOriginal = null;
    } else {
      await sbWrite('POST', 'duty_roster', { staff_name: name, staff_email: dutyStaffEmailMap[name] || null, duty_role: role, date_from: from, date_to: to, period: from + ' to ' + to });
    }
    hideDutyForm();
    loadDuty();
  } catch(e) { alert('Could not save duty assignment. Please try again.'); }
}

async function deleteDutyAssignment(idsStr, role, dateLabel, namesCsv) {
  if (!hasEditPermission('duty')) return;
  if (!confirm('Delete this duty assignment?')) return;
  var ids = idsStr.split(',').filter(Boolean);
  try {
    await sbWrite('DELETE', 'duty_roster', null, 'id=in.(' + ids.join(',') + ')');
    logAudit('duty', ids.join(','), 'deleted', role || 'General Duty', { role: role || 'General Duty', dates: dateLabel || '', staff: namesCsv || '' }, null);
    loadDuty();
  } catch(e) { alert('Could not delete duty assignment. Please try again.'); }
}

// ── MANAGE DUTY ROLES (Duty module permission) ──
// duty_roster.duty_role stays a plain text column (matches how the rest of
// this app avoids foreign keys) — duty_roles is just the managed list that
// the Add/Edit Duty Role dropdown is sourced from. Renaming a role here
// cascades a text update onto every duty_roster row using the old name;
// deleting is blocked while any row still references it.
var dutyRoleOptions = [];       // [{id, name}]
var dutyRoleUsageCounts = {};   // name -> count of duty_roster rows referencing it (all-time)
var editingDutyRoleId = null;

async function loadDutyRoleOptions(preserveRole) {
  try {
    dutyRoleOptions = await sbGet('duty_roles', 'order=name.asc') || [];
  } catch(e) { dutyRoleOptions = []; }
  var sel = document.getElementById('duty-form-role');
  if (!sel) return;
  var names = dutyRoleOptions.map(function(r){ return r.name; });
  if (preserveRole && names.indexOf(preserveRole) === -1) names.push(preserveRole);
  sel.innerHTML = '<option value="" disabled' + (preserveRole ? '' : ' selected') + '>Select duty role…</option>'
    + names.map(function(n){ return '<option value="' + escHtml(n) + '">' + escHtml(n) + '</option>'; }).join('');
  if (preserveRole) sel.value = preserveRole;
}

async function loadDutyRoleUsage() {
  dutyRoleUsageCounts = {};
  try {
    var rows = await sbGet('duty_roster', 'select=duty_role');
    (rows || []).forEach(function(r) {
      if (!r.duty_role) return;
      dutyRoleUsageCounts[r.duty_role] = (dutyRoleUsageCounts[r.duty_role] || 0) + 1;
    });
  } catch(e) {}
}

function toggleDutyRolesPanel() {
  if (!hasEditPermission('dutyRoles')) return;
  var panel = document.getElementById('duty-roles-panel');
  if (!panel) return;
  var open = panel.style.display !== 'block';
  panel.style.display = open ? 'block' : 'none';
  if (open) {
    editingDutyRoleId = null;
    document.getElementById('duty-role-new-name').value = '';
    refreshDutyRolesPanel();
  }
}

async function refreshDutyRolesPanel() {
  var listEl = document.getElementById('duty-roles-list');
  if (!listEl) return;
  listEl.innerHTML = '<div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:8px 0;">Loading…</div>';
  await Promise.all([loadDutyRoleOptions(), loadDutyRoleUsage()]);
  if (!dutyRoleOptions.length) {
    listEl.innerHTML = '<div style="font-size:12px;color:var(--text-secondary);text-align:center;padding:8px 0;">No duty roles yet — add one below.</div>';
    return;
  }
  listEl.innerHTML = dutyRoleOptions.map(function(r) {
    if (editingDutyRoleId === r.id) {
      return '<div style="display:flex;gap:6px;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">'
        + '<input class="book-form-input" type="text" id="duty-role-rename-input" value="' + escHtml(r.name) + '" style="flex:1;">'
        + '<button class="book-btn-primary" style="flex:none;width:auto;padding:0 12px;margin-bottom:0;" onclick="saveDutyRoleRename(' + r.id + ',\'' + escJsAttr(r.name) + '\')">Save</button>'
        + '</div>';
    }
    var count = dutyRoleUsageCounts[r.name] || 0;
    var canDelete = count === 0;
    var countLabel = count + ' duty assignment' + (count === 1 ? '' : 's');
    var delTitle = canDelete ? 'Delete' : 'Used in ' + countLabel + ' — reassign or delete those first';
    return '<div style="padding:8px 0;border-bottom:1px solid var(--border);">'
      + '<div style="display:flex;align-items:center;gap:10px;">'
      + '<div style="flex:1;font-size:13px;color:var(--text-primary);font-weight:500;">' + escHtml(r.name) + '</div>'
      + '<div style="cursor:pointer;color:var(--text-secondary);" onclick="startRenameDutyRole(' + r.id + ')" title="Rename"><i class="ti ti-pencil"></i></div>'
      + '<div style="color:' + (canDelete ? 'var(--red-text)' : 'var(--text-light)') + ';cursor:' + (canDelete ? 'pointer' : 'not-allowed') + ';" title="' + escHtml(delTitle) + '"'
      + (canDelete ? ' onclick="deleteDutyRole(' + r.id + ',\'' + escJsAttr(r.name) + '\')"' : '')
      + '><i class="ti ti-trash"></i></div>'
      + '</div>'
      + (count > 0 ? '<div style="font-size:10.5px;color:var(--text-light);margin-top:2px;">Used in ' + countLabel + '</div>' : '')
      + '</div>';
  }).join('');
}

function startRenameDutyRole(id) {
  if (!hasEditPermission('dutyRoles')) return;
  editingDutyRoleId = id;
  refreshDutyRolesPanel();
}

async function saveDutyRoleRename(id, oldName) {
  if (!hasEditPermission('dutyRoles')) return;
  var input = document.getElementById('duty-role-rename-input');
  var newName = input ? input.value.trim() : '';
  if (!newName) { alert('Please enter a role name.'); return; }
  if (newName === oldName) { editingDutyRoleId = null; refreshDutyRolesPanel(); return; }
  if (dutyRoleOptions.some(function(r){ return r.id !== id && r.name.toLowerCase() === newName.toLowerCase(); })) {
    alert('A duty role with that name already exists.'); return;
  }
  try {
    await sbWrite('PATCH', 'duty_roles', { name: newName }, 'id=eq.' + id);
    await sbWrite('PATCH', 'duty_roster', { duty_role: newName }, 'duty_role=eq.' + encodeURIComponent(oldName));
    if (typeof dutyPlanRenameRole === 'function') await dutyPlanRenameRole(oldName, newName);
    logAudit('duty', String(id), 'edited', newName, [{ label: 'Role name', from: oldName, to: newName }], null);
  } catch(e) { alert('Could not rename duty role. Please try again.'); return; }
  editingDutyRoleId = null;
  await refreshDutyRolesPanel();
  loadDuty();
}

async function deleteDutyRole(id, name) {
  if (!hasEditPermission('dutyRoles')) return;
  if ((dutyRoleUsageCounts[name] || 0) > 0) return;
  if (!confirm('Delete the duty role "' + name + '"?')) return;
  try {
    await sbWrite('DELETE', 'duty_roles', null, 'id=eq.' + id);
    logAudit('duty', String(id), 'deleted', name, { role: name }, null);
  } catch(e) { alert('Could not delete duty role. Please try again.'); return; }
  refreshDutyRolesPanel();
}

async function addDutyRole() {
  if (!hasEditPermission('dutyRoles')) return;
  var input = document.getElementById('duty-role-new-name');
  var name = input ? input.value.trim() : '';
  if (!name) { alert('Please enter a role name.'); return; }
  if (dutyRoleOptions.some(function(r){ return r.name.toLowerCase() === name.toLowerCase(); })) {
    alert('A duty role with that name already exists.'); return;
  }
  try {
    await sbWrite('POST', 'duty_roles', { name: name });
  } catch(e) { alert('Could not add duty role. Please try again.'); return; }
  input.value = '';
  refreshDutyRolesPanel();
}

// ── one-tap.js — stop a double tap from saving something twice ──
// Shared by index.html and admin.html (loaded last, once every save
// function exists). Each listed save runs once at a time: a second tap
// with the same details while the first is still saving gets the same
// result instead of a second record. The tapped button is greyed out
// until it finishes. A name the page doesn't have is skipped.
(function () {
  var SAVES = [
    // staff app
    'submitFaultyComplaint', 'saveEstateTrip', 'saveBackfillEntry', 'convertReminder',
    'saveStaffEvent', 'saveAnnouncementImpl', 'saveDutyAssignment', 'addDutyRole',
    'addFcOption', 'fcpAddNote', 'tpStartDue',
    // admin
    'saveEstateTripDb', 'addDutyRoleAdmin', 'saveDuty', 'publishToDb', 'adminConvertReminder',
    'adminSaveBackfillEntry', 'saveEvent', 'dpReplacePlan'
  ];
  function keyOf(name, args) {
    try { return name + '|' + JSON.stringify(Array.prototype.slice.call(args)); } catch (e) { return name; }
  }
  var running = {};
  SAVES.forEach(function (name) {
    var fn = window[name];
    if (typeof fn !== 'function' || fn.__oneTap) return;
    var wrapped = function () {
      var key = keyOf(name, arguments);
      if (running[key]) return running[key];
      var ev = window.event, btn = ev && ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (btn && btn.disabled) btn = null;
      if (btn) { btn.disabled = true; btn.style.opacity = '0.6'; }
      var p;
      try { p = Promise.resolve(fn.apply(this, arguments)); } catch (e) { p = Promise.reject(e); }
      running[key] = p;
      var done = function () { delete running[key]; if (btn) { btn.disabled = false; btn.style.opacity = ''; } };
      p.then(done, done);
      return p;
    };
    wrapped.__oneTap = true;
    window[name] = wrapped;
  });
})();

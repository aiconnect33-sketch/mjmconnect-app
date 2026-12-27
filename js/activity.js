// ── 👀 Last active (staff app + admin page) ──
// Notes on the person's profile when they last used MJMConnect and on which
// device (profiles.last_active_at / last_device, docs/staff-activity.sql),
// for admin → Staff Activity (Super Admin only). Sent when the app opens,
// comes back to the front, or is used (tap / key), at most once every 15
// minutes per device. Which screens they look at is not recorded. Does
// nothing before the SQL is run.
(function () {
  var EVERY = 15 * 60 * 1000, KEY = 'mjm_active_sent', busy = false;
  function device() {
    var ua = navigator.userAgent || '';
    var phone = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (!phone) return 'laptop';
    var installed = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    return installed ? 'app' : 'browser';
  }
  function ping() {
    if (busy || document.visibilityState === 'hidden' || typeof SURL === 'undefined') return;
    var u; try { u = JSON.parse(localStorage.getItem('mjm_user') || 'null'); } catch (e) { u = null; }
    if (!u || !u.email || u.role === 'pending') return;
    var k = KEY + '_' + String(u.email).toLowerCase(), last = 0;
    try { last = parseInt(localStorage.getItem(k), 10) || 0; } catch (e) {}
    var now = Date.now();
    if (now - last < EVERY && now >= last) return;
    busy = true;
    try { localStorage.setItem(k, String(now)); } catch (e) {}
    fetch(SURL + '/rest/v1/profiles?email=eq.' + encodeURIComponent(u.email), {
      method: 'PATCH',
      headers: { apikey: SKEY, Authorization: 'Bearer ' + SKEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ last_active_at: new Date(now).toISOString(), last_device: device() })
    }).catch(function () {}).finally(function () { busy = false; });
  }
  window.activityPing = ping;
  document.addEventListener('DOMContentLoaded', function () { setTimeout(ping, 1500); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') ping(); });
  window.addEventListener('focus', ping);
  document.addEventListener('pointerdown', ping, true);
  document.addEventListener('keydown', ping, true);
})();

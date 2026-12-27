// ── 🚶 "You're still out" reminders (staff app and admin page) ──
// Staff often forget to tap I'm Back because nothing in the app says
// they're still out unless they open Time Off. While a personal Time Off or
// an Out for Work is open:
//   · an amber bar sits under the header on every screen, with I'm Back;
//   · opening the app 20+ minutes after going out asks "Are you back?"
//     (once each time the app is opened or brought back);
//   · the app icon shows a badge (where the phone supports it);
//   · the round button (js/attendance.js) shows I'm Back even if they
//     haven't clocked in.
// I'm Back here does exactly what the Time Off screen's button does
// (timeInNow / adminTimeInNow / woTimeIn), so the office check, the remark
// and the 2h / 4h limits all still apply. Past 2 hours it opens Time Off
// instead, where the cancellation / "Ask HR" options are.
// A trip waiting for HR to fix its Time In doesn't count: they're back.
// The 50-minute push ("Tap I'm Back before … to keep it at 1h") is step 13
// of the work-outing-reminders Edge Function.

(function () {
  var SO = { out: null, timer: null, renderTimer: null, popShown: false, busy: false };
  var POP_AFTER_MIN = 20, TRIP_CAP_MIN = 120;

  function me() { try { return JSON.parse(localStorage.getItem('mjm_user') || '{}') || {}; } catch (e) { return {}; } }
  function isAdminPage() { return !!document.getElementById('screen-timeoffreport'); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function clock(d) { d = new Date(d); var h = d.getHours(); return (h % 12 || 12) + ':' + pad(d.getMinutes()) + ' ' + (h >= 12 ? 'PM' : 'AM'); }
  // Whole clock minutes, ignoring seconds (same as timeoffMinutesBetween).
  function minsSince(t) { var a = new Date(t), b = new Date(); a.setSeconds(0, 0); b.setSeconds(0, 0); return Math.max(0, Math.round((b - a) / 60000)); }
  function dur(m) { var h = Math.floor(m / 60), r = m % 60; return h ? h + 'h ' + pad(r) + 'm' : r + 'm'; }
  function charged(m) { return Math.max(1, Math.ceil(m / 60)) + 'h'; }

  var CSS = ''
    + '.so-bar{display:flex;align-items:center;gap:10px;background:#FFF4D6;border-bottom:1px solid #F0D58A;padding:9px 14px;flex-shrink:0;position:relative;z-index:5;cursor:pointer}'
    + '.so-bar.so-red{background:#FDECEC;border-bottom-color:#F0C4C4}'
    + '.so-dot{width:9px;height:9px;border-radius:50%;background:#E08A00;flex-shrink:0;animation:soPulse 1.6s infinite}'
    + '.so-red .so-dot{background:#C0392B}'
    + '@keyframes soPulse{0%{box-shadow:0 0 0 0 rgba(224,138,0,.6)}70%{box-shadow:0 0 0 8px rgba(224,138,0,0)}100%{box-shadow:0 0 0 0 rgba(224,138,0,0)}}'
    + '@media (prefers-reduced-motion: reduce){.so-dot{animation:none}}'
    + '.so-t{flex:1;min-width:0;font-size:12.5px;color:#6B4A00;line-height:1.3}'
    + '.so-red .so-t{color:#7A1F1F}'
    + '.so-t b{font-weight:800;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.so-btn{border:none;background:#0F6E5C;color:#fff;font:inherit;font-size:12px;font-weight:800;border-radius:9px;padding:8px 11px;white-space:nowrap;cursor:pointer;flex-shrink:0}'
    + '.so-red .so-btn{background:#A32D2D}'
    + '.so-pop-bg{position:fixed;inset:0;background:rgba(8,38,32,.55);z-index:9998}'
    + '.so-pop{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:360px;max-width:calc(100vw - 32px);box-sizing:border-box;z-index:9999;background:#fff;border-radius:20px;padding:22px 20px 16px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.3);color:#111C18}'
    + '.so-pop .e{font-size:40px}.so-pop .tt{font-size:18px;font-weight:800;margin-top:6px}'
    + '.so-pop .s{font-size:13px;color:#555;margin:6px 0 4px;line-height:1.5}'
    + '.so-pop .c{display:inline-block;font-size:12px;font-weight:800;color:#1F63B0;background:#E6EEFB;border-radius:20px;padding:5px 12px;margin:8px 0 16px}'
    + '.so-pop .c.r{color:#A32D2D;background:#FDECEC}'
    + '.so-pop button{width:100%;border:none;border-radius:12px;padding:13px;font:inherit;font-weight:800;font-size:14.5px;cursor:pointer}';

  function injectCss() {
    if (document.getElementById('so-css')) return;
    var st = document.createElement('style'); st.id = 'so-css'; st.textContent = CSS; document.head.appendChild(st);
  }

  async function req(path) {
    var res = await fetch(SURL + '/rest/v1/' + path, { headers: { apikey: SKEY, Authorization: 'Bearer ' + SKEY } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  // What's open right now: { kind: 'personal'|'work', rec }.
  async function findOut(email) {
    var now = encodeURIComponent(new Date().toISOString());
    try {
      var w = typeof woMyOpenOuting === 'function' ? await woMyOpenOuting(email) : null;
      if (w) return { kind: 'work', rec: w };
    } catch (e) {}
    try {
      var p = await req('time_off_records?staff_email=eq.' + encodeURIComponent(email) + '&time_in=is.null&entry_type=neq.voided&entry_type=neq.cancel_pending&time_out=lte.' + now + '&order=time_out.desc&limit=3');
      var r = (p || []).find(function (x) { return x.fix_status !== 'pending' && !x.cancel_requested_at; });
      if (r) return { kind: 'personal', rec: r };
    } catch (e) {}
    return null;
  }

  function info() {
    var o = SO.out; if (!o) return null;
    var m = minsSince(o.rec.time_out), work = o.kind === 'work';
    return {
      mins: m, work: work, over: !work && m > TRIP_CAP_MIN,
      what: work ? (o.rec.purpose || o.rec.destination || 'Out for work') : (o.rec.reason || 'Time Off'),
      since: clock(o.rec.time_out)
    };
  }

  function renderBar() {
    var bar = document.getElementById('so-bar'), i = info();
    if (!i) { if (bar) bar.remove(); return; }
    injectCss();
    if (!bar) {
      var anchor = document.querySelector('.screen-body');
      if (!anchor) return;
      bar = document.createElement('div'); bar.id = 'so-bar'; bar.setAttribute('role', 'status');
      bar.onclick = function (e) { if (!e.target.closest('.so-btn')) soOpenTimeOff(); };
      anchor.parentNode.insertBefore(bar, anchor);
    }
    bar.className = 'so-bar' + (i.over ? ' so-red' : '');
    var title = i.work ? '💼 Out for work · ' + esc(i.what) : i.over ? '⚠ Out over 2 hours · ' + esc(i.what) : '🚶 You’re out · ' + esc(i.what);
    var line = 'Since ' + i.since + ' · ' + dur(i.mins) + (i.work ? '' : i.over ? ' · open Time Off' : ' · ' + charged(i.mins) + ' so far');
    bar.innerHTML = '<span class="so-dot"></span><div class="so-t"><b>' + title + '</b>' + line + '</div>'
      + '<button type="button" class="so-btn" onclick="soImBack()">' + (i.over ? 'Open' : '✓ I’m Back') + '</button>';
  }

  function setBadge(on) {
    try {
      if (on && navigator.setAppBadge) navigator.setAppBadge(1).catch(function () {});
      else if (!on && navigator.clearAppBadge) navigator.clearAppBadge().catch(function () {});
    } catch (e) {}
  }

  function closePop() { ['so-pop-bg', 'so-pop'].forEach(function (id) { var e = document.getElementById(id); if (e) e.remove(); }); }
  function maybePop() {
    var i = info();
    if (!i || SO.popShown || document.hidden || i.mins < POP_AFTER_MIN || document.getElementById('so-pop')) return;
    if (document.querySelector('#screen-timeoff.active')) return; // the Time Off banner already says it
    if (document.getElementById('bday-gift')) { setTimeout(maybePop, 4000); return; } // after the birthday wish
    SO.popShown = true;
    injectCss();
    var bg = document.createElement('div'); bg.id = 'so-pop-bg'; bg.className = 'so-pop-bg'; bg.onclick = closePop;
    var p = document.createElement('div'); p.id = 'so-pop'; p.className = 'so-pop'; p.setAttribute('role', 'dialog');
    var head = i.work ? 'You’re still out for work' : 'You’re still on Time Off';
    var chip = i.work ? '' : i.over
      ? '<div class="c r">⚠ Over the 2-hour limit</div>'
      : '<div class="c">⏱ ' + charged(i.mins) + ' will be charged if you’re back now</div>';
    p.innerHTML = '<div class="e">' + (i.work ? '💼' : '🚶') + '</div><div class="tt">Are you back?</div>'
      + '<div class="s">' + head + '<br><b>' + esc(i.what) + '</b> · since ' + i.since + ' (' + dur(i.mins) + ')</div>'
      + (chip || '<div style="height:14px;"></div>')
      + (i.over
        ? '<button style="background:#A32D2D;color:#fff;margin-bottom:8px;" onclick="soClosePop();soOpenTimeOff()">Open Time Off</button>'
        : '<button style="background:#0F6E5C;color:#fff;margin-bottom:8px;" onclick="soClosePop();soImBack()">✓ Yes, I’m back</button>')
      + '<button style="background:#F1F4F3;color:#333;" onclick="soClosePop()">Still out</button>';
    document.body.appendChild(bg); document.body.appendChild(p);
  }

  async function refresh() {
    var u = me();
    if (!u.email || typeof SURL === 'undefined') { SO.out = null; renderBar(); return; }
    SO.out = await findOut(u.email);
    renderBar();
    setBadge(!!SO.out);
    if (!SO.out) closePop(); else maybePop();
    clearTimeout(SO.timer);
    SO.timer = setTimeout(refresh, SO.out ? 60000 : 180000);
    clearInterval(SO.renderTimer);
    if (SO.out) SO.renderTimer = setInterval(renderBar, 30000);
  }

  function soOpenTimeOff() {
    var side = SO.out && SO.out.kind === 'work' ? 'work' : 'personal';
    if (typeof attOpenTimeOff === 'function') return attOpenTimeOff(side);
    if (isAdminPage()) { if (typeof switchTabByName === 'function') switchTabByName('timeoff'); }
    else { if (typeof switchNav === 'function') switchNav('timeoff'); if (typeof loadTimeOff === 'function') loadTimeOff(); }
  }

  async function soImBack() {
    if (SO.busy) return;
    var i = info(); if (!i) return;
    if (i.over) return soOpenTimeOff();
    SO.busy = true;
    try {
      if (i.work) { if (typeof woTimeIn === 'function') await woTimeIn(SO.out.rec.id); }
      else {
        var fn = isAdminPage() ? window.adminTimeInNow : window.timeInNow;
        if (typeof fn === 'function') await fn(SO.out.rec.id);
      }
    } finally { SO.busy = false; }
    later();
    if (typeof attReload === 'function') setTimeout(attReload, 700);
  }

  window.soImBack = soImBack;
  window.soOpenTimeOff = soOpenTimeOff;
  window.soClosePop = closePop;
  window.soRefresh = refresh;
  window.soIsOut = function () { return !!SO.out; };

  var laterT = null;
  function later() { clearTimeout(laterT); laterT = setTimeout(refresh, 800); }

  // Follow Time In / Time Out done anywhere else in the app.
  function after(name) {
    var f = window[name];
    if (typeof f !== 'function' || f.__so) return;
    var w = function () { var r = f.apply(this, arguments); later(); return r; };
    w.__so = true; window[name] = w;
  }

  function start() {
    ['loadTimeOff', 'woAfterChange', 'attReload'].forEach(after);
    setTimeout(refresh, 1200);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { SO.popShown = false; closePop(); }
    else refresh();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

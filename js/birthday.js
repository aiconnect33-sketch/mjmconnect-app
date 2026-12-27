// ── 🎂 Birthday wish (staff app + admin page) ──
// On the person's birthday (profiles.birth_day / birth_month, set by HR in
// admin -> Staff Directory; docs/staff-directory-birthday.sql):
//  - the first time they open the app that day (with the app left open:
//    within 5 minutes of midnight, or of HR setting the date): a gift box
//    drops in, shakes and opens with party poppers, and the wish rises out ("Thank you! 💚"
//    closes it). Shown once: birthday_wished_on is saved, so a second phone
//    or signing in again doesn't repeat it, and it tells the 6 AM
//    notification not to send. Phones set to reduce motion skip the
//    animation;
//  - all day: the Home greeting says "Happy Birthday," and a birthday card
//    sits at the top of Home.
// 29 Feb birthdays are celebrated on 28 Feb in other years. Nothing happens
// before the SQL is run (the columns don't exist yet).

var BDAY_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function bdayIsOn(day, month, date) {
  if (!day || !month) return false;
  var d = date || new Date(), m = d.getMonth() + 1, dd = d.getDate();
  if (month === m && day === dd) return true;
  var leap = new Date(d.getFullYear(), 1, 29).getMonth() === 1;
  return day === 29 && month === 2 && !leap && m === 2 && dd === 28;
}
function bdayYmd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function bdayEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

var BDAY_CSS = ''
  + '.bd-card{position:relative;overflow:hidden;border-radius:16px;padding:16px 70px 15px 16px;margin:4px 0 12px;color:#fff;background:linear-gradient(135deg,#0F6E5C 0%,#1E9E7E 55%,#E9A23B 140%);box-shadow:0 6px 18px rgba(15,110,92,.25);animation:bdIn .5s ease both}'
  + '@keyframes bdIn{from{opacity:0;transform:translateY(-8px)}}'
  + '.bd-card .bd-t{font-size:18px;font-weight:800;letter-spacing:-.2px}'
  + '.bd-card .bd-s{font-size:12.5px;opacity:.92;margin-top:4px;line-height:1.45}'
  + '.bd-card .bd-cake{position:absolute;right:14px;top:50%;transform:translateY(-50%);font-size:44px}'
  + '.bd-card .bd-dot{position:absolute;border-radius:50%;background:rgba(255,255,255,.16)}'
  + '.bx-dim{position:fixed;inset:0;background:rgba(8,38,32,.82);z-index:10000;display:flex;align-items:center;justify-content:center;flex-direction:column;animation:bxFade .3s ease}'
  + '@keyframes bxFade{from{opacity:0}}'
  + '.bx-gift{position:relative;width:150px;height:130px;animation:bxDrop .7s cubic-bezier(.3,1.6,.5,1) both}'
  + '.bx-gift .body{position:absolute;bottom:0;left:8px;right:8px;height:92px;background:#E5484D;border-radius:6px}'
  + '.bx-gift .lid{position:absolute;top:18px;left:0;right:0;height:30px;background:#F25C54;border-radius:6px}'
  + '.bx-gift .rib{position:absolute;top:0;bottom:0;left:50%;margin-left:-11px;width:22px;background:#FFD166}'
  + '.bx-gift .bow{position:absolute;top:-8px;left:50%;margin-left:-34px;width:68px;height:30px}'
  + '.bx-gift .bow:before,.bx-gift .bow:after{content:"";position:absolute;top:0;width:30px;height:26px;border:7px solid #FFD166;border-radius:50% 50% 0 50%}'
  + '.bx-gift .bow:before{left:0;transform:rotate(-20deg)}.bx-gift .bow:after{right:0;border-radius:50% 50% 50% 0;transform:rotate(20deg)}'
  + '.bx-gift.shake{animation:bxShake .45s ease 2}'
  + '.bx-gift.open .lid{animation:bxLid .7s ease-out forwards}'
  + '@keyframes bxDrop{from{transform:translateY(-70vh)}}'
  + '@keyframes bxShake{0%,100%{transform:rotate(0)}25%{transform:rotate(-8deg)}75%{transform:rotate(8deg)}}'
  + '@keyframes bxLid{to{transform:translate(40px,-160px) rotate(35deg);opacity:0}}'
  + '.bx-card{background:#fff;border-radius:20px;padding:22px 22px 18px;width:280px;max-width:86vw;box-sizing:border-box;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.3);animation:bxRise .6s cubic-bezier(.3,1.4,.5,1) both}'
  + '@keyframes bxRise{from{transform:translateY(80px) scale(.6);opacity:0}}'
  + '.bx-card .t{font-size:22px;font-weight:800;color:#0F6E5C;margin-top:4px;line-height:1.2}'
  + '.bx-card .s{font-size:13px;color:#555;margin:8px 0 16px;line-height:1.5}'
  + '.bx-card button{width:100%;border:none;border-radius:12px;padding:12px;background:#0F6E5C;color:#fff;font:inherit;font-weight:800;font-size:14px;cursor:pointer}'
  + '.bx-lead{color:#fff;font-weight:800;margin-top:18px;font-size:14px}'
  + '.bd-glow{animation:bdGlow 1.6s ease-in-out 3}'
  + '@keyframes bdGlow{50%{text-shadow:0 0 14px rgba(255,209,102,.95),0 0 2px #fff}}';

function bdayStyle() {
  if (document.getElementById('bday-css')) return;
  var st = document.createElement('style'); st.id = 'bday-css'; st.textContent = BDAY_CSS;
  document.head.appendChild(st);
}

// Confetti on a canvas over everything; removes itself when done.
function bdayConfetti() {
  var COLS = ['#F25C54', '#F7B32B', '#1E9E7E', '#4F8DF5', '#B86BE0', '#FF8FB1', '#FFD166'];
  var c = document.createElement('canvas'), W = innerWidth, H = innerHeight, k = Math.min(2, window.devicePixelRatio || 1);
  c.width = W * k; c.height = H * k;
  c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:10001';
  document.body.appendChild(c);
  var g = c.getContext('2d'); g.scale(k, k);
  var P = [], run = true;
  function tick() {
    g.clearRect(0, 0, W, H);
    for (var i = 0; i < P.length; i++) {
      var p = P[i];
      p.vy += p.g; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life--;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.globalAlpha = Math.max(0, Math.min(1, p.life / 40)); g.fillStyle = p.c;
      if (p.k === 0) g.fillRect(-p.s / 2, -p.s * 0.3, p.s, p.s * 0.6);
      else if (p.k === 1) { g.beginPath(); g.arc(0, 0, p.s / 2.6, 0, 7); g.fill(); }
      else { g.font = p.s * 1.6 + 'px serif'; g.fillText(p.e, -p.s / 2, p.s / 2); }
      g.restore();
    }
    P = P.filter(function (p) { return p.life > 0 && p.y < H + 40; });
    if (run || P.length) requestAnimationFrame(tick); else c.remove();
  }
  requestAnimationFrame(tick);
  return {
    burst: function (x, y, n, ang, spread, speed, emoji, grav) {
      for (var i = 0; i < n; i++) {
        var a = (ang + (Math.random() - 0.5) * spread) * Math.PI / 180, v = speed * (0.55 + Math.random() * 0.6);
        P.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: grav || 0.22, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3,
          s: 6 + Math.random() * 6, c: COLS[i % COLS.length], k: emoji && Math.random() < 0.25 ? 2 : (Math.random() < 0.7 ? 0 : 1),
          e: emoji ? emoji[i % emoji.length] : '', life: 150 + Math.random() * 60 });
      }
    },
    stop: function () { run = false; }
  };
}

// The gift box, then party poppers from both bottom corners, then the wish.
function bdayGift(name, onDone) {
  bdayStyle();
  var d = document.createElement('div'); d.className = 'bx-dim'; d.id = 'bday-gift';
  d.innerHTML = '<div class="bx-gift"><div class="body"><div class="rib"></div></div><div class="lid"><div class="rib"></div><div class="bow"></div></div></div>'
    + '<div class="bx-lead">Something for you, ' + bdayEsc(name) + '…</div>';
  document.body.appendChild(d);
  var box = d.querySelector('.bx-gift');
  setTimeout(function () { box.classList.add('shake'); }, 800);
  setTimeout(function () {
    box.classList.remove('shake'); box.classList.add('open');
    var r = box.getBoundingClientRect(), c = bdayConfetti(), W = innerWidth, H = innerHeight;
    c.burst(r.left + r.width / 2, r.top + 30, 140, -90, 70, 15, ['🎈', '⭐']);
    c.burst(0, H - 60, 100, -62, 30, 20); c.burst(W, H - 60, 100, -118, 30, 20);
    setTimeout(function () { c.burst(0, H - 60, 80, -55, 30, 18); c.burst(W, H - 60, 80, -125, 30, 18); }, 700);
    setTimeout(function () { for (var i = 0; i < 8; i++) c.burst(W * (i + 0.5) / 8, -10, 5, 90, 40, 2, ['🎈', '🎉', '⭐'], 0.05); }, 1300);
    setTimeout(function () { c.stop(); }, 1500);
    setTimeout(function () {
      d.innerHTML = '<div class="bx-card"><div style="font-size:46px;">🎂</div><div class="t">Happy Birthday, ' + bdayEsc(name) + '!</div>'
        + '<div class="s">Wishing you a wonderful day ahead, filled with joy and laughter. 🎉</div><button type="button">Thank you! 💚</button></div>';
      d.querySelector('button').onclick = function () { d.remove(); if (onDone) onDone(); };
    }, 450);
  }, 1800);
}

// Home: greeting + card, for the whole day.
function bdayPaintHome(name) {
  bdayStyle();
  var hi = document.getElementById('greet-date-text');
  if (hi) hi.textContent = 'Happy Birthday,';
  var wave = document.querySelector('.wave-emoji');
  if (wave) wave.textContent = '🎂';
  var sub = document.querySelector('.greet-sub');
  if (sub) sub.textContent = 'Enjoy your special day!';
  var wrap = document.querySelector('.home-content-wrap');
  if (wrap && !document.getElementById('bd-home-card')) {
    wrap.insertAdjacentHTML('afterbegin', '<div class="bd-card" id="bd-home-card"><span class="bd-dot" style="width:90px;height:90px;right:-20px;top:-30px;"></span><span class="bd-dot" style="width:40px;height:40px;right:70px;bottom:-14px;"></span>'
      + '<div class="bd-t">Happy Birthday, ' + bdayEsc(name) + '! 🎉</div><div class="bd-s">Wishing you a wonderful day ahead, filled with joy and laughter.</div><span class="bd-cake">🎂</span></div>');
  }
}

// Undo the Home greeting/card once the birthday is over (app left open
// past midnight) or HR changed the date.
var bdayOrig = null;
function bdayUnpaint() {
  var card = document.getElementById('bd-home-card');
  if (card) card.remove();
  if (!bdayOrig) return;
  var hi = document.getElementById('greet-date-text'), wave = document.querySelector('.wave-emoji'), sub = document.querySelector('.greet-sub');
  if (hi) hi.textContent = new Date().toLocaleDateString('en-MY', { weekday: 'long', day: 'numeric', month: 'short' });
  if (wave) wave.textContent = bdayOrig.wave;
  if (sub) sub.textContent = bdayOrig.sub;
  bdayOrig = null;
}

// Checks on open, on coming back to the app, and every 5 minutes while it
// stays open, so a computer that keeps MJMConnect on screen all day still
// gets the wish (also after midnight, or when HR sets the date that day).
// The gift box waits while the app is in the background or someone is
// typing, and shows once per day.
var bdayDoneFor = '', bdayBusy = false;
async function bdayCheck() {
  var u; try { u = JSON.parse(localStorage.getItem('mjm_user') || 'null'); } catch (e) { u = null; }
  if (!u || !u.email || u.role === 'pending' || typeof SURL === 'undefined') return;
  var now = new Date(), today = bdayYmd(now);
  if (bdayDoneFor === today || bdayBusy) return;
  bdayBusy = true;
  try { await bdayRun(u, now, today); } finally { bdayBusy = false; }
}
async function bdayRun(u, now, today) {
  var row;
  try {
    var res = await fetch(SURL + '/rest/v1/profiles?email=eq.' + encodeURIComponent(u.email) + '&select=full_name,birth_day,birth_month,birthday_wished_on',
      { headers: { apikey: SKEY, Authorization: 'Bearer ' + SKEY } });
    if (!res.ok) return; // SQL not run yet
    row = (await res.json())[0];
  } catch (e) { return; }
  if (!row || !bdayIsOn(row.birth_day, row.birth_month, now)) { bdayUnpaint(); return; }
  var name = row.full_name || u.name || '';
  if (!bdayOrig) {
    var wave = document.querySelector('.wave-emoji'), sub = document.querySelector('.greet-sub');
    bdayOrig = { wave: wave ? wave.textContent : '', sub: sub ? sub.textContent : '' };
  }
  bdayPaintHome(name);
  var seenKey = 'mjm_bday_seen_' + today, seen = false;
  try { seen = !!localStorage.getItem(seenKey); } catch (e) {}
  if (seen || row.birthday_wished_on === today) { bdayDoneFor = today; return; }
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!calm) {
    // Wait for a moment they'll see it: app in front, nobody typing.
    if (document.visibilityState === 'hidden') return;
    if (typeof hasUnsavedInput === 'function' && hasUnsavedInput()) return;
    if (document.getElementById('bday-gift')) return;
  }
  bdayDoneFor = today;
  try { localStorage.setItem(seenKey, '1'); } catch (e) {}
  fetch(SURL + '/rest/v1/profiles?email=eq.' + encodeURIComponent(u.email), {
    method: 'PATCH', headers: { apikey: SKEY, Authorization: 'Bearer ' + SKEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ birthday_wished_on: today })
  }).catch(function () {});
  if (calm) return;
  bdayGift(name, function () {
    var n = document.getElementById('greet-name-text');
    if (n) { n.classList.remove('bd-glow'); void n.offsetWidth; n.classList.add('bd-glow'); }
  });
}

document.addEventListener('DOMContentLoaded', function () { setTimeout(bdayCheck, 700); });
// Brought back to the front / left open all day or overnight.
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') bdayCheck(); });
window.addEventListener('focus', function () { bdayCheck(); });
setInterval(bdayCheck, 5 * 60 * 1000);

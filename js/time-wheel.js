// ── Time wheel ──
// Every time field in the app (staff app and admin page) opens the same
// scrolling wheel -- hour · minute · AM/PM, minutes in 5s -- instead of the
// phone's own picker (Android's clock face, iPhone's wheel, desktop's
// spinner), so it looks and works the same everywhere.
//
// It works on the existing <input type="time"> fields without changing the
// code that uses them: each one is turned into a text field that SHOWS
// "10:15 AM" while its .value still reads and writes "10:15" (24h), exactly
// like a time input. Fields added later (Out for Work, Change booking…)
// are picked up automatically. After Done, the field fires "input" and
// "change", so oninput / onchange handlers run as before.
//
// On a computer the time can also be typed ("10:15", "2:30 pm", "1430").
(function () {
  var STEP = 5;          // minutes
  var ROW = 38;          // px per wheel row
  var nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  function pad(n) { return String(n).padStart(2, '0'); }

  // "10:15" / "10:15:00" / "10:15 AM" / "2:30pm" / "1430" -> "HH:MM" (or '').
  function toHHMM(text) {
    var s = String(text || '').trim().toLowerCase();
    if (!s) return '';
    var m = /^(\d{1,2})(?::|\.)?(\d{2})(?::\d{2})?\s*(am|pm|a|p)?$/.exec(s.replace(/\s+/g, ' '));
    if (!m) return '';
    var h = parseInt(m[1], 10), mi = parseInt(m[2], 10), ap = m[3];
    if (mi > 59) return '';
    if (ap) {
      if (h < 1 || h > 12) return '';
      if (ap[0] === 'p' && h !== 12) h += 12;
      if (ap[0] === 'a' && h === 12) h = 0;
    } else if (h > 23) return '';
    return pad(h) + ':' + pad(mi);
  }
  // "14:30" -> "2:30 PM".
  function toDisplay(hhmm) {
    if (!hhmm) return '';
    var p = hhmm.split(':'), h = parseInt(p[0], 10);
    return (h % 12 || 12) + ':' + p[1] + ' ' + (h >= 12 ? 'PM' : 'AM');
  }

  function enhance(el) {
    if (el.dataset.tw) return;
    var start = nativeValue.get.call(el);
    el.dataset.tw = '1';
    el.type = 'text';
    el.setAttribute('autocomplete', 'off');
    if (!el.placeholder) el.placeholder = 'Select time';
    if (coarse) { el.readOnly = true; el.setAttribute('inputmode', 'none'); }
    el.classList.add('tw-field');
    Object.defineProperty(el, 'value', {
      configurable: true,
      get: function () { return toHHMM(nativeValue.get.call(this)); },
      set: function (v) { nativeValue.set.call(this, toDisplay(toHHMM(v))); }
    });
    el.value = start;
    // Typed on a computer: tidy it up to "10:15 AM" when leaving the field.
    el.addEventListener('blur', function () {
      delete el.dataset.twTyping;
      var raw = nativeValue.get.call(el);
      if (raw && toHHMM(raw)) nativeValue.set.call(el, toDisplay(toHHMM(raw)));
    });
  }
  function enhanceAll(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.matches && root.matches('input[type="time"]')) enhance(root);
    root.querySelectorAll('input[type="time"]').forEach(enhance);
  }

  // ── which field does this one follow? ("To" opens an hour after "From")
  function partnerOf(el) {
    var id = el.id || '', cands = [];
    if (/-to$/.test(id)) cands.push(id.replace(/-to$/, '-from'));
    if (/^bk-to-/.test(id)) cands.push(id.replace(/^bk-to-/, 'bk-from-'));
    if (/-in$/.test(id)) cands.push(id.replace(/-in$/, '-out'));
    if (/-in-/.test(id)) cands.push(id.replace(/-in-/, '-out-'));
    if (id === 'wo-backby') cands.push('wo-new-time');
    if (/^wo-ed-\d+-backby$/.test(id)) cands.push(id.replace(/-backby$/, '-time'));
    for (var i = 0; i < cands.length; i++) {
      var p = document.getElementById(cands[i]);
      if (p && p !== el && p.value) return p;
    }
    return null;
  }
  // Fields where "now" is a natural answer get a 🕑 Now button.
  function wantsNow(el) {
    return /^(wo-new-time|wo-ed-\d+-time|timeoff-custom-time|admin-timeoff-custom-time|timeoff-time|admin-timeoff-time|tp-ch-\d+-time)$/.test(el.id || '');
  }
  function titleOf(el) {
    if (el.dataset.twTitle) return el.dataset.twTitle;
    var n = el.previousElementSibling, hops = 0, node = el;
    while (!n && node.parentElement && hops < 3) { node = node.parentElement; n = node.previousElementSibling; hops++; }
    var t = n && n.textContent ? n.textContent.replace(/\(optional\)/i, '').trim() : '';
    return t && t.length <= 30 ? t : 'Time';
  }

  // ── the sheet ──
  var css = ''
    + '.tw-field{cursor:pointer}'
    + '.tw-ov{position:fixed;inset:0;background:rgba(17,28,24,.38);z-index:10000;display:flex;align-items:flex-end;justify-content:center;animation:twFade .15s ease}'
    + '@keyframes twFade{from{opacity:0}to{opacity:1}}@keyframes twUp{from{transform:translateY(40px)}to{transform:none}}'
    + '.tw-sheet{width:100%;max-width:420px;background:#fff;border-radius:20px 20px 0 0;box-shadow:0 -10px 30px rgba(0,0,0,.18);padding:10px 16px calc(16px + env(safe-area-inset-bottom));font-family:inherit;animation:twUp .18s ease;box-sizing:border-box}'
    + '@media (min-width:700px){.tw-ov{align-items:center}.tw-sheet{border-radius:20px;padding-bottom:16px}}'
    + '.tw-grab{width:38px;height:4px;border-radius:4px;background:#D5DEDA;margin:0 auto 10px}'
    + '.tw-top{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px}'
    + '.tw-top b{font-size:15px;color:#111C18}.tw-top span{font-size:12px;color:#70827D}'
    + '.tw-wheels{position:relative;display:flex;justify-content:center;gap:6px;height:' + (ROW * 5) + 'px;margin:6px 0 12px}'
    + '.tw-band{position:absolute;left:6px;right:6px;top:' + (ROW * 2) + 'px;height:' + ROW + 'px;border-radius:11px;background:#EEF4F1;border:1px solid #D5E6DE;pointer-events:none}'
    + '.tw-col{position:relative;width:78px;height:100%;overflow-y:scroll;scroll-snap-type:y mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch;'
    + '-webkit-mask-image:linear-gradient(to bottom,transparent,#000 30%,#000 70%,transparent);mask-image:linear-gradient(to bottom,transparent,#000 30%,#000 70%,transparent)}'
    + '.tw-col::-webkit-scrollbar{display:none}'
    + '.tw-col div{height:' + ROW + 'px;line-height:' + ROW + 'px;text-align:center;font-size:21px;color:#111C18;scroll-snap-align:center;cursor:pointer;font-variant-numeric:tabular-nums;user-select:none}'
    + '.tw-col .tw-pad{scroll-snap-align:none;cursor:default}'
    + '.tw-colon{align-self:center;font-size:22px;font-weight:700;color:#111C18;position:relative}'
    + '.tw-btns{display:flex;gap:8px}'
    + '.tw-btns button{flex:1;border-radius:12px;padding:12px;font-size:14px;font-weight:700;font-family:inherit;cursor:pointer;border:none}'
    + '.tw-btns button:focus{outline:none}.tw-btns button:focus-visible{outline:2px solid #0F6E5C;outline-offset:2px}'
    + '.tw-cancel{background:#fff !important;border:1px solid #D5DEDA !important;color:#70827D}'
    + '.tw-done{background:#0F6E5C;color:#fff}'
    + '.tw-now{flex:0 0 84px !important;background:#EEEDFE;color:#3C3489}';
  function injectCss() {
    if (document.getElementById('tw-css')) return;
    var st = document.createElement('style'); st.id = 'tw-css'; st.textContent = css;
    document.head.appendChild(st);
  }

  var HOURS = [], MINS = [];
  for (var h = 1; h <= 12; h++) HOURS.push(String(h));
  for (var mm = 0; mm < 60; mm += STEP) MINS.push(pad(mm));

  function colHtml(values, cls) {
    return '<div class="tw-col ' + cls + '"><div class="tw-pad"></div><div class="tw-pad"></div>'
      + values.map(function (v, i) { return '<div data-i="' + i + '">' + v + '</div>'; }).join('')
      + '<div class="tw-pad"></div><div class="tw-pad"></div></div>';
  }
  function colIndex(col) { return Math.max(0, Math.min(col.querySelectorAll('[data-i]').length - 1, Math.round(col.scrollTop / ROW))); }
  function setCol(col, i, smooth) {
    if (smooth && col.scrollTo) col.scrollTo({ top: i * ROW, behavior: 'smooth' });
    else col.scrollTop = i * ROW;
  }

  var open = null;
  function close() {
    if (!open) return;
    open.ov.remove();
    document.removeEventListener('keydown', open.onKey);
    open = null;
  }
  function startTime(el) {
    var v = el.value;
    if (v) return v;
    var p = partnerOf(el);
    if (p) {
      var a = p.value.split(':'), t = (parseInt(a[0], 10) * 60 + parseInt(a[1], 10) + 60) % 1440;
      return pad(Math.floor(t / 60)) + ':' + pad(t % 60);
    }
    var d = new Date(), mins = d.getHours() * 60 + d.getMinutes();
    mins = Math.ceil(mins / STEP) * STEP % 1440; // next 5 minutes
    return pad(Math.floor(mins / 60)) + ':' + pad(mins % 60);
  }
  function commit(el, hhmm) {
    el.value = hhmm;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function openWheel(el) {
    if (el.disabled || open) return;
    injectCss();
    var p = startTime(el).split(':');
    var h24 = parseInt(p[0], 10), mi = parseInt(p[1], 10);
    var mIdx = Math.round(mi / STEP);
    if (mIdx >= MINS.length) { mIdx = 0; h24 = (h24 + 1) % 24; }
    var partner = partnerOf(el);
    var sub = partner ? (/to|in|back/i.test(el.id) ? 'After ' + toDisplay(partner.value) : '') : '';
    var ov = document.createElement('div');
    ov.className = 'tw-ov';
    ov.innerHTML = '<div class="tw-sheet" role="dialog" aria-label="Choose a time">'
      + '<div class="tw-grab"></div>'
      + '<div class="tw-top"><b></b><span>' + sub + '</span></div>'
      + '<div class="tw-wheels"><div class="tw-band"></div>' + colHtml(HOURS, 'tw-h') + '<div class="tw-colon">:</div>' + colHtml(MINS, 'tw-m') + colHtml(['AM', 'PM'], 'tw-a') + '</div>'
      + '<div class="tw-btns">' + (wantsNow(el) ? '<button type="button" class="tw-now">🕑 Now</button>' : '')
      + '<button type="button" class="tw-cancel">Cancel</button><button type="button" class="tw-done">Done</button></div></div>';
    ov.querySelector('.tw-top b').textContent = titleOf(el);
    document.body.appendChild(ov);
    var cH = ov.querySelector('.tw-h'), cM = ov.querySelector('.tw-m'), cA = ov.querySelector('.tw-a');
    setCol(cH, (h24 % 12 || 12) - 1); setCol(cM, mIdx); setCol(cA, h24 >= 12 ? 1 : 0);
    [cH, cM, cA].forEach(function (c) {
      c.addEventListener('click', function (e) {
        var i = e.target.getAttribute && e.target.getAttribute('data-i');
        if (i !== null && i !== undefined) setCol(c, parseInt(i, 10), true);
      });
    });
    function read() {
      var hh = colIndex(cH) + 1, m = MINS[colIndex(cM)], pm = colIndex(cA) === 1;
      var H = hh % 12 + (pm ? 12 : 0);
      return pad(H) + ':' + m;
    }
    open = { ov: ov, onKey: function (e) { if (e.key === 'Escape') close(); else if (e.key === 'Enter') { var v = read(); close(); commit(el, v); } } };
    document.addEventListener('keydown', open.onKey);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    ov.querySelector('.tw-cancel').onclick = close;
    ov.querySelector('.tw-done').onclick = function () { var v = read(); close(); commit(el, v); };
    var nowBtn = ov.querySelector('.tw-now');
    if (nowBtn) nowBtn.onclick = function () { var d = new Date(); close(); commit(el, pad(d.getHours()) + ':' + pad(d.getMinutes())); };
    ov.querySelector('.tw-done').focus({ preventScroll: true });
  }

  // One listener for every time field, including ones added later.
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('input.tw-field') : null;
    if (!el) return;
    if (!coarse && document.activeElement === el && el.dataset.twTyping) return;
    openWheel(el);
  });
  // On a computer, typing into the field works too (no wheel while typing).
  document.addEventListener('keydown', function (e) {
    var el = e.target;
    if (el && el.classList && el.classList.contains('tw-field') && e.key.length === 1) el.dataset.twTyping = '1';
  }, true);

  function start() {
    enhanceAll(document.body);
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        m.addedNodes.forEach(function (n) { if (n.nodeType === 1) enhanceAll(n); });
        if (m.type === 'attributes' && m.target.matches && m.target.matches('input[type="time"]')) enhance(m.target);
      });
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['type'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  window.timeWheel = { open: openWheel, toHHMM: toHHMM, toDisplay: toDisplay };
})();

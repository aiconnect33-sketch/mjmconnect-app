// ── Announcement text → HTML (staff app + admin page) ──
// Announcements are typed as plain text. Keep what the writer typed:
//   * line breaks stay line breaks
//   * a blank line starts a new paragraph
//   * lines starting with "* ", "- " or "• " become bullet points
// Everything is HTML-escaped first, so no markup from the text gets through.
(function () {
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  var BULLET = /^\s*(?:[*\-•])\s+/;
  window.annBodyHtml = function (text) {
    var lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    var out = [], para = [], items = [];
    function flushPara() { if (para.length) { out.push('<div class="ann-p">' + para.join('<br>') + '</div>'); para = []; } }
    function flushList() { if (items.length) { out.push('<ul class="ann-ul">' + items.map(function (i) { return '<li>' + i + '</li>'; }).join('') + '</ul>'); items = []; } }
    lines.forEach(function (line) {
      if (!line.trim()) { flushPara(); flushList(); return; }
      if (BULLET.test(line)) { flushPara(); items.push(esc(line.replace(BULLET, '').trim())); return; }
      flushList(); para.push(esc(line.trim()));
    });
    flushPara(); flushList();
    return out.join('');
  };
  if (!document.getElementById('ann-format-css')) {
    var st = document.createElement('style');
    st.id = 'ann-format-css';
    st.textContent = '.ann-p + .ann-p, .ann-p + .ann-ul, .ann-ul + .ann-p { margin-top: 6px; }'
      + '.ann-ul { margin: 4px 0 0; padding-left: 20px; }'
      + '.ann-ul li { margin: 1px 0; }'
      + '.ann-ul li::marker { color: var(--green-dark, #0F6E5C); }';
    (document.head || document.documentElement).appendChild(st);
  }
})();

/* Theme toggle + arrow-key project navigation. Progressive enhancement only. */
(function () {
  document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('theme', next); } catch (e) { /* private mode */ }
    });
  });

  var prev = document.body.dataset.prev;
  var next = document.body.dataset.next;
  if (!prev && !next) return;
  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.key === 'ArrowLeft' && prev) window.location.href = prev;
    if (e.key === 'ArrowRight' && next) window.location.href = next;
  });
})();

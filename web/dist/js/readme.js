/* Load the copied README.md asset, render it below the hero slide with
   marked, rewrite relative URLs to the upstream GitHub repo, and wire the
   prebuilt Contents list (stable ids, anchor links, scrollspy). The ToC is
   generated at build time so it is visible before the README loads.
   Progressive enhancement: without JS the page links to the raw .md. */
(function () {
  var cfg = window.__README__;
  var el = document.getElementById('readme');
  if (!cfg || !el || !window.marked) return;

  function slugify(text, seen) {
    var slug = text.toLowerCase()
      .replace(/[^\p{L}\p{N} -]/gu, '')
      .trim().replace(/\s+/g, '-').replace(/-+/g, '-');
    if (!slug) slug = 'section';
    var candidate = slug, n = 1;
    while (seen.has(candidate)) candidate = slug + '-' + (n++);
    seen.add(candidate);
    return candidate;
  }

  function isRelative(u) {
    return !!u && !/^(https?:|data:|mailto:|#|\/\/)/i.test(u);
  }

  function resolve(rel, base) {
    try { return new URL(rel, base).href; } catch (e) { return rel; }
  }

  fetch(cfg.mdUrl)
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    })
    .then(function (md) {
      el.innerHTML = marked.parse(md);

      var seen = new Set();
      el.querySelectorAll('h1, h2, h3, h4').forEach(function (h) {
        if (!h.id) h.id = slugify(h.textContent, seen);
        else seen.add(h.id);
      });

      el.querySelectorAll('img').forEach(function (img) {
        var src = img.getAttribute('src');
        if (isRelative(src) && cfg.rawBase) img.src = resolve(src, cfg.rawBase);
        img.loading = 'lazy';
        img.addEventListener('error', function () { img.style.display = 'none'; }, { once: true });
      });

      el.querySelectorAll('a').forEach(function (a) {
        var href = a.getAttribute('href');
        if (!href) return;
        if (isRelative(href) && cfg.blobBase) {
          var hash = href.indexOf('#');
          var path = hash === -1 ? href : href.slice(0, hash);
          a.href = path ? resolve(path, cfg.blobBase) + (hash === -1 ? '' : href.slice(hash)) : href;
        } else if (/^https?:/i.test(href)) {
          a.target = '_blank';
          a.rel = 'noopener';
        }
      });

      el.querySelectorAll('table').forEach(function (table) {
        var wrap = document.createElement('div');
        wrap.className = 'table-wrap';
        table.parentNode.insertBefore(wrap, table);
        wrap.appendChild(table);
      });

      // The ToC is prebuilt; repair any anchor whose build id did not land.
      var tocLinks = document.querySelectorAll('#toc-list a');
      tocLinks.forEach(function (a) {
        var id = (a.getAttribute('href') || '').replace(/^#/, '');
        if (id && document.getElementById(id)) return;
        var text = a.textContent.trim();
        var match = null;
        el.querySelectorAll('h2, h3').forEach(function (h) {
          if (!match && h.textContent.trim() === text) match = h;
        });
        if (match) a.setAttribute('href', '#' + match.id);
      });

      el.querySelectorAll('h2, h3').forEach(function (h) {
        if (!h.id) return;
        var a = document.createElement('a');
        a.className = 'anchor';
        a.href = '#' + h.id;
        a.setAttribute('aria-label', 'Link to ' + h.textContent.trim());
        a.textContent = '#';
        h.appendChild(a);
      });

      var spy = [];
      tocLinks.forEach(function (a) {
        var id = (a.getAttribute('href') || '').replace(/^#/, '');
        var h = id && document.getElementById(id);
        if (h) spy.push({ a: a, h: h });
      });
      if (spy.length && 'IntersectionObserver' in window) {
        var active = null;
        var io = new IntersectionObserver(function (entries) {
          var visible = entries.filter(function (e) { return e.isIntersecting; });
          if (!visible.length) return;
          visible.sort(function (a, b) { return a.boundingClientRect.top - b.boundingClientRect.top; });
          var item = null;
          spy.forEach(function (s) { if (!item && s.h === visible[0].target) item = s; });
          if (!item || item.a === active) return;
          if (active) active.removeAttribute('aria-current');
          active = item.a;
          active.setAttribute('aria-current', 'true');
        }, { rootMargin: '-15% 0px -75% 0px' });
        spy.forEach(function (s) { io.observe(s.h); });
      }
    })
    .catch(function () {
      el.innerHTML = '<p>Could not load the README (serving over HTTP fixes this). ' +
        '<a href="' + cfg.mdUrl + '">Open the raw Markdown file</a>.</p>';
    });
})();

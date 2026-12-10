/* Load the copied README.md asset, render it below the hero slide with
   marked, rewrite relative URLs to the upstream GitHub repo, assign
   heading ids, and build the hero Contents list from its ## headings.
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

      var toc = document.getElementById('toc');
      var list = document.getElementById('toc-list');
      var heads = el.querySelectorAll('h2');
      var fallback = false;
      if (!heads.length) { heads = el.querySelectorAll('h3'); fallback = true; }
      if (toc && list && heads.length) {
        heads.forEach(function (h) {
          var li = document.createElement('li');
          li.className = 'toc-item ' + (fallback ? 'toc-item--3 toc-item--plain' : 'toc-item--2');
          var a = document.createElement('a');
          a.href = '#' + h.id;
          a.textContent = h.textContent.trim();
          li.appendChild(a);
          list.appendChild(li);
        });
        toc.hidden = false;
      }
    })
    .catch(function () {
      el.innerHTML = '<p>Could not load the README (serving over HTTP fixes this). ' +
        '<a href="' + cfg.mdUrl + '">Open the raw Markdown file</a>.</p>';
    });
})();

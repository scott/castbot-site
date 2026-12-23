(function () {
  /* ---------- Responsive Hamburger Navigation ---------- */
  var menuBtn = document.getElementById("nav-menu-btn");
  var navDrawer = document.getElementById("nav-drawer");

  function setMenuOpen(open) {
    if (!menuBtn || !navDrawer) return;
    menuBtn.setAttribute("aria-expanded", String(open));
    menuBtn.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
    navDrawer.hidden = !open;
  }

  if (menuBtn && navDrawer) {
    menuBtn.addEventListener("click", function () {
      setMenuOpen(navDrawer.hidden);
    });
    navDrawer.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () { setMenuOpen(false); });
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !navDrawer.hidden) {
        setMenuOpen(false);
        menuBtn.focus();
      }
    });
    document.addEventListener("click", function (e) {
      if (!navDrawer.hidden && !navDrawer.contains(e.target) && !menuBtn.contains(e.target)) {
        setMenuOpen(false);
      }
    });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 1040 && !navDrawer.hidden) setMenuOpen(false);
    });
  }

  /* ---------- Code Block Copy Buttons ---------- */
  document.querySelectorAll(".md-code .copy").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var box = btn.closest(".md-code");
      var codeEl = box ? box.querySelector("pre code") : null;
      if (!codeEl) return;
      var text = codeEl.textContent || "";
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(function () {});
      }
      var orig = btn.textContent;
      btn.textContent = "Copied";
      btn.classList.add("done");
      setTimeout(function () {
        btn.textContent = orig;
        btn.classList.remove("done");
      }, 1600);
    });
  });

  /* ---------- Client-Side Docs Search (mirrors CastBot internal/docs/search.go) ---------- */
  var searchForm = document.getElementById("docs-search-form");
  var searchInput = document.getElementById("docs-search-input");
  var searchClearBtn = document.getElementById("docs-search-clear");
  var resultsBox = document.getElementById("docs-results");

  if (!searchInput || !resultsBox) return;

  var docsRoot = document.body.getAttribute("data-docs-root") || "./";
  var currentSlug = document.body.getAttribute("data-doc-slug") || "";
  var indexData = null;
  var indexLoading = null;

  function loadIndex() {
    if (indexData) return Promise.resolve(indexData);
    if (indexLoading) return indexLoading;
    indexLoading = fetch(docsRoot + "search-index.json")
      .then(function (r) {
        if (!r.ok) throw new Error("Failed to load search index");
        return r.json();
      })
      .then(function (data) {
        indexData = data.map(function (doc) {
          return {
            slug: doc.slug,
            title: doc.title,
            category: doc.category,
            summary: doc.summary,
            keywords: doc.keywords || [],
            plain: doc.plain || "",
            titleLow: (doc.title || "").toLowerCase(),
            slugLow: (doc.slug || "").toLowerCase(),
            catLow: (doc.category || "").toLowerCase(),
            sumLow: (doc.summary || "").toLowerCase(),
            kwLow: (doc.keywords || []).join(" ").toLowerCase(),
            bodyLow: (doc.plain || "").toLowerCase(),
            sections: (doc.sections || []).map(function (s) {
              return {
                level: s.level,
                title: s.title,
                id: s.id,
                plain: s.plain || "",
                titleLow: (s.title || "").toLowerCase(),
                contentLow: (s.plain || "").toLowerCase()
              };
            })
          };
        });
        return indexData;
      })
      .catch(function () {
        indexLoading = null;
        return [];
      });
    return indexLoading;
  }

  function tokenize(str) {
    var s = str.toLowerCase();
    var seen = Object.create(null);
    var out = [];
    var cur = "";
    function flush() {
      if (!cur) return;
      var tok = cur;
      cur = "";
      if (tok.length < 2 && s.length >= 2) return;
      if (seen[tok]) return;
      seen[tok] = true;
      out.push(tok);
    }
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (/[a-z0-9_\-/.]/.test(ch)) {
        cur += ch;
      } else {
        flush();
      }
    }
    flush();
    var trimmed = s.trim();
    if (out.length === 0 && trimmed) return [trimmed];
    return out;
  }

  function countOccurrences(haystack, needle, cap) {
    if (!needle || !haystack) return 0;
    var count = 0;
    var pos = 0;
    while ((pos = haystack.indexOf(needle, pos)) !== -1) {
      count++;
      if (cap && count >= cap) return cap;
      pos += needle.length;
    }
    return count;
  }

  function buildSnippet(plain, fallback, terms, maxLen) {
    maxLen = maxLen || 190;
    var lines = (plain || "").split("\n");
    var bestLine = "";
    var bestHits = -1;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      var low = line.toLowerCase();
      var hits = 0;
      for (var t = 0; t < terms.length; t++) {
        if (low.indexOf(terms[t]) !== -1) hits++;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestLine = line;
      }
    }
    if (bestHits <= 0) bestLine = (fallback || "").trim();
    if (!bestLine) bestLine = (plain || "").trim();
    if (bestLine.length <= maxLen) return bestLine;

    var lowBest = bestLine.toLowerCase();
    var pos = -1;
    for (var j = 0; j < terms.length; j++) {
      var p = lowBest.indexOf(terms[j]);
      if (p >= 0 && (pos < 0 || p < pos)) pos = p;
    }
    var start = 0;
    if (pos > 0 && pos > Math.floor(maxLen / 3)) {
      start = pos - Math.floor(maxLen / 3);
    }
    if (start + maxLen > bestLine.length) {
      start = Math.max(0, bestLine.length - maxLen);
    }
    var chunk = bestLine.slice(start, start + maxLen).trim();
    if (start > 0) chunk = "..." + chunk;
    if (start + maxLen < bestLine.length) chunk += "...";
    return chunk;
  }

  function docHref(slug, secId) {
    var base = slug === "overview" ? docsRoot : docsRoot + slug + "/";
    return secId ? base + "#" + secId : base;
  }

  function searchDocs(docs, query, limit) {
    limit = limit || 15;
    var q = query.trim();
    if (!q) return [];
    var terms = tokenize(q);
    if (!terms.length) return [];
    var lowQuery = q.toLowerCase();
    var exactAll = [];
    var partial = [];

    for (var i = 0; i < docs.length; i++) {
      var doc = docs[i];
      var score = 0;
      var matched = 0;

      if (doc.slugLow === lowQuery || doc.titleLow === lowQuery) {
        score += 120;
      } else if (doc.titleLow.indexOf(lowQuery) !== -1) {
        score += 65;
      } else if (doc.sumLow.indexOf(lowQuery) !== -1 || doc.kwLow.indexOf(lowQuery) !== -1) {
        score += 40;
      } else if (doc.bodyLow.indexOf(lowQuery) !== -1) {
        score += 20;
      }

      for (var t = 0; t < terms.length; t++) {
        var term = terms[t];
        var termMatched = false;
        if (doc.titleLow.indexOf(term) !== -1 || doc.slugLow.indexOf(term) !== -1) {
          score += 30;
          termMatched = true;
        }
        if (doc.kwLow.indexOf(term) !== -1) {
          score += 22;
          termMatched = true;
        }
        if (doc.sumLow.indexOf(term) !== -1 || doc.catLow.indexOf(term) !== -1) {
          score += 14;
          termMatched = true;
        }
        var c = countOccurrences(doc.bodyLow, term, 8);
        if (c > 0) {
          score += 5 + c * 2;
          termMatched = true;
        }
        if (termMatched) matched++;
      }

      if (matched === 0 || score <= 0) continue;

      var bestSec = null;
      var bestSecScore = 0;
      for (var s = 0; s < doc.sections.length; s++) {
        var sec = doc.sections[s];
        var secScore = 0;
        if (sec.titleLow.indexOf(lowQuery) !== -1) secScore += 50;
        for (var k = 0; k < terms.length; k++) {
          var tm = terms[k];
          if (sec.titleLow.indexOf(tm) !== -1) secScore += 24;
          var sc = countOccurrences(sec.contentLow, tm, 5);
          if (sc > 0) secScore += 4 + sc;
        }
        if (secScore > bestSecScore) {
          bestSecScore = secScore;
          bestSec = sec;
        }
      }
      if (bestSec) score += Math.min(Math.floor(bestSecScore / 3), 25);

      var secTitle = bestSec ? bestSec.title : "";
      var secId = bestSec ? bestSec.id : "";
      var snippetSrc = bestSec && bestSec.plain ? bestSec.plain : doc.plain;
      var hit = {
        slug: doc.slug,
        title: doc.title,
        category: doc.category,
        sectionTitle: secTitle,
        sectionId: secId,
        href: docHref(doc.slug, secId),
        snippet: buildSnippet(snippetSrc, doc.summary, terms, 190),
        score: score
      };
      if (matched === terms.length) exactAll.push(hit);
      else partial.push(hit);
    }

    function byScore(a, b) {
      if (a.score !== b.score) return b.score - a.score;
      return a.title.localeCompare(b.title);
    }
    exactAll.sort(byScore);
    partial.sort(byScore);

    var out = exactAll.length ? exactAll : partial;
    if (exactAll.length && exactAll.length < limit && partial.length) {
      out = exactAll.concat(partial);
    }
    return out.slice(0, limit);
  }

  function escapeHTML(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderResults(query, hits) {
    var q = query.trim();
    if (searchClearBtn) searchClearBtn.hidden = !q;
    if (!q) {
      resultsBox.hidden = true;
      resultsBox.innerHTML = "";
      return;
    }
    resultsBox.hidden = false;
    var heading = hits.length === 0
      ? 'No documentation matched "' + escapeHTML(q) + '".'
      : (hits.length === 1
        ? '1 matching page for "' + escapeHTML(q) + '"'
        : hits.length + ' matching pages for "' + escapeHTML(q) + '"');

    var body = "";
    if (hits.length) {
      body = '<div class="docs-res-list">' + hits.map(function (h) {
        var secHtml = h.sectionTitle ? '<span class="docs-hit-sec">' + escapeHTML(h.sectionTitle) + "</span>" : "";
        return '<a class="docs-hit" href="' + escapeHTML(h.href) + '">' +
          '<div class="docs-hit-top"><span class="docs-hit-title">' + escapeHTML(h.title) + "</span>" +
          secHtml +
          '<span class="docs-hit-cat">' + escapeHTML(h.category) + "</span></div>" +
          '<p class="docs-hit-snip">' + escapeHTML(h.snippet) + "</p>" +
          "</a>";
      }).join("") + "</div>";
    } else {
      body = '<p class="docs-res-empty">Try broader terms like docker, ollama, mcp, webhook, routine, budget, vision, or backup.</p>';
    }

    resultsBox.innerHTML =
      '<div class="docs-res-h"><span>' + heading + '</span>' +
      '<button type="button" class="docs-res-clear" id="docs-res-clear">Clear</button></div>' +
      body;

    var clearInline = document.getElementById("docs-res-clear");
    if (clearInline) {
      clearInline.addEventListener("click", clearSearch);
    }

    resultsBox.querySelectorAll(".docs-hit").forEach(function (link) {
      link.addEventListener("click", function () {
        var href = link.getAttribute("href") || "";
        var hashIdx = href.indexOf("#");
        if (hashIdx !== -1) {
          var targetId = href.slice(hashIdx + 1);
          var samePage = (currentSlug === "overview" && href.indexOf(docsRoot + "#") === 0) ||
            href.indexOf(docsRoot + currentSlug + "/#") === 0;
          if (samePage && document.getElementById(targetId)) {
            clearSearch();
          }
        }
      });
    });
  }

  function clearSearch() {
    searchInput.value = "";
    renderResults("", []);
    searchInput.focus();
  }

  var timer = null;
  function triggerSearch(immediate) {
    var q = searchInput.value;
    if (!q.trim()) {
      renderResults("", []);
      return;
    }
    var run = function () {
      loadIndex().then(function (docs) {
        renderResults(searchInput.value, searchDocs(docs, searchInput.value, 15));
      });
    };
    clearTimeout(timer);
    if (immediate) run();
    else timer = setTimeout(run, 120);
  }

  searchInput.addEventListener("input", function () { triggerSearch(false); });
  searchInput.addEventListener("focus", function () { loadIndex(); });
  if (searchClearBtn) searchClearBtn.addEventListener("click", clearSearch);
  if (searchForm) {
    searchForm.addEventListener("submit", function (e) {
      e.preventDefault();
      triggerSearch(true);
    });
  }

  // Keyboard shortcut: "/" focuses docs search, Escape clears
  document.addEventListener("keydown", function (e) {
    if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      var tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag !== "INPUT" && tag !== "TEXTAREA" && !document.activeElement.isContentEditable) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
    } else if (e.key === "Escape" && document.activeElement === searchInput) {
      if (searchInput.value) {
        clearSearch();
      } else {
        searchInput.blur();
      }
    }
  });

  // Support ?q=... initial search query in URL
  try {
    var params = new URLSearchParams(window.location.search);
    var initialQ = params.get("q");
    if (initialQ && initialQ.trim()) {
      searchInput.value = initialQ.trim();
      triggerSearch(true);
    }
  } catch (e) {}

  /* ---------- Sticky Right TOC Scroll Highlight ---------- */
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".docs-toc-rail a[href^='#']"));
  if (tocLinks.length && "IntersectionObserver" in window) {
    var headingMap = tocLinks.map(function (a) {
      var id = a.getAttribute("href").slice(1);
      return { link: a, el: document.getElementById(id) };
    }).filter(function (item) { return Boolean(item.el); });

    if (headingMap.length) {
      var setActive = function (id) {
        headingMap.forEach(function (item) {
          item.link.classList.toggle("on", item.el.id === id);
        });
      };
      var observer = new IntersectionObserver(function (entries) {
        var visible = entries.filter(function (e) { return e.isIntersecting; });
        if (visible.length) {
          visible.sort(function (a, b) { return a.boundingClientRect.top - b.boundingClientRect.top; });
          setActive(visible[0].target.id);
        }
      }, { rootMargin: "-80px 0px -70% 0px", threshold: 0 });
      headingMap.forEach(function (item) { observer.observe(item.el); });
    }
  }
})();

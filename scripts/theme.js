(function () {
  var STORAGE_KEY = "castbot-site-theme";
  var root = document.documentElement;
  var sunSvg =
    '<circle cx="12" cy="12" r="4"/>' +
    '<path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>';
  var moonSvg =
    '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>';

  function getInitialTheme() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "light" || saved === "dark") return saved;
    } catch (e) {}
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) {
      return "light";
    }
    return "dark";
  }

  function applyTheme(mode, persist) {
    var isLight = mode === "light";
    root.classList.toggle("light", isLight);
    var ico = document.getElementById("theme-ico");
    var lbl = document.getElementById("theme-lbl");
    var btn = document.getElementById("theme-toggle");
    if (ico) ico.innerHTML = isLight ? moonSvg : sunSvg;
    if (lbl) lbl.textContent = isLight ? "Dark" : "Light";
    if (btn) btn.setAttribute("aria-pressed", String(isLight));
    if (persist) {
      try { localStorage.setItem(STORAGE_KEY, mode); } catch (e) {}
    }
  }

  var initial = getInitialTheme();
  root.classList.toggle("light", initial === "light");

  document.addEventListener("DOMContentLoaded", function () {
    applyTheme(root.classList.contains("light") ? "light" : "dark", false);
    var btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.addEventListener("click", function () {
        applyTheme(root.classList.contains("light") ? "dark" : "light", true);
      });
    }
  });
})();

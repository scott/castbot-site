(function () {
  var current = document.documentElement.getAttribute("data-proto") || "";
  var items = [
    { id: "index", label: "All", href: "../index.html" },
    { id: "1", label: "01 Control Plane", href: "../option-1-control-plane/index.html" },
    { id: "1b", label: "01b v2", href: "../option-1b-control-plane-v2/index.html" },
    { id: "1c", label: "01c v3 (Latest)", href: "../option-1c-control-plane-v3/index.html" },
    { id: "2", label: "02 Warm Workshop", href: "../option-2-editorial-warm/index.html" },
    { id: "3", label: "03 Hardware Spec", href: "../option-3-blueprint-spec/index.html" },
    { id: "4", label: "04 Ambient Fleet", href: "../option-4-ambient-fleet/index.html" }
  ];

  var style = document.createElement("style");
  style.textContent =
    "#cb-proto-bar{position:fixed;right:18px;bottom:18px;z-index:9999;display:flex;align-items:center;gap:4px;padding:5px;border-radius:999px;background:rgba(13,18,20,.92);border:1px solid rgba(255,255,255,.14);box-shadow:0 12px 36px rgba(0,0,0,.35);backdrop-filter:blur(12px);font:500 12px/1 'Hanken Grotesk',system-ui,sans-serif;color:#e7eef0;}" +
    "#cb-proto-bar a{padding:7px 11px;border-radius:999px;color:#a9b8be;text-decoration:none;white-space:nowrap;transition:background .15s,color .15s;}" +
    "#cb-proto-bar a:hover{color:#fff;background:rgba(255,255,255,.08);}" +
    "#cb-proto-bar a.active{background:#ff8f5a;color:#2a1206;font-weight:700;}" +
    "#cb-proto-bar button{width:26px;height:26px;border-radius:999px;border:0;background:transparent;color:#7d8f97;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font-size:14px;}" +
    "#cb-proto-bar button:hover{color:#fff;background:rgba(255,255,255,.08);}" +
    "#cb-proto-bar.collapsed a:not(.active){display:none;}" +
    "@media(max-width:720px){#cb-proto-bar{right:10px;left:10px;bottom:10px;overflow-x:auto;justify-content:flex-start;}}";
  document.head.appendChild(style);

  var bar = document.createElement("nav");
  bar.id = "cb-proto-bar";
  bar.setAttribute("aria-label", "Prototype switcher");

  items.forEach(function (item) {
    var a = document.createElement("a");
    a.href = item.href;
    a.textContent = item.label;
    if (item.id === current) a.className = "active";
    bar.appendChild(a);
  });

  var toggle = document.createElement("button");
  toggle.type = "button";
  toggle.title = "Collapse prototype switcher";
  toggle.setAttribute("aria-label", "Toggle prototype switcher");
  toggle.textContent = "×";
  toggle.addEventListener("click", function () {
    bar.classList.toggle("collapsed");
    toggle.textContent = bar.classList.contains("collapsed") ? "+" : "×";
  });
  bar.appendChild(toggle);

  document.body.appendChild(bar);
})();

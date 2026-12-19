(function () {
  /* ---------- Interactive Workspace Preview ---------- */
  var ledgerRunning = false;
  var approvalState = "pending";
  var secretSaved = false;
  var computerGivenBack = false;
  var extraMsgs = {};

  var agents = {
    atlas: {
      name: "Atlas",
      role: "Docs helper",
      color: "coral",
      letter: "A",
      statusClass: "run",
      statusText: "Running mkc1 · 1 vCPU / 2 GiB",
      activeTab: "Approvals",
      tabs: {
        Agent: [
          { k: "Model", v: "Claude Sonnet", s: "Key proxied from control plane" },
          { k: "Delegation", v: "Allowed", s: "Can coordinate in Release crew" }
        ],
        Machine: [
          { k: "MicroVM", v: "Running · mkc1", s: "1 vCPU / 2 GiB · pauses when idle" },
          { k: "Runtime image", v: "castbot-runtime:0331d97", s: "Replace or roll back anytime" }
        ],
        Secrets: [
          { k: "Vault grants", v: "GitHub, Web", s: "Guest never receives token values" }
        ],
        Approvals: [
          { k: "Policy", v: "Auto (LLM judge)", s: "Reads run free, writes ask first" },
          { k: "Waiting", v: "GitHub PR write", s: "Bound to single-use request hash" }
        ],
        Routines: [
          { k: "Scheduled", v: "None active", s: "Add a cron prompt anytime" }
        ],
        Files: [
          { k: "Workspace", v: "pricing.md, FAQ.md", s: "Preview text or download" }
        ],
        Computer: [
          { k: "Desktop", v: "Standby", s: "Take over for login flows anytime" }
        ]
      }
    },
    ledger: {
      name: "Ledger",
      role: "Finance reports",
      color: "amber",
      letter: "L",
      statusClass: "pause",
      statusText: "Paused · wakes on next message",
      activeTab: "Routines",
      tabs: {
        Agent: [
          { k: "Model", v: "Claude Sonnet", s: "Key stays in host vault" },
          { k: "Pages", v: "Trial results (shared)", s: "Link + workspace invite active" }
        ],
        Machine: [
          { k: "MicroVM", v: "Paused · mkc2", s: "Workspace persists while sleeping" }
        ],
        Secrets: [
          { k: "Vault grants", v: "Stripe (read), Notion", s: "Read-only scoped tokens" }
        ],
        Approvals: [
          { k: "Policy", v: "Ask on writes", s: "Nothing waiting" }
        ],
        Routines: [
          { k: "Weekly brief", v: "Mondays at 08:00", s: "Runs in its own routine thread" },
          { k: "Last run", v: "Completed in 42s", s: "Published Trial results Page" }
        ],
        Files: [
          { k: "Outputs", v: "trials-q4.csv", s: "Saved in agent workspace" }
        ],
        Computer: [
          { k: "Desktop", v: "Paused with VM", s: "Wakes automatically on demand" }
        ]
      }
    },
    pip: {
      name: "Pip",
      role: "Inbox triage",
      color: "mint",
      letter: "P",
      statusClass: "run",
      statusText: "Running mkc4 · 1 vCPU / 2 GiB",
      activeTab: "Secrets",
      tabs: {
        Agent: [{ k: "Role", v: "Inbox triage", s: "Reads Gmail, files Linear issues" }],
        Machine: [{ k: "MicroVM", v: "Running · mkc4", s: "1 vCPU / 2 GiB" }],
        Secrets: [
          { k: "Vault grants", v: "Google, Slack", s: "Host injects OAuth tokens" },
          { k: "Pending card", v: "LINEAR_API_KEY", s: "60-min masked input card" }
        ],
        Approvals: [{ k: "Policy", v: "Ask on writes", s: "Gmail read allowed" }],
        Routines: [{ k: "Hourly triage", v: "Every 2 hours", s: "Summarizes urgent threads" }],
        Files: [{ k: "Notes", v: "triage-notes.md", s: "Updated 4m ago" }],
        Computer: [{ k: "Desktop", v: "Standby", s: "Ready for handoff" }]
      }
    },
    juniper: {
      name: "Juniper",
      role: "Repo maintainer",
      color: "lilac",
      letter: "J",
      statusClass: "run",
      statusText: "Running mkc7 · 2 vCPU / 4 GiB",
      activeTab: "Computer",
      tabs: {
        Agent: [{ k: "Role", v: "Repo maintainer", s: "Runs tests and manages releases" }],
        Machine: [{ k: "MicroVM", v: "Running · mkc7", s: "2 vCPU / 4 GiB" }],
        Secrets: [{ k: "Vault grants", v: "GitHub, DigitalOcean", s: "Zero credentials in guest" }],
        Approvals: [{ k: "Policy", v: "Auto (LLM judge)", s: "Tests run free, pushes ask" }],
        Routines: [{ k: "Nightly tests", v: "Daily at 03:00", s: "Posts failures to chat" }],
        Files: [{ k: "Logs", v: "webhook-export.json", s: "Ready after SSO step" }],
        Computer: [
          { k: "Handoff", v: "Active in chat", s: "Sign in directly, never paste passwords" },
          { k: "Control", v: "User has keyboard", s: "Click Give back when finished" }
        ]
      }
    },
    crew: {
      name: "Release crew",
      role: "Group · Atlas, Juniper",
      color: "sky",
      letter: "R",
      statusClass: "run",
      statusText: "2 agents active · delegation on",
      activeTab: "Agent",
      tabs: {
        Agent: [
          { k: "Members", v: "Atlas, Juniper", s: "Mention @Name to route replies" },
          { k: "Delegation", v: "Enabled", s: "Agents hand work across threads" }
        ],
        Machine: [{ k: "Machines", v: "mkc1 + mkc7", s: "Each agent keeps its own VM" }],
        Secrets: [{ k: "Isolation", v: "Per-agent grants", s: "Secrets never shared across VMs" }],
        Approvals: [{ k: "Policy", v: "Independent", s: "Each agent enforces its own rules" }],
        Routines: [{ k: "Release check", v: "Fridays at 14:00", s: "Coordinates changelog + tag" }],
        Files: [{ k: "Artifacts", v: "release-notes-v0.14.md", s: "Created by Atlas" }],
        Computer: [{ k: "Desktops", v: "Per member", s: "Open any member's computer" }]
      }
    }
  };

  var currentAgent = "atlas";
  var currentInspTab = "Approvals";
  var demoFrame = document.getElementById("demo-frame");

  function renderInspector() {
    var a = agents[currentAgent];
    var tabNames = ["Agent", "Machine", "Secrets", "Approvals", "Routines", "Files", "Computer"];
    var items = a.tabs[currentInspTab] || a.tabs[a.activeTab];
    document.getElementById("stage-insp").innerHTML =
      '<div class="insp-title">' + a.name + " panel</div>" +
      '<div class="insp-tabs">' +
      tabNames.map(function (t) {
        return '<button type="button" class="insp-tab' + (t === currentInspTab ? " on" : "") + '" data-itab="' + t + '">' + t + "</button>";
      }).join("") +
      "</div>" +
      items.map(function (item) {
        return '<div class="insp-box"><div class="insp-k">' + item.k + '</div><div class="insp-v">' + item.v + '</div><div class="insp-s">' + item.s + "</div></div>";
      }).join("");

    document.querySelectorAll("[data-itab]").forEach(function (b) {
      b.onclick = function () {
        currentInspTab = b.getAttribute("data-itab");
        renderInspector();
      };
    });
  }

  function renderStage() {
    var a = agents[currentAgent];
    var stClass = (currentAgent === "ledger" && ledgerRunning) ? "run" : a.statusClass;
    var stText = (currentAgent === "ledger" && ledgerRunning) ? "Running mkc2 · 1 vCPU / 2 GiB" : a.statusText;

    document.getElementById("chrome-url").textContent = "https://agents.example.dev/agents/" + currentAgent;
    document.getElementById("stage-top").innerHTML =
      '<button class="phone-back" type="button" id="phone-back">&lt; Agents</button>' +
      '<span class="av ' + a.color + '">' + a.letter + "</span>" +
      '<div><div class="stage-name">' + a.name + '</div><div class="stage-role">' + a.role + "</div></div>" +
      '<span class="vm-pill vm-pill-right ' + stClass + '"><i></i>' + stText + "</span>";

    document.getElementById("phone-back").onclick = function () {
      demoFrame.classList.add("show-list");
    };

    document.getElementById("demo-input").placeholder = "Message " + a.name;

    var thread = document.getElementById("stage-thread");
    var baseHTML = "";
    if (currentAgent === "atlas") {
      var apprFoot = approvalState === "pending"
        ? '<div class="card-ui-acts"><button class="btn pri sm" type="button" id="act-allow">Allow once</button><button class="btn sm" type="button" id="act-deny">Deny</button></div>'
        : '<div class="card-ui-status' + (approvalState === "denied" ? " err" : "") + '">' +
          (approvalState === "allowed"
            ? "Approved. Control plane injected GitHub token and opened PR #412."
            : "Denied. Request blocked on the control plane.") +
          "</div>";
      baseHTML =
        '<div class="msg-u">Update the FAQ in example-org/docs-bot with the new pricing tiers from pricing.md, then push a branch for review.</div>' +
        '<div class="msg-a"><span class="av sm coral">A</span><div class="msg-a-body">On it. I read pricing.md and updated the FAQ draft with annual billing included. Ready to push the branch and open a pull request.<div class="msg-a-stamp">5:49 PM</div></div></div>' +
        '<div class="card-ui warm"><div class="card-ui-hd"><span class="card-ui-title">Approval required: GitHub write</span><span class="card-ui-tag">hash verified</span></div>' +
        '<p class="card-ui-desc">Atlas wants to push branch docs/pricing-tiers and open a PR on example-org/docs-bot.</p>' +
        '<div class="card-ui-cmd">POST /repos/example-org/docs-bot/pulls  {"head":"docs/pricing-tiers","base":"main"}</div>' +
        apprFoot + "</div>";
    } else if (currentAgent === "ledger") {
      baseHTML =
        '<div class="card-ui"><div class="card-ui-hd"><span class="card-ui-title">Routine prompt, sent by castbot</span><span class="card-ui-tag">Mon 08:00</span></div>' +
        '<p class="card-ui-desc">Compile last week\'s trial metrics and publish an updated Page for the team.</p></div>' +
        '<div class="msg-a"><span class="av sm amber">L</span><div class="msg-a-body">Finished processing 12 completed trials. I generated an interactive Page with a 7-day / 30-day filter and site breakdown.<div class="msg-a-stamp">8:01 AM · Machine paused after idle</div></div></div>' +
        '<div class="card-ui"><div class="card-ui-hd"><span class="card-ui-title">Trial results</span><span class="card-ui-tag">Shared Page</span></div>' +
        '<p class="card-ui-desc-gap">Interactive chart and table generated by Ledger. Shareable by link or workspace invite.</p>' +
        '<div class="card-ui-acts">' +
        (ledgerRunning
          ? '<span class="card-ui-ok">Machine awake and ready for follow-ups</span>'
          : '<button class="btn pri sm" type="button" id="act-wake">Wake Ledger\'s MicroVM</button>') +
        "</div></div>";
    } else if (currentAgent === "pip") {
      baseHTML =
        '<div class="msg-u">Check unread support emails and file bugs in Linear for anything reproducible.</div>' +
        '<div class="msg-a"><span class="av sm mint">P</span><div class="msg-a-body">I found 2 reproducible bugs in Gmail. I need a Linear connection token to file them.<div class="msg-a-stamp">9:14 AM</div></div></div>' +
        '<div class="card-ui warm"><div class="card-ui-hd"><span class="card-ui-title">Secret requested: Linear</span><span class="card-ui-tag">masked card</span></div>' +
        '<p class="card-ui-desc">Your key is encrypted in the control plane vault. Pip receives a capability grant and never sees the value.</p>' +
        (secretSaved
          ? '<div class="card-ui-status">Saved to vault. Pip resumed filing 2 Linear issues.</div>'
          : '<input class="mask-inp" type="password" value="lin_api_demo_masked_value" aria-label="Linear token">' +
            '<div class="card-ui-acts"><button class="btn pri sm" type="button" id="act-save-secret">Save to vault</button></div>') +
        "</div>";
    } else if (currentAgent === "juniper") {
      baseHTML =
        '<div class="msg-u">Log into the staging vendor portal and export the webhook logs.</div>' +
        '<div class="msg-a"><span class="av sm lilac">J</span><div class="msg-a-body">I reached the SSO login screen in the browser. Handing over the computer so you can sign in directly.<div class="msg-a-stamp">10:02 AM</div></div></div>' +
        '<div class="card-ui warm"><div class="card-ui-hd"><span class="card-ui-title">The computer is yours</span><span class="card-ui-tag">Live desktop</span></div>' +
        '<p class="card-ui-desc-gap">Finish the step, then give it back. Do not paste a password into the chat.</p>' +
        (computerGivenBack
          ? '<div class="card-ui-status">Control returned to Juniper. Exporting webhook logs now.</div>'
          : '<div class="card-ui-acts"><button class="btn sm" type="button" id="act-open-pc">Open the computer</button><button class="btn pri sm" type="button" id="act-give-back">Give back</button></div>') +
        "</div>";
    } else {
      baseHTML =
        '<div class="msg-u">@Juniper cut the v0.14 tag once tests pass, then @Atlas draft the changelog.</div>' +
        '<div class="msg-a"><span class="av sm lilac">J</span><div class="msg-a-body"><div class="msg-a-who">Juniper</div>All 142 tests green on mkc7. Tag v0.14.0 pushed after approval. Handing commit summary to @Atlas.<div class="msg-a-stamp">2:18 PM</div></div></div>' +
        '<div class="msg-a"><span class="av sm coral">A</span><div class="msg-a-body"><div class="msg-a-who">Atlas</div>Got it from Juniper. Drafted release-notes-v0.14.md in my Files panel and queued the announcement.<div class="msg-a-stamp">2:19 PM</div></div></div>';
    }

    var extras = extraMsgs[currentAgent] || [];
    thread.innerHTML = baseHTML + extras.join("");

    if (currentAgent === "atlas" && approvalState === "pending") {
      document.getElementById("act-allow").onclick = function () {
        approvalState = "allowed";
        document.getElementById("sb-atlas-badge").hidden = true;
        renderStage();
      };
      document.getElementById("act-deny").onclick = function () {
        approvalState = "denied";
        document.getElementById("sb-atlas-badge").hidden = true;
        renderStage();
      };
    }
    var wakeBtn = document.getElementById("act-wake");
    if (wakeBtn) {
      wakeBtn.onclick = function () {
        ledgerRunning = true;
        document.getElementById("sb-ledger-dot").className = "st run";
        document.getElementById("sb-ledger-sub").textContent = "Finance reports · Running";
        renderStage();
      };
    }
    var saveBtn = document.getElementById("act-save-secret");
    if (saveBtn) saveBtn.onclick = function () { secretSaved = true; renderStage(); };
    var gb = document.getElementById("act-give-back");
    if (gb) gb.onclick = function () { computerGivenBack = true; renderStage(); };
    var op = document.getElementById("act-open-pc");
    if (op) op.onclick = function () { op.textContent = "Desktop stream open"; };

    thread.scrollTop = thread.scrollHeight;
    renderInspector();
  }

  document.querySelectorAll(".ag-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll(".ag-btn").forEach(function (b) { b.classList.remove("on"); });
      btn.classList.add("on");
      currentAgent = btn.getAttribute("data-agent");
      currentInspTab = agents[currentAgent].activeTab;
      demoFrame.classList.remove("show-list");
      renderStage();
    });
  });

  document.getElementById("v-desk").onclick = function () {
    this.classList.add("on");
    document.getElementById("v-phone").classList.remove("on");
    demoFrame.classList.remove("phone-mode", "show-list");
  };
  document.getElementById("v-phone").onclick = function () {
    this.classList.add("on");
    document.getElementById("v-desk").classList.remove("on");
    demoFrame.classList.add("phone-mode");
    demoFrame.classList.remove("show-list");
  };

  function sendDemoMessage(text) {
    var clean = text.trim();
    if (!clean) return;
    var a = agents[currentAgent];
    if (!extraMsgs[currentAgent]) extraMsgs[currentAgent] = [];
    var esc = clean.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    var lower = clean.toLowerCase();
    var reply = lower.indexOf("create") !== -1
      ? '<div class="card-ui warm"><div class="card-ui-hd"><span class="card-ui-title">Setup card: QA Runner</span><span class="card-ui-tag">Ready to boot</span></div><p class="card-ui-desc">MicroVM: 1 vCPU / 2 GiB · Connection: GitHub (read only) · Model: Claude Sonnet. Click Create to save the agent and start its machine.</p></div>'
      : (lower.indexOf("routine") !== -1
        ? '<div class="card-ui"><div class="card-ui-hd"><span class="card-ui-title">Routine saved: Fridays 09:00</span><span class="card-ui-tag">Cron active</span></div><p class="card-ui-desc">castbot will wake ' + a.name + '\'s MicroVM every Friday at 09:00 and post the PR summary in its own thread.</p></div>'
        : '<div class="msg-a"><span class="av sm ' + a.color + '">' + a.letter + '</span><div class="msg-a-body">Got it. Running that inside my isolated MicroVM now. If any write needs approval, a card will appear right here.<div class="msg-a-stamp">Just now · Streaming via SSE</div></div></div>');
    extraMsgs[currentAgent].push('<div class="msg-u">' + esc + "</div>" + reply);
    renderStage();
  }

  document.getElementById("demo-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var inp = document.getElementById("demo-input");
    sendDemoMessage(inp.value);
    inp.value = "";
  });
  document.querySelectorAll(".qp").forEach(function (btn) {
    btn.addEventListener("click", function () {
      sendDemoMessage(btn.getAttribute("data-qp"));
    });
  });
  document.getElementById("sb-new").addEventListener("click", function () {
    sendDemoMessage("Create a QA agent with Playwright and GitHub read access");
  });

  renderStage();

  /* ---------- Interactive Wire Inspector ---------- */
  var wires = {
    gh: [
      { cls: "", title: "1. Guest -> Loopback (127.0.0.1:8090)", body: "POST /egress/http\nprovider: github\npath: /repos/org/docs/pulls\nAuthorization: (none in guest)" },
      { cls: "", title: "2. Control Plane Check", body: "sha256(method+path+body): 9f4a...c81e\nApproval card: APPROVED (single-use)\nVault lookup: GITHUB_CONNECTION" },
      { cls: "ok", title: "3. Host -> api.github.com:443", body: "HTTPS 443 public IP verified\nAuthorization: Bearer gho_*** (injected)\nResponse scrubbed -> 201 Created" }
    ],
    llm: [
      { cls: "", title: "1. Cast Runtime -> castlet", body: "X-Castbot-Model-Proxy: 1\nAuthorization: Bearer boot_placeholder_9a2f\n(real provider key never in VM)" },
      { cls: "", title: "2. Control Plane Model Proxy", body: "Verified machine token + agent model\nRate & in-flight cap: OK\nInjected: CASTBOT_PROVIDER_KEY_ANTHROPIC" },
      { cls: "ok", title: "3. Upstream -> SSE Thread", body: "Key & request body never logged\nTokens stream back to MicroVM\nBrowser catches up on reconnect" }
    ],
    ssrf: [
      { cls: "", title: "1. Guest Request Attempt", body: "GET http://169.254.169.254/metadata/v1/\nor 302 redirect to evil.example" },
      { cls: "err", title: "2. Allowlist & Resolver Guard", body: "Non-HTTPS / IP literal rejected\nPrivate, loopback, link-local blocked\nOff-allowlist redirects refused" },
      { cls: "err", title: "3. Fixed Refusal Returned", body: "HTTP 403 Forbidden\n{\"error\":\"redirect_refused\"}\nUpstream dialed: false" }
    ]
  };

  function renderWire(k) {
    document.getElementById("wire-cols").innerHTML = wires[k].map(function (c) {
      return '<div class="wire-col ' + c.cls + '"><b>' + c.title + '</b><pre class="wire-pre">' + c.body + "</pre></div>";
    }).join("");
  }

  document.querySelectorAll("[data-wire]").forEach(function (b) {
    b.onclick = function () {
      document.querySelectorAll("[data-wire]").forEach(function (x) { x.classList.remove("on"); });
      b.classList.add("on");
      renderWire(b.getAttribute("data-wire"));
    };
  });
  renderWire("gh");

  /* ---------- 7 Surfaces Interactive Explorer ---------- */
  var surfaces = [
    {
      title: "Dedicated MicroVMs",
      short: "Pause when idle, wake on demand",
      heading: "One chat, one isolated computer.",
      body: "Every agent boots inside its own DigitalOcean MicroVM running the Cast runtime, git, ripgrep, Node.js, Go, gh, and doctl. Machines pause automatically when idle, then wake on your next message with workspace files intact.",
      visual:
        '<div class="tp-row">' +
          '<div><div class="tp-kicker">Machine lifecycle</div><b class="tp-title">mkc1 · 1 vCPU / 2 GiB · castbot-runtime:0331d97</b><div class="tp-sub">Packages in /app/.local persist across pause and resume.</div></div>' +
          '<span class="vm-pill run"><i></i>Auto-pause enabled</span>' +
        "</div>",
      facts: [
        { k: "Persistence", v: "Workspace survives pause and resume" },
        { k: "Upgrades", v: "Replace runtime and copy memory cleanly" },
        { k: "Safety net", v: "Roll back to the previous runtime image" }
      ]
    },
    {
      title: "Approvals and Auto policy",
      short: "Exact-hash write gates + LLM judge",
      heading: "Reads fly. Risky writes wait for you.",
      body: "Set each connection tool to Ask, Always allow, or Deny, or enable Auto mode with an LLM risk judge. Every approval card binds to the exact hash of method, path, query, and body so a different request can never slip through.",
      visual:
        '<div class="tp-policy-grid">' +
          '<div class="tp-policy-pill ok">git fetch -> READ (Auto)</div>' +
          '<div class="tp-policy-pill acc">bash -> AUTO LLM JUDGE</div>' +
          '<div class="tp-policy-pill">POST /pulls -> HASH CARD</div>' +
        "</div>",
      facts: [
        { k: "Binding", v: "Single-use hash of exact request args" },
        { k: "Auto judge", v: "Evaluates ambiguous calls with your key" },
        { k: "Window", v: "10-minute card expiry with audit trail" }
      ]
    },
    {
      title: "Vault and Connections",
      short: "Zero tokens inside the guest",
      heading: "Credentials stay on the host, always.",
      body: "Store API keys and OAuth tokens in the encrypted SQLite vault. When an agent calls GitHub, DigitalOcean, Slack, or your model provider, castlet forwards through the control plane where the real token is attached and scrubbed from responses.",
      visual:
        '<div class="tp-row tp-mono">' +
          '<span>Guest sees: <code class="tp-tx2">grant=github (0 secret bytes)</code></span>' +
          '<span class="tp-ok">Control plane: CASTBOT_SECRETS_KEY (0600)</span>' +
        "</div>",
      facts: [
        { k: "Encryption", v: "Dedicated CASTBOT_SECRETS_KEY at rest" },
        { k: "Secret cards", v: "Agents request keys via masked UI cards" },
        { k: "Egress guard", v: "HTTPS 443 allowlist, no private IP dial" }
      ]
    },
    {
      title: "Routines",
      short: "Scheduled prompts on the VM",
      heading: "Work that runs while you sleep.",
      body: "Attach cron schedules to any agent. When a routine fires, castbot wakes that agent's MicroVM, runs the prompt in its own thread, streams progress, and lets the machine pause once finished.",
      visual:
        '<div class="tp-row">' +
          '<div><div class="tp-kicker">0 8 * * 1 · MONDAY MORNING BRIEF</div><div class="tp-title">Wake Ledger -> Pull metrics -> Publish Page -> Pause VM</div></div>' +
          '<span class="card-ui-tag">Own thread</span>' +
        "</div>",
      facts: [
        { k: "Isolation", v: "Runs in a dedicated routine thread" },
        { k: "Lifecycle", v: "Auto-wakes paused machines on schedule" },
        { k: "Visibility", v: "Full history and outputs waiting in chat" }
      ]
    },
    {
      title: "Live Computer",
      short: "Human takeover for login flows",
      heading: "Step into the screen, then hand it back.",
      body: "When an agent hits a browser sign-in or human-only form inside its desktop environment, it drops a handoff card in chat. Open the live computer, finish the step directly without pasting a password into chat, and click Give back.",
      visual:
        '<div class="tp-row">' +
          '<div><b class="tp-title">The computer is yours</b><div class="tp-sub">Finish the step on the live desktop, then give it back. Never paste a password into chat.</div></div>' +
          '<div class="tp-actions"><span class="btn sm">Open the computer</span><span class="btn pri sm">Give back</span></div>' +
        "</div>",
      facts: [
        { k: "Zero password chat", v: "Sign in on desktop, never in transcripts" },
        { k: "One-click handoff", v: "Take control and give it back cleanly" },
        { k: "Built-in panel", v: "Streams directly inside the agent drawer" }
      ]
    },
    {
      title: "Agent Pages",
      short: "Interactive reports you can share",
      heading: "Turn agent outputs into live pages.",
      body: "Agents can build clean, interactive pages with metrics, charts, range filters, and tables right inside castbot. View them inline from a chat card or share them via a link or workspace invite.",
      visual:
        "<div>" +
          '<div class="tp-page-hd"><b class="tp-title">Trial results · 12 finished</b><span class="tp-page-tag">Share link active</span></div>' +
          '<div class="mini-bars">' +
            '<div class="mini-bar-col"><div class="mini-bar bar-h-56"></div></div>' +
            '<div class="mini-bar-col"><div class="mini-bar bar-h-26"></div></div>' +
            '<div class="mini-bar-col"><div class="mini-bar bar-h-78"></div></div>' +
            '<div class="mini-bar-col"><div class="mini-bar bar-h-44"></div></div>' +
            '<div class="mini-bar-col"><div class="mini-bar bar-h-92"></div></div>' +
          "</div>" +
          '<div class="tp-page-days"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span></div>' +
        "</div>",
      facts: [
        { k: "Rich outputs", v: "Charts, tables, and interactive filters" },
        { k: "Sharing", v: "Share via link or invited teammates" },
        { k: "Editable", v: "Clean reader view with on-demand editing" }
      ]
    },
    {
      title: "Groups and Delegation",
      short: "Multi-agent chats and teams",
      heading: "Let specialists hand work to each other.",
      body: "Put two or more agents in a group and target replies with @Name. Enable delegation so your main assistant CastBot can message specialist agents directly. Invite another person to the workspace while keeping each user's agents, secrets, and machines isolated.",
      visual:
        '<div class="tp-group-row">' +
          '<span class="av sm coral">C</span><b>CastBot</b>' +
          '<span class="tp-tx3">delegated to</span>' +
          '<span class="av sm amber">A</span><b>@Atlas</b>' +
          '<span class="tp-tx3">and</span>' +
          '<span class="av sm lilac">J</span><b>@Juniper</b>' +
        "</div>",
      facts: [
        { k: "First agent", v: "CastBot arrives pinned with delegation on" },
        { k: "Groups", v: "Coordinate agents in shared threads" },
        { k: "Tenant isolation", v: "Every row scoped by user and workspace" }
      ]
    }
  ];

  var activeSurface = 0;
  function renderSurfaces() {
    document.getElementById("surface-tabs").innerHTML = surfaces.map(function (s, i) {
      return '<button class="tab-btn' + (i === activeSurface ? " on" : "") + '" type="button" data-idx="' + i + '">' +
        "<b>" + s.title + "</b><span>" + s.short + "</span></button>";
    }).join("");

    var cur = surfaces[activeSurface];
    document.getElementById("surface-panel").innerHTML =
      '<div><div class="sec-kicker sec-kicker-tight">0' + (activeSurface + 1) + " / 07</div>" +
      "<h3>" + cur.heading + '</h3><p class="tp-desc">' + cur.body + "</p></div>" +
      '<div class="tp-visual">' + cur.visual + "</div>" +
      '<div class="tab-facts">' +
      cur.facts.map(function (f) {
        return '<div class="fact"><div class="fact-k">' + f.k + '</div><div class="fact-v">' + f.v + "</div></div>";
      }).join("") + "</div>";

    document.querySelectorAll("#surface-tabs .tab-btn").forEach(function (b) {
      b.onclick = function () {
        activeSurface = Number(b.getAttribute("data-idx"));
        renderSurfaces();
      };
    });
  }
  renderSurfaces();

  /* ---------- Connections Filter ---------- */
  document.querySelectorAll(".cf-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var cat = btn.getAttribute("data-cat");
      document.querySelectorAll(".cf-btn").forEach(function (b) { b.classList.remove("on"); });
      btn.classList.add("on");
      document.querySelectorAll("#conn-grid .conn-card").forEach(function (card) {
        card.hidden = cat !== "all" && card.getAttribute("data-cat") !== cat;
      });
    });
  });

  /* ---------- Install Command Tabs & Copy ---------- */
  var installCmds = {
    interactive: "curl -fsSL https://raw.githubusercontent.com/scott/castbot/main/scripts/install.sh | bash",
    headless: "CASTBOT_INSTALL_NONINTERACTIVE=1 CASTBOT_ADMIN_EMAIL=you@example.com CASTBOT_ADMIN_NAME=\"Your Name\" CASTBOT_ADMIN_PASSWORD=\"...\" bash install.sh",
    source: "git clone https://github.com/scott/castbot.git && cd castbot && go run ./cmd/castbot"
  };

  document.querySelectorAll("[data-inst]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll("[data-inst]").forEach(function (b) { b.classList.remove("on"); });
      btn.classList.add("on");
      document.getElementById("install-cmd").textContent = installCmds[btn.getAttribute("data-inst")];
    });
  });

  document.getElementById("copy-cmd").addEventListener("click", function () {
    var btn = this;
    var text = document.getElementById("install-cmd").textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(text);
    btn.textContent = "Copied";
    setTimeout(function () { btn.textContent = "Copy"; }, 1800);
  });
})();

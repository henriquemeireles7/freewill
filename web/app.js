(() => {
  "use strict";

  const state = {
    view: "overview",
    pulse: null,
    tasks: [],
    activity: [],
    connected: false,
    loaded: { overview: false, loops: false, board: false, otel: false, experiments: false, gen3: false },
  };
  const $ = (id) => document.getElementById(id);

  function markViewLoaded(name) {
    state.loaded[name] = true;
    const sec = $(`view-${name}`);
    if (sec) sec.setAttribute("data-view-loaded", "true");
  }

  function esc(val) {
    return String(val == null ? "" : val).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function pickList(data, keys) {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== "object") return [];
    for (const k of keys) { if (Array.isArray(data[k])) return data[k]; }
    return [];
  }

  function fmtTime(ms) {
    if (!ms) return "--";
    const d = new Date(Number(ms));
    return Number.isNaN(d.getTime()) ? String(ms) : d.toLocaleTimeString();
  }

  function fmtNum(v, digits = 1) {
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(digits) : "0.0";
  }

  function showToast(msg, isError = false) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.className = isError ? "toast is-error" : "toast";
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { el.hidden = true; }, 4500);
  }

  function pushActivity(summary) {
    state.activity.unshift({ ts: new Date().toLocaleTimeString(), summary });
    if (state.activity.length > 12) state.activity.pop();
    const list = $("activity-log");
    if (list) list.innerHTML = state.activity.map((a) => `<li><span>${esc(a.summary)}</span><span class="mono muted">${esc(a.ts)}</span></li>`).join("");
  }

  // ---------- API token (FREEWILL_API_TOKEN) ----------
  // The token is kept in sessionStorage (this tab only) unless the operator ticks "Remember",
  // then in localStorage. It only ever leaves the page as an Authorization header: never in a
  // URL, a log line, a toast or the activity feed.
  const TOKEN_KEY = "freewill_api_token";
  const auth = { token: "", remembered: false, required: false, rejected: false, prompted: false };
  const storageOf = (name) => { try { return window[name] || null; } catch (_) { return null; } };

  function readToken() {
    for (const name of ["sessionStorage", "localStorage"]) {
      try {
        const v = (storageOf(name) && storageOf(name).getItem(TOKEN_KEY)) || "";
        if (v) return { token: v, remembered: name === "localStorage" };
      } catch (_) { /* storage blocked: the token lives in memory only */ }
    }
    return { token: "", remembered: false };
  }

  function writeToken(token, remember) {
    for (const name of ["sessionStorage", "localStorage"]) {
      try { if (storageOf(name)) storageOf(name).removeItem(TOKEN_KEY); } catch (_) { /* storage blocked */ }
    }
    auth.token = token;
    auth.remembered = Boolean(token && remember);
    if (!token) return;
    try { storageOf(remember ? "localStorage" : "sessionStorage").setItem(TOKEN_KEY, token); } catch (_) { /* memory only */ }
  }

  // Header values cannot hold spaces or control bytes, and fetch() throws on non-Latin-1 text.
  const tokenProblem = (tok) => (!tok ? "Enter the token." : tok.length > 512 ? "That token is too long."
    : /[^\x21-\x7e]/.test(tok) ? "Tokens cannot contain spaces or non-ASCII characters." : "");

  const unavailable = (what) => (auth.required ? `Locked: enter the API token to load ${what}.` : `Unable to load ${what}.`);

  function renderAuth() {
    const banner = $("auth-banner"), btn = $("btn-token");
    if (banner) banner.hidden = !auth.required;
    const txt = $("auth-banner-text");
    if (txt) {
      txt.textContent = auth.rejected
        ? "The server rejected the saved token. Enter the current FREEWILL_API_TOKEN to unlock the panels."
        : "This server has FREEWILL_API_TOKEN set, so every panel stays locked until you enter it.";
    }
    if (btn) btn.setAttribute("data-token", auth.token ? "set" : auth.required ? "missing" : "none");
    const forget = $("auth-forget");
    if (forget) forget.hidden = !auth.token;
  }

  function openAuthDialog() {
    const dlg = $("auth-dialog");
    if (!dlg || dlg.open) return;
    $("auth-token-input").value = "";
    $("auth-remember").checked = auth.remembered;
    const msg = $("auth-error");
    msg.hidden = !auth.rejected;
    msg.textContent = auth.rejected ? "The last token was rejected (401)." : "";
    renderAuth();
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
    $("auth-token-input").focus();
  }

  function closeAuthDialog() {
    const dlg = $("auth-dialog");
    $("auth-token-input").value = "";
    if (dlg && dlg.open) { if (typeof dlg.close === "function") dlg.close(); else dlg.removeAttribute("open"); }
  }

  function onUnauthorized(sentToken) {
    // A reply to a request sent with an older token (or none) says nothing about the current one.
    if (sentToken !== auth.token) return;
    if (sentToken) { writeToken("", false); auth.rejected = true; }
    const first = !auth.required;
    auth.required = true;
    setStatus(false);
    renderAuth();
    if (first && !auth.prompted) { auth.prompted = true; openAuthDialog(); }
  }

  async function api(path, opts = {}) {
    const headers = Object.assign({ Accept: "application/json" }, opts.headers || {});
    const sentToken = auth.token;
    if (sentToken) headers.Authorization = `Bearer ${sentToken}`;
    // A value fetch() cannot put in a header is left to the server's project_id validation.
    if (opts.project && /^[\x21-\x7e]{1,64}$/.test(opts.project)) headers["X-Freewill-Project"] = opts.project;
    let body = opts.body;
    if (body && typeof body === "object" && !(body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(body);
    }
    const res = await fetch(path, { method: opts.method || "GET", headers, body, credentials: "same-origin", referrerPolicy: "no-referrer" });
    const text = await res.text();
    let parsed = {};
    try { parsed = text ? JSON.parse(text) : {}; } catch (_) { parsed = { raw: text }; }
    if (res.status === 401) {
      onUnauthorized(sentToken);
      const err = new Error(sentToken ? "API token rejected (401). Enter a valid token." : "API token required (401). Use the API token button to unlock.");
      err.auth = true;
      throw err;
    }
    if (!res.ok) throw new Error(parsed.error || `${res.status} ${res.statusText}`);
    return parsed;
  }

  function setStatus(ok) {
    state.connected = ok;
    const pill = $("status-pill"), label = $("status-text");
    if (!pill || !label) return;
    const locked = !ok && auth.required;
    pill.className = ok ? "pill pill-connected" : locked ? "pill pill-locked" : "pill pill-offline";
    label.textContent = ok ? "Connected" : locked ? "Token required" : "Offline";
  }

  async function saveToken(e) {
    e.preventDefault();
    const tok = $("auth-token-input").value.trim();
    const problem = tokenProblem(tok);
    if (problem) { const msg = $("auth-error"); msg.textContent = problem; msg.hidden = false; return; }
    writeToken(tok, $("auth-remember").checked);
    auth.required = false;
    auth.rejected = false;
    auth.prompted = false;
    closeAuthDialog();
    renderAuth();
    await Promise.allSettled([preloadAllViews(), state.view === "overview" ? Promise.resolve() : syncActiveView()]);
    if (auth.required) return;
    pushActivity(auth.remembered ? "API token accepted, kept on this device" : "API token accepted for this tab");
    showToast("API token accepted. Panels unlocked.");
  }

  function forgetToken() {
    writeToken("", false);
    closeAuthDialog();
    renderAuth();
    pushActivity("API token forgotten");
    syncActiveView();
  }

  function bindAuth() {
    $("btn-token").addEventListener("click", openAuthDialog);
    $("auth-banner-btn").addEventListener("click", openAuthDialog);
    $("form-auth").addEventListener("submit", saveToken);
    $("auth-cancel").addEventListener("click", closeAuthDialog);
    $("auth-forget").addEventListener("click", forgetToken);
    $("auth-dialog").addEventListener("close", () => { $("auth-token-input").value = ""; });
  }

  function applyTheme(theme) {
    const next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("freewill_theme", next); } catch (err) { state.storageWarning = String(err); }
    const lbl = $("theme-label");
    if (lbl) lbl.textContent = next === "dark" ? "Light Mode" : "Dark Mode";
  }

  function renderPulse(p) {
    state.pulse = p;
    $("kpi-loops").textContent = `${p.workflows_active || 0} / ${p.dlq_open || 0}`;
    $("kpi-board").textContent = `${p.board_open || 0} / ${p.board_in_progress || 0} / ${p.active_locks || 0}`;
    $("kpi-otel").textContent = `${p.otel_spans || 0} / ${p.otel_errors_open || 0}`;
    $("kpi-exp").textContent = `${p.experiments_active || 0} / ${p.axioms_playbook || 0}`;
    $("kpi-gen3").textContent = `${p.gen3_healed_zero || 0} / ${p.approvals_pending || 0}`;
    $("kpi-health").textContent = `${p.probes_unhealthy || 0} / ${p.incidents_open || 0}`;
    $("meta-version").textContent = `freewill ${p.version || "0.1.0"}`;
    $("meta-sync").textContent = fmtTime(p.ts_ms || Date.now());
    $("ov-counts").textContent = `${p.board_done || 0} done / ${p.workflows_total || 0} loops`;

    const active = Boolean(p.kill_switch_active);
    $("btn-kill-switch").setAttribute("aria-pressed", String(active));
    $("kill-switch-label").textContent = active ? "Kill Switch: ON" : "Kill Switch: Off";
    const ksBadge = $("ks-state-badge");
    ksBadge.textContent = active ? "ENGAGED" : "DISENGAGED";
    ksBadge.className = active ? "badge badge-terracotta" : "badge badge-teal";
    if (p.kill_switch_reason && !$("ks-reason").value) $("ks-reason").value = p.kill_switch_reason;
  }

  async function loadPulse() {
    try { const p = await api("/api/pulse"); setStatus(true); renderPulse(p); }
    catch (_) { setStatus(false); }
  }

  async function loadApprovals() {
    const box = $("approvals-container");
    try {
      const items = pickList(await api("/api/approvals?only_pending=true"), ["approvals", "items", "data"]).filter((a) => !a.status || a.status === "pending");
      if (!items.length) {
        box.innerHTML = `<div class="empty-state">No pending Four-Stops approvals. Money-gated actions pause here until a human submits an explicit approval token.</div>`;
        markViewLoaded("overview");
        return;
      }
      box.innerHTML = items.map((a) => `
        <div class="item-card" data-approval-id="${esc(a.id)}">
          <div class="item-meta">
            <div class="item-title">${esc(a.title || a.action_kind || a.id)}</div>
            <div class="item-sub mono"><span>${esc(a.id)}</span><span>project=${esc(a.project_id || "freewill")}</span><span>action=${esc(a.action_kind || "money_gated")}</span></div>
          </div>
          <div class="item-actions">
            <input type="text" class="approval-token-input" placeholder="Approval token" aria-label="Approval token for ${esc(a.id)}">
            <button type="button" class="btn btn-primary btn-sm" data-decide="approved" data-id="${esc(a.id)}">Approve</button>
            <button type="button" class="btn btn-danger-outline btn-sm" data-decide="rejected" data-id="${esc(a.id)}">Reject</button>
          </div>
        </div>`).join("");
      markViewLoaded("overview");
    } catch (_) {
      box.innerHTML = `<div class="empty-state">${auth.required ? unavailable("Four-Stops approvals") : "Approvals endpoint unreachable. Start freewill serve to review pending Four-Stops tokens."}</div>`;
    }
  }

  async function toggleKillSwitch(reasonText) {
    const nextActive = !(state.pulse && state.pulse.kill_switch_active);
    const reason = reasonText || (nextActive ? "operator-halt" : "operator-resume");
    try {
      await api("/api/workflows/kill-switch", { method: "POST", body: { active: nextActive, reason } });
      pushActivity(`Kill switch ${nextActive ? "ENGAGED" : "DISENGAGED"} (${reason})`);
      showToast(`Global kill switch ${nextActive ? "engaged" : "disengaged"}.`);
      await loadPulse();
    } catch (err) { showToast(`Kill switch failed: ${err.message}`, true); }
  }

  function formatTrigger(w) {
    const kind = w.trigger_kind || "cron";
    if (kind === "webhook") return `webhook ${w.webhook_path || "/"}`;
    if (kind === "cron") return `cron ${w.cron_interval_ms || 0}ms`;
    return kind;
  }

  async function loadLoops() {
    const wfBody = $("workflows-tbody"), dlqBody = $("dlq-tbody");
    const [wfRes, dlqRes] = await Promise.allSettled([api("/api/workflows"), api("/api/workflows/dlq")]);
    if (wfRes.status === "fulfilled") {
      const wfs = pickList(wfRes.value, ["workflows", "items", "data"]);
      wfBody.innerHTML = wfs.length ? wfs.map((w) => {
        const paused = Boolean(w.paused);
        return `<tr>
          <td><strong>${esc(w.name || w.id)}</strong><div class="mono muted">${esc(w.id)}</div></td>
          <td class="mono">${esc(w.project_id || "freewill")}</td>
          <td class="mono">${esc(formatTrigger(w))}</td>
          <td><span class="badge ${paused ? "badge-amber" : "badge-teal"}">${paused ? "PAUSED" : "ACTIVE"}</span> ${w.money_gated ? `<span class="badge badge-terracotta">MONEY</span>` : ""}</td>
          <td class="mono">${esc(w.run_count ?? 0)}</td>
          <td class="row-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-wf-pause="${esc(w.id)}" data-paused="${paused ? "1" : "0"}">${paused ? "Resume" : "Pause"}</button>
            <button type="button" class="btn btn-primary btn-sm" data-wf-trigger="${esc(w.id)}">Trigger</button>
          </td></tr>`;
      }).join("") : `<tr><td colspan="6" class="empty-cell">No workflows registered yet.</td></tr>`;
    } else {
      wfBody.innerHTML = `<tr><td colspan="6" class="empty-cell">${unavailable("workflows from /api/workflows")}</td></tr>`;
    }

    if (dlqRes.status === "fulfilled") {
      const dlqs = pickList(dlqRes.value, ["dlq", "dead_letters", "items", "data"]);
      dlqBody.innerHTML = dlqs.length ? dlqs.map((d) => `<tr>
        <td class="mono">${esc(d.id)}</td><td class="mono">${esc(d.workflow_id || "--")}</td>
        <td>${esc(d.error_msg || "execution error")}</td>
        <td><span class="badge ${d.replayed ? "badge-teal" : "badge-terracotta"}">${d.replayed ? "REPLAYED" : "OPEN"}</span></td>
        <td>${d.replayed ? "--" : `<button type="button" class="btn btn-secondary btn-sm" data-dlq-replay="${esc(d.id)}">Replay</button>`}</td></tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">Dead-letter queue is clear.</td></tr>`;
    } else {
      dlqBody.innerHTML = `<tr><td colspan="5" class="empty-cell">${unavailable("dead-letter queue")}</td></tr>`;
    }
    markViewLoaded("loops");
  }

  function renderTasks() {
    const q = ($("board-search").value || "").trim().toLowerCase();
    const st = $("board-status").value;
    const tag = ($("board-tag").value || "").trim().toLowerCase();
    const list = $("board-tasks-list");
    const filtered = state.tasks.filter((t) => {
      if (st && t.status !== st) return false;
      if (tag && !String(t.tags_csv || "").toLowerCase().includes(tag)) return false;
      if (q && !`${t.id} ${t.project_id || ""} ${t.title} ${t.owner} ${t.surface} ${t.tags_csv}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (!filtered.length) { list.innerHTML = `<div class="empty-state">No tasks match the active filter.</div>`; return; }
    list.innerHTML = filtered.map((t) => {
      const cls = t.status === "done" ? "badge-teal" : t.status === "in_progress" ? "badge-cobalt" : "badge-neutral";
      return `<div class="item-card" data-task-id="${esc(t.id)}">
        <div class="item-meta">
          <div class="item-title"><span class="badge ${cls}">${esc(t.status || "open")}</span> ${esc(t.title)}</div>
          <div class="item-sub mono">
            <span>${esc(t.id)}</span><span>project=${esc(t.project_id || "freewill")}</span><span>p=${esc(t.priority ?? 50)}</span>
            ${t.owner ? `<span>owner=${esc(t.owner)}</span>` : ""}
            ${t.surface ? `<span>surface=${esc(t.surface)}</span>` : ""}
            ${t.tags_csv ? `<span>tags=${esc(t.tags_csv)}</span>` : ""}
            ${t.proof_sha ? `<span class="text-teal">proof=${esc(t.proof_sha)}</span>` : ""}
          </div>
        </div>
        <div class="item-actions">
          ${t.status === "open" ? `<button type="button" class="btn btn-secondary btn-sm" data-task-claim="${esc(t.id)}">Claim</button>` : ""}
          ${t.status !== "done" ? `<input type="text" class="proof-sha-input mono" placeholder="proof SHA" aria-label="Proof SHA for ${esc(t.id)}"><button type="button" class="btn btn-primary btn-sm" data-task-done="${esc(t.id)}">Complete</button>` : ""}
        </div></div>`;
    }).join("");
  }

  async function loadBoard() {
    const locksBody = $("locks-tbody");
    const [tasksRes, locksRes] = await Promise.allSettled([api("/api/board/tasks"), api("/api/board/locks")]);
    if (tasksRes.status === "fulfilled") {
      state.tasks = pickList(tasksRes.value, ["tasks", "items", "data"]);
      renderTasks();
    } else {
      state.tasks = [];
      $("board-tasks-list").innerHTML = `<div class="empty-state">${unavailable("tasks from /api/board/tasks")}</div>`;
    }
    if (locksRes.status === "fulfilled") {
      const locks = pickList(locksRes.value, ["locks", "items", "data"]);
      locksBody.innerHTML = locks.length ? locks.map((l) => `<tr>
        <td class="mono">${esc(l.surface_key || l.surface)}</td><td class="mono">${esc(l.project_id || "freewill")}</td>
        <td class="mono">${esc(l.task_id || "--")}</td><td class="mono">${esc(l.owner || "--")}</td><td class="mono">${esc(fmtTime(l.expires_ms))}</td></tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">No active surface collision locks.</td></tr>`;
    } else {
      locksBody.innerHTML = `<tr><td colspan="5" class="empty-cell">${unavailable("surface locks")}</td></tr>`;
    }
    markViewLoaded("board");
  }

  async function loadOtel() {
    const rBody = $("rollups-tbody"), eBody = $("errors-tbody");
    const [rRes, eRes] = await Promise.allSettled([api("/api/otel/rollups"), api("/api/otel/errors")]);
    if (rRes.status === "fulfilled") {
      const rollups = pickList(rRes.value, ["rollups", "items", "data"]);
      rBody.innerHTML = rollups.length ? rollups.map((r) => `<tr>
        <td class="mono"><strong>${esc(r.service || "--")}</strong><div class="muted">${esc(r.project_id || "freewill")}</div></td>
        <td class="mono">${esc(r.name || r.operation || "*")}</td>
        <td class="mono">${esc(r.count ?? r.span_count ?? 0)}</td><td class="mono">${fmtNum(r.avg_ms)}</td>
        <td class="mono">${fmtNum(r.p50_ms)}</td><td class="mono">${fmtNum(r.p95_ms)}</td><td class="mono">${fmtNum(r.p99_ms)}</td></tr>`).join("")
        : `<tr><td colspan="7" class="empty-cell">No latency rollups yet.</td></tr>`;
    } else {
      rBody.innerHTML = `<tr><td colspan="7" class="empty-cell">${unavailable("OTel rollups")}</td></tr>`;
    }

    if (eRes.status === "fulfilled") {
      const errs = pickList(eRes.value, ["errors", "items", "data"]);
      eBody.innerHTML = errs.length ? errs.map((e) => `<tr>
        <td class="mono"><strong>${esc(e.service || "--")}</strong><div class="muted">${esc(e.project_id || "freewill")}</div></td>
        <td><strong>${esc(e.error_type || "Error")}</strong>: ${esc(e.message || "")}</td>
        <td class="mono">${esc(e.count ?? 1)}</td><td class="mono">${esc(e.recent_15m ?? 0)}</td>
        <td><span class="badge ${e.spike_alert ? "badge-terracotta" : "badge-neutral"}">${e.spike_alert ? "SPIKE" : "NORMAL"}</span></td></tr>`).join("")
        : `<tr><td colspan="5" class="empty-cell">No grouped errors recorded.</td></tr>`;
    } else {
      eBody.innerHTML = `<tr><td colspan="5" class="empty-cell">${unavailable("grouped errors")}</td></tr>`;
    }
    markViewLoaded("otel");
  }

  async function loadExperiments() {
    const expBody = $("experiments-tbody"), axBody = $("axioms-tbody");
    const [expRes, axRes] = await Promise.allSettled([api("/api/experiments"), api("/api/axioms")]);
    if (expRes.status === "fulfilled") {
      const exps = pickList(expRes.value, ["experiments", "items", "data"]);
      expBody.innerHTML = exps.length ? exps.map((e) => {
        const srmBad = Boolean(e.srm_detected || e.srm_alert || e.srm_status === "mismatch" || e.status === "halted_srm");
        return `<tr>
          <td><strong>${esc(e.name || e.id)}</strong><div class="mono muted">${esc(e.id)} · ${esc(e.project_id || "freewill")}</div></td>
          <td class="mono">${esc(e.surface || "--")}</td>
          <td class="mono">${esc(e.control_weight ?? 50)} / ${esc(e.treatment_weight ?? 50)}</td>
          <td><span class="badge ${srmBad ? "badge-terracotta" : "badge-teal"}">${srmBad ? "SRM ALERT" : "SRM OK"}</span></td>
          <td><span class="badge ${srmBad ? "badge-terracotta" : "badge-cobalt"}">${esc(e.status || "running")}</span> ${e.winner ? `<span class="mono">${esc(e.winner)}</span>` : ""}</td>
          <td><button type="button" class="btn btn-secondary btn-sm" data-exp-eval="${esc(e.id)}">Evaluate</button></td></tr>`;
      }).join("") : `<tr><td colspan="6" class="empty-cell">No experiments configured yet.</td></tr>`;
    } else {
      expBody.innerHTML = `<tr><td colspan="6" class="empty-cell">${unavailable("experiments")}</td></tr>`;
    }

    if (axRes.status === "fulfilled") {
      const axioms = pickList(axRes.value, ["axioms", "items", "data"]);
      axBody.innerHTML = axioms.length ? axioms.map((a) => {
        const pct = Math.round(Math.max(0, Math.min(1, Number(a.confidence ?? a.posterior ?? 0.5))) * 100);
        const prior = Math.min(0.55, Number(a.prior ?? a.external_prior ?? 0));
        return `<tr>
          <td><strong>${esc(a.domain || "core")}</strong>: ${esc(a.statement || a.id)}<div class="mono muted">${esc(a.project_id || "freewill")}</div></td>
          <td class="mono">${fmtNum(prior, 2)} / 0.55</td>
          <td class="mono"><span class="conf-bar"><span class="conf-fill" style="width:${pct}%"></span></span>${pct}%</td>
          <td class="mono">${esc(a.proven_apps ?? a.apps_applicable ?? 0)}</td>
          <td><span class="badge ${a.status === "playbook_2apps" ? "badge-teal" : "badge-neutral"}">${esc(a.status || "candidate")}</span></td></tr>`;
      }).join("") : `<tr><td colspan="5" class="empty-cell">No Bayesian axioms registered yet.</td></tr>`;
    } else {
      axBody.innerHTML = `<tr><td colspan="5" class="empty-cell">${unavailable("axioms")}</td></tr>`;
    }
    markViewLoaded("experiments");
  }

  function tierBadge(tier) {
    if (tier === "l0_heal" || tier === "l0") return "badge-teal";
    if (tier === "four_stops_gate" || tier === "suppressed_four_stops") return "badge-terracotta";
    if (tier === "strong_ai_wake") return "badge-amber";
    return "badge-cobalt";
  }

  async function loadGen3Health() {
    const fBody = $("findings-tbody"), pBody = $("probes-tbody"), iBody = $("incidents-tbody"), rBody = $("rollbacks-tbody");
    const [fRes, pRes, iRes, rRes] = await Promise.allSettled([
      api("/api/gen3/findings"), api("/api/health/probes"), api("/api/health/incidents?only_open=true"), api("/api/health/rollbacks"),
    ]);

    if (fRes.status === "fulfilled") {
      const findings = pickList(fRes.value, ["findings", "items", "data"]);
      fBody.innerHTML = findings.length ? findings.map((f) => {
        const locked = Boolean(f.four_stops_action || f.money_gated);
        const lockLabel = f.four_stops_action || "money_gated";
        return `<tr>
          <td><strong>${esc(f.title || f.fingerprint || f.id)}</strong><div class="mono muted">${esc(f.id || f.finding_id)} · ${esc(f.project_id || "freewill")}</div></td>
          <td class="mono">${esc(f.system_id || "--")}</td>
          <td><span class="badge ${tierBadge(f.tier_used)}">${esc(f.tier_used || "l0")}</span></td>
          <td class="mono">${esc(f.state || "detected")}</td>
          <td>${locked ? `<span class="badge badge-terracotta">LOCKED: ${esc(lockLabel)}</span>` : `<span class="badge badge-neutral">Non-money</span>`}</td></tr>`;
      }).join("") : `<tr><td colspan="5" class="empty-cell">No Gen 3 findings recorded.</td></tr>`;
    } else {
      fBody.innerHTML = `<tr><td colspan="5" class="empty-cell">${unavailable("Gen 3 findings")}</td></tr>`;
    }

    if (pRes.status === "fulfilled") {
      const probes = pickList(pRes.value, ["probes", "items", "data"]);
      pBody.innerHTML = probes.length ? probes.map((p) => `<tr>
        <td><strong>${esc(p.name || p.id)}</strong><div class="mono muted">${esc(p.project_id || "freewill")}</div></td>
        <td class="mono">${esc(p.target || "--")}</td>
        <td class="mono">${esc(p.last_latency_ms ?? 0)}ms / ${esc(p.slo_latency_ms ?? 500)}ms</td>
        <td><span class="badge ${p.last_status === "healthy" ? "badge-teal" : p.last_status === "unhealthy" ? "badge-terracotta" : "badge-neutral"}">${esc(p.last_status || "unknown")}</span></td>
        <td>${p.money_gated ? `<span class="badge badge-terracotta">MONEY LOCK</span>` : `<span class="badge badge-neutral">AUTO</span>`}</td>
        <td><button type="button" class="btn btn-secondary btn-sm" data-probe-run="${esc(p.id)}">Run Probe</button></td></tr>`).join("")
        : `<tr><td colspan="6" class="empty-cell">No health probes configured.</td></tr>`;
    } else {
      pBody.innerHTML = `<tr><td colspan="6" class="empty-cell">${unavailable("health probes")}</td></tr>`;
    }

    if (iRes.status === "fulfilled") {
      const incs = pickList(iRes.value, ["incidents", "items", "data"]);
      iBody.innerHTML = incs.length ? incs.map((inc) => `<tr>
        <td><strong>${esc(inc.message || inc.id)}</strong><div class="mono muted">${esc(inc.probe_id || "")} · ${esc(inc.project_id || "freewill")}</div></td>
        <td><span class="badge badge-terracotta">${esc(inc.severity || "degraded")}</span></td>
        <td class="mono">${esc(inc.rollback_status || "none")}</td></tr>`).join("")
        : `<tr><td colspan="3" class="empty-cell">No open incidents.</td></tr>`;
    } else {
      iBody.innerHTML = `<tr><td colspan="3" class="empty-cell">${unavailable("incidents")}</td></tr>`;
    }

    if (rRes.status === "fulfilled") {
      const rbs = pickList(rRes.value, ["rollbacks", "items", "data"]);
      rBody.innerHTML = rbs.length ? rbs.map((rb) => `<tr>
        <td class="mono">${esc(rb.probe_id || "--")}<div class="muted">${esc(rb.project_id || "freewill")}</div></td>
        <td class="mono">${esc(rb.command || "--")}</td>
        <td><span class="badge ${rb.status === "executed" || rb.status === "succeeded" ? "badge-teal" : rb.status === "blocked_four_stops" ? "badge-terracotta" : "badge-amber"}">${esc(rb.status || "blocked")}</span></td></tr>`).join("")
        : `<tr><td colspan="3" class="empty-cell">No rollback hooks executed.</td></tr>`;
    } else {
      rBody.innerHTML = `<tr><td colspan="3" class="empty-cell">${unavailable("rollbacks")}</td></tr>`;
    }
    markViewLoaded("gen3");
  }

  // CRM screens hold PII, so crm.js loads on first use and never during preload or the 15s auto-sync.
  let crmScript = null;
  function loadCrm(viewName) {
    if (!crmScript) {
      // CRM code and styles stay off the first paint; both load in parallel on the first CRM visit.
      const fetchAsset = (tag, attrs, path) => new Promise((resolve, reject) => {
        const el = document.createElement(tag);
        Object.assign(el, attrs);
        el.onload = resolve;
        el.onerror = () => { el.remove(); reject(new Error(`could not load ${path}`)); };
        document.head.append(el);
      });
      crmScript = Promise.all([
        fetchAsset("link", { rel: "stylesheet", href: "/crm.css" }, "/crm.css"),
        fetchAsset("script", { src: "/crm.js" }, "/crm.js"),
      ]).catch((err) => { crmScript = null; throw err; })
        .finally(() => document.documentElement.setAttribute("data-crm-assets", "true"));
    }
    return crmScript.then(() => window.FreewillCrm.load(viewName)).catch((err) => {
      const root = document.querySelector(`#view-${viewName} [data-crm-root]`);
      if (root) root.textContent = `CRM screens unavailable: ${err.message}. Use Refresh to retry.`;
    });
  }

  function loadView(viewName, auto) {
    if (viewName.startsWith("crm-")) return auto ? Promise.resolve() : loadCrm(viewName);
    if (viewName === "overview") return loadApprovals();
    if (viewName === "loops") return loadLoops();
    if (viewName === "board") return loadBoard();
    if (viewName === "otel") return loadOtel();
    if (viewName === "experiments") return loadExperiments();
    if (viewName === "gen3") return loadGen3Health();
    return Promise.resolve();
  }

  async function syncActiveView(auto) {
    await Promise.allSettled([loadPulse(), loadView(state.view, auto === true)]);
  }

  async function preloadAllViews() {
    await Promise.allSettled([loadPulse(), loadApprovals(), loadLoops(), loadBoard(), loadOtel(), loadExperiments(), loadGen3Health()]);
  }

  function switchView(nextView) {
    state.view = nextView;
    document.querySelectorAll(".nav-item").forEach((btn) => {
      const active = btn.dataset.view === nextView;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-current", active ? "page" : "false");
    });
    document.querySelectorAll(".view").forEach((sec) => {
      const active = sec.id === `view-${nextView}`;
      sec.hidden = !active;
      sec.classList.toggle("is-active", active);
    });
    const nav = $("sidebar-nav");
    if (nav && nav.classList.contains("is-open")) {
      nav.classList.remove("is-open");
      $("btn-nav-toggle").setAttribute("aria-expanded", "false");
    }
    syncActiveView();
  }

  function bindEvents() {
    $("btn-theme").addEventListener("click", () => {
      applyTheme((document.documentElement.getAttribute("data-theme") || "dark") === "dark" ? "light" : "dark");
    });
    $("btn-nav-toggle").addEventListener("click", () => {
      const open = $("sidebar-nav").classList.toggle("is-open");
      $("btn-nav-toggle").setAttribute("aria-expanded", String(open));
    });
    $("btn-refresh").addEventListener("click", async () => { await syncActiveView(); pushActivity(`Refreshed ${state.view} view`); });
    $("btn-kill-switch").addEventListener("click", () => toggleKillSwitch($("ks-reason").value.trim()));
    $("form-kill-switch").addEventListener("submit", (e) => { e.preventDefault(); toggleKillSwitch($("ks-reason").value.trim()); });
    document.querySelectorAll(".nav-item").forEach((btn) => btn.addEventListener("click", () => switchView(btn.dataset.view)));
    document.querySelectorAll(".kpi-card[data-jump-view]").forEach((card) => {
      card.style.cursor = "pointer";
      card.addEventListener("click", () => switchView(card.dataset.jumpView));
    });

    $("btn-tick-due").addEventListener("click", async () => {
      try { await api("/api/workflows/tick", { method: "POST", body: {} }); pushActivity("Ticked due workflows"); showToast("Due workflows ticked."); await syncActiveView(); }
      catch (err) { showToast(`Tick failed: ${err.message}`, true); }
    });

    $("form-workflow").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api("/api/workflows", { method: "POST", body: {
          project_id: fd.get("project_id"), name: fd.get("name"), trigger_kind: fd.get("trigger_kind"),
          cron_interval_ms: Number(fd.get("cron_interval_ms") || 60000), webhook_path: fd.get("webhook_path") || "",
          step_spec: fd.get("step_spec"), max_retries: Number(fd.get("max_retries") || 3), money_gated: fd.get("money_gated") === "on",
        } });
        e.target.reset(); pushActivity("Registered workflow"); showToast("Workflow registered."); await syncActiveView();
      } catch (err) { showToast(`Register failed: ${err.message}`, true); }
    });

    $("form-task").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api("/api/board/tasks", { method: "POST", body: {
          project_id: fd.get("project_id"), title: fd.get("title"), priority: Number(fd.get("priority") || 50),
          tags_csv: fd.get("tags_csv") || "", surface: fd.get("surface") || "", why: fd.get("why") || "",
        } });
        e.target.reset(); pushActivity("Created board task"); showToast("Task created."); await syncActiveView();
      } catch (err) { showToast(`Create task failed: ${err.message}`, true); }
    });

    ["board-search", "board-status", "board-tag"].forEach((id) => {
      $(id).addEventListener("input", renderTasks);
      $(id).addEventListener("change", renderTasks);
    });

    $("btn-ingest-test").addEventListener("click", async () => {
      const now = Date.now();
      const lines = [
        JSON.stringify({ schema: "freewill.otel.v1", kind: "span", project_id: "freewill", service: "mission-control", name: "ui.smoke", duration_ms: 14.2, status: "ok", ts_ms: now }),
        JSON.stringify({ schema: "freewill.otel.v1", kind: "error", project_id: "freewill", service: "mission-control", error_type: "SmokeCheck", message: "operator test signal", ts_ms: now }),
      ].join("\n");
      try {
        await api("/v1/otel/jsonl", { method: "POST", headers: { "Content-Type": "application/x-ndjson" }, body: lines });
        pushActivity("Ingested test OTel span + error"); showToast("Test OTel signals ingested."); await syncActiveView();
      } catch (err) { showToast(`OTel ingest failed: ${err.message}`, true); }
    });

    $("form-bucket").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await api("/api/experiments/bucket", { method: "POST", body: {
          project_id: fd.get("project_id"), experiment_id: fd.get("experiment_id"), surface: fd.get("surface"), user_id: fd.get("user_id"),
        } });
        const box = $("bucket-result");
        box.textContent = `Assigned arm=${res.arm || "control"} | roll=${res.roll ?? "--"} | subject=${fd.get("user_id")}`;
        box.hidden = false;
      } catch (err) { showToast(`Bucketer failed: ${err.message}`, true); }
    });

    document.addEventListener("click", async (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      try {
        if (btn.dataset.decide) {
          const card = btn.closest(".item-card");
          const token = card ? card.querySelector(".approval-token-input").value.trim() : "";
          await api("/api/approvals/decide", { method: "POST", body: { id: btn.dataset.id, decision: btn.dataset.decide, approval_token: token } });
          pushActivity(`Approval ${btn.dataset.id} -> ${btn.dataset.decide}`); showToast(`Approval ${btn.dataset.decide}.`); await syncActiveView();
        } else if (btn.dataset.wfPause) {
          await api("/api/workflows/pause", { method: "POST", body: { id: btn.dataset.wfPause, paused: btn.dataset.paused !== "1" } });
          showToast("Workflow state updated."); await syncActiveView();
        } else if (btn.dataset.wfTrigger) {
          await api("/api/workflows/trigger", { method: "POST", body: { id: btn.dataset.wfTrigger } });
          showToast("Workflow triggered."); await syncActiveView();
        } else if (btn.dataset.dlqReplay) {
          await api("/api/workflows/dlq/replay", { method: "POST", body: { id: btn.dataset.dlqReplay } });
          showToast("Dead-letter run replayed."); await syncActiveView();
        } else if (btn.dataset.taskClaim) {
          await api("/api/board/claim", { method: "POST", body: { id: btn.dataset.taskClaim, owner: "operator-ui" } });
          showToast("Task claimed."); await syncActiveView();
        } else if (btn.dataset.taskDone) {
          const card = btn.closest(".item-card");
          const sha = card ? card.querySelector(".proof-sha-input").value.trim() : "";
          await api("/api/board/done", { method: "POST", body: { id: btn.dataset.taskDone, proof_sha: sha } });
          showToast("Task marked done."); await syncActiveView();
        } else if (btn.dataset.expEval) {
          const res = await api("/api/experiments/evaluate", { method: "POST", body: { id: btn.dataset.expEval } });
          showToast(`Evaluation: ${res.decision || res.status || "updated"}`); await syncActiveView();
        } else if (btn.dataset.probeRun) {
          const res = await api("/api/health/probes/run", { method: "POST", body: { id: btn.dataset.probeRun } });
          showToast(`Probe status: ${res.status || res.last_status || "checked"}`); await syncActiveView();
        }
      } catch (err) { showToast(err.message, true); }
    });
  }

  window.FreewillMC = { api, showToast, switchView };

  let savedTheme = "dark";
  try { savedTheme = localStorage.getItem("freewill_theme") || "dark"; } catch (err) { state.storageWarning = String(err); }
  applyTheme(savedTheme);
  const stored = readToken();
  auth.token = stored.token;
  auth.remembered = stored.remembered;
  bindEvents();
  bindAuth();
  renderAuth();
  pushActivity("Mission Control initialized");
  preloadAllViews();
  // While locked, auto-sync would only collect more 401s; Refresh or a saved token resumes it.
  setInterval(() => { if (!auth.required) syncActiveView(true); }, 15000);
})();

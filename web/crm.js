(() => {
  "use strict";
  // CRM screens for Mission Control. Untrusted CRM text is only ever written with
  // textContent / text nodes through h(); this file never assigns HTML strings.
  const MC = window.FreewillMC;
  const $ = (id) => document.getElementById(id);
  const DASH = "\u2014";
  const S = {
    project: "freewill", calls: {}, seq: {}, now: () => Math.floor(Date.now() / 1000),
    contact: { pending: null, current: null }, account: { items: [], cursor: "", pending: null, current: null, defs: null },
    pipe: { list: [], id: "", deals: [], currency: "", fc: null }, tickets: { items: [], csatFor: null },
  };
  const ID_KINDS = [["email", "Email"], ["id", "Contact ID"], ["phone", "Phone"], ["whatsapp", "WhatsApp"], ["ig", "Instagram"], ["stripe", "Stripe customer"], ["lastlink", "Lastlink customer"]];
  const CHANNELS = [["email", "Email"], ["sms", "SMS"], ["whatsapp", "WhatsApp"], ["ig_dm", "Instagram DM"], ["in_app", "In-app"]];
  const TICKET_STATUSES = ["new", "open", "pending", "on_hold", "solved", "closed"];
  const PRIORITIES = ["urgent", "high", "normal", "low"];

  // ---------- DOM + formatting helpers (text-only rendering) ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = String(v);
      else if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    add(el, kids);
    return el;
  }
  function add(el, kids) {
    for (const k of kids.flat(Infinity)) { if (k != null && k !== false) el.append(k instanceof Node ? k : String(k)); }
    return el;
  }
  function mount(box, ...kids) { box.removeAttribute("aria-busy"); box.replaceChildren(); return add(box, kids); }
  const has = (v) => v != null && String(v).trim() !== "";
  const txt = (v) => (has(v) ? String(v) : DASH);
  const pretty = (v) => (has(v) ? String(v).replace(/_/g, " ") : DASH);
  // Formatters are built once; toLocaleString() per row rebuilt one each call and dominated big renders.
  const dateFmts = [new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }), new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })];
  function fmtDate(s, withTime) {
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) return DASH;
    return dateFmts[withTime ? 1 : 0].format(new Date(n * 1000));
  }
  function fmtRel(s) {
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) return DASH;
    const diff = n - S.now(), a = Math.abs(diff);
    const span = a < 3600 ? `${Math.max(1, Math.round(a / 60))}m` : a < 172800 ? `${Math.round(a / 3600)}h` : `${Math.round(a / 86400)}d`;
    return diff >= 0 ? `in ${span}` : `${span} ago`;
  }
  const moneyFmts = new Map();
  function fmtMoney(cents, cur) {
    const n = Number(cents), c = String(cur || "").toUpperCase();
    if (!Number.isFinite(n) || !c) return DASH;
    if (!moneyFmts.has(c)) {
      try { moneyFmts.set(c, new Intl.NumberFormat(undefined, { style: "currency", currency: c, maximumFractionDigits: 0 })); } catch (_) { moneyFmts.set(c, null); }
    }
    const f = moneyFmts.get(c);
    return f ? f.format(n / 100) : `${c} ${(n / 100).toFixed(0)}`;
  }
  // Zero or missing money (no paid revenue, no amount set) is unknown, not a measured zero: render a dash, never $0.
  const posMoney = (cents, cur) => (Number(cents) > 0 ? fmtMoney(cents, cur) : DASH);
  const dealAmount = (d) => (Number(d.amount_cents) > 0 ? fmtMoney(d.amount_cents, d.currency) : DASH);
  function fmtPct(v, digits = 0) { const n = Number(v); return v == null || !Number.isFinite(n) ? DASH : `${n.toFixed(digits)}%`; }
  const badge = (cls, label, title) => h("span", { class: `badge ${cls}`, title }, label);
  const field = (label, value, mono) => h("div", null, h("dt", null, label), h("dd", { class: mono ? "mono" : null }, value));
  const linkBtn = (label, onClick, aria) => h("button", { type: "button", class: "crm-link", "aria-label": aria, on: { click: onClick } }, label);
  const errMsg = (e) => (e && e.message ? e.message : String(e || "request failed"));

  function busy(box, label) {
    box.setAttribute("aria-busy", "true");
    box.replaceChildren(h("div", { class: "crm-state", role: "status" }, h("span", { class: "crm-spinner", "aria-hidden": "true" }), label));
  }
  function failed(box, what, err, retry) {
    mount(box, h("div", { class: "crm-state crm-state-error", role: "alert" },
      h("strong", null, `Could not load ${what}.`), h("span", { class: "mono" }, errMsg(err)),
      retry ? h("button", { type: "button", class: "btn btn-secondary btn-sm", on: { click: retry } }, "Retry") : null));
  }
  const emptyState = (title, hint) => h("div", { class: "crm-state" }, h("strong", null, title), hint ? h("span", null, hint) : null);

  // ---------- API (same-origin, same Bearer token as the rest of Mission Control) ----------
  // Every CRM call also names its project in X-Freewill-Project, matching the project_id it sends.
  function get(view, path, params) {
    const qs = new URLSearchParams({ project_id: S.project });
    for (const [k, v] of Object.entries(params || {})) { if (has(v)) qs.set(k, String(v)); }
    S.calls[view] = (S.calls[view] || 0) + 1;
    return MC.api(`${path}?${qs}`, { project: S.project });
  }
  function post(view, path, body) {
    S.calls[view] = (S.calls[view] || 0) + 1;
    return MC.api(path, { method: "POST", project: S.project, body: Object.assign({ project_id: S.project }, body) });
  }
  const nextSeq = (k) => (S.seq[k] = (S.seq[k] || 0) + 1);
  const stale = (k, n) => S.seq[k] !== n;
  const settled = (r) => (r.status === "fulfilled" ? r.value : null);
  function marked(view) {
    try { performance.mark(`crm:${view}:rendered`); performance.measure(`crm:${view}`, `crm:${view}:start`, `crm:${view}:rendered`); } catch (_) { /* marks are best effort */ }
    const sec = $(`view-${view}`);
    if (sec) sec.setAttribute("data-view-loaded", "true");
  }

  // ---------- Dialog ----------
  let lastFocus = null;
  function openDialog(title, body) {
    const dlg = $("crm-dialog");
    lastFocus = document.activeElement;
    $("crm-dialog-title").textContent = title;
    mount($("crm-dialog-body"), body);
    if (!dlg.open) dlg.showModal();
    return $("crm-dialog-body");
  }
  function closeDialog() { const dlg = $("crm-dialog"); if (dlg.open) dlg.close(); }

  function go(view, kind, id) {
    closeDialog();
    if (kind === "contact") S.contact.pending = id;
    if (kind === "account") S.account.pending = id;
    MC.switchView(view);
  }

  // ---------- Contacts ----------
  function loadContacts() {
    const id = S.contact.pending || (S.contact.current && S.contact.current.id);
    S.contact.pending = null;
    return id ? openContact("id", id) : renderLeadInbox();
  }

  async function renderLeadInbox() {
    const box = $("crm-contact-body"), n = nextSeq("contact");
    S.contact.current = null;
    busy(box, "Loading lead inbox\u2026");
    try {
      const leads = (await get("crm-contacts", "/api/crm/leads", { limit: 25 })).items || [];
      if (stale("contact", n)) return;
      const list = leads.length
        ? h("ul", { class: "crm-list", "aria-label": "Lead inbox" }, leads.map((c) => h("li", null,
          h("button", { type: "button", class: "crm-row-btn", on: { click: () => openContact("id", c.id) } },
            h("span", { class: "crm-row-main" }, txt(c.full_name)), h("span", { class: "crm-row-sub mono" }, txt(c.email_norm || c.phone_e164)),
            h("span", { class: "crm-row-sub" }, `Created ${fmtDate(c.created_s)}`)))))
        : emptyState("No open leads.", "Every lead already has an open deal, or none exist yet. Look up any contact by ID or identity above.");
      mount(box, h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, "Lead Inbox"), h("span", { class: "endpoint-tag mono" }, "GET /api/crm/leads")), list));
      marked("crm-contacts");
    } catch (err) { if (!stale("contact", n)) failed(box, "the lead inbox", err, renderLeadInbox); }
  }

  async function openContact(kind, value) {
    const box = $("crm-contact-body"), n = nextSeq("contact"), v = String(value || "").trim();
    if (!v) return;
    busy(box, "Loading contact\u2026");
    let ct;
    try {
      ct = (await get("crm-contacts", "/api/crm/contacts", kind === "id" ? { id: v } : { kind, value: v })).contact;
    } catch (err) {
      if (stale("contact", n)) return;
      if (/not found/i.test(errMsg(err))) {
        mount(box, emptyState("No contact matches that identity.", "Check the value, or switch the identity type. Lookups are exact after normalization."),
          h("div", { class: "crm-actions" }, h("button", { type: "button", class: "btn btn-secondary btn-sm", on: { click: renderLeadInbox } }, "Back to lead inbox")));
        return;
      }
      failed(box, "the contact", err, () => openContact(kind, v));
      return;
    }
    if (stale("contact", n)) return;
    S.contact.current = ct;
    const chans = CHANNELS.filter(([ch]) => contactAddress(ct, ch));
    const reqs = [
      get("crm-contacts", "/api/crm/timeline", { contact_id: ct.id, limit: 100 }),
      get("crm-contacts", "/api/crm/accounts/by-contact", { contact_id: ct.id }),
      get("crm-contacts", "/api/crm/deals", { contact_id: ct.id, limit: 50 }),
      get("crm-contacts", "/api/crm/tickets", { contact_id: ct.id, limit: 50 }),
      ...chans.map(([ch]) => get("crm-contacts", "/api/crm/consents/check", { contact_id: ct.id, channel: ch })),
    ];
    const res = await Promise.allSettled(reqs);
    if (stale("contact", n)) return;
    const consent = new Map(chans.map(([ch], i) => [ch, res[4 + i]]));
    mount(box, contactHeader(ct),
      h("div", { class: "grid-2" }, identitiesPanel(ct), consentPanel(ct, consent)),
      h("div", { class: "grid-2" }, accountsPanel(res[1]), relatedPanel("Deals", res[2], "items", dealRow)),
      relatedPanel("Tickets", res[3], "tickets", ticketRow), timelinePanel(res[0]));
    marked("crm-contacts");
  }

  function contactAddress(c, ch) {
    if (ch === "email") return c.email_norm;
    if (ch === "sms") return c.phone_e164;
    if (ch === "whatsapp") return c.whatsapp_id || c.phone_e164;
    if (ch === "ig_dm") return c.ig_handle;
    return c.id;
  }

  function enrichment(raw) {
    try {
      const o = JSON.parse(raw || "{}");
      if (!o || typeof o !== "object" || Array.isArray(o)) return [];
      return Object.entries(o).slice(0, 12).map(([k, v]) => field(pretty(k), typeof v === "object" ? JSON.stringify(v) : txt(v)));
    } catch (_) { return []; }
  }
  const tagChips = (csv) => {
    const tags = String(csv || "").split(",").map((t) => t.trim()).filter(Boolean);
    return tags.length ? h("span", { class: "crm-chips" }, tags.map((t) => h("span", { class: "crm-chip" }, t))) : DASH;
  };

  function contactHeader(c) {
    return h("section", { class: "panel crm-record-head" },
      h("div", { class: "crm-record-title" },
        h("div", null, h("h2", { class: "crm-record-name" }, has(c.full_name) ? c.full_name : "Unnamed contact"), h("div", { class: "mono crm-muted" }, c.id)),
        h("div", { class: "crm-actions" }, badge("badge-cobalt", pretty(c.lifecycle_stage)),
          h("button", { type: "button", class: "btn btn-secondary btn-sm", on: { click: renderLeadInbox } }, "Lead inbox"))),
      h("dl", { class: "crm-facts" }, field("Lifetime value", Number(c.ltv_cents) > 0 ? fmtMoney(c.ltv_cents, c.currency) : "No paid revenue", Number(c.ltv_cents) > 0), field("Created", fmtDate(c.created_s)),
        field("Updated", fmtDate(c.updated_s)), field("Person ID", txt(c.canonical_person_id), true), field("Tags", tagChips(c.tags_csv)), ...enrichment(c.enrichment_json)));
  }

  function panel(title, endpoint, ...kids) {
    return h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, title), endpoint ? h("span", { class: "endpoint-tag mono" }, endpoint) : null), ...kids);
  }

  function identitiesPanel(c) {
    const rows = [["Email", c.email_norm], ["Phone", c.phone_e164], ["WhatsApp", c.whatsapp_id], ["Instagram", c.ig_handle], ["Stripe customer", c.stripe_customer_id], ["Lastlink customer", c.lastlink_customer_id]];
    return panel("Identities", null, h("dl", { class: "kv-list" }, rows.map(([k, v]) => field(k, txt(v), true))));
  }

  function consentPanel(c, results) {
    const rows = CHANNELS.map(([ch, label]) => {
      const r = results.get(ch);
      if (!r) return h("tr", null, h("th", { scope: "row" }, label), h("td", null, badge("badge-neutral", "No address")), h("td", { class: "crm-muted" }, "Not contactable"));
      if (r.status !== "fulfilled") return h("tr", null, h("th", { scope: "row" }, label), h("td", null, badge("badge-amber", "Unknown")), h("td", { class: "crm-muted" }, errMsg(r.reason)));
      const v = r.value, st = has(v.consent_status) && v.consent_status !== "none" ? v.consent_status : "";
      const cls = st === "opted_in" ? "badge-teal" : st === "opted_out" || st === "revoked" ? "badge-terracotta" : st === "pending" ? "badge-amber" : "badge-neutral";
      const why = /none/.test(String(v.reason || "")) ? "no consent on file" : pretty(v.reason);
      return h("tr", null, h("th", { scope: "row" }, label), h("td", null, h("span", { class: "crm-chips" }, badge(cls, st ? pretty(st) : "No record"), v.suppressed ? badge("badge-terracotta", "Suppressed") : null)),
        h("td", null, v.contactable ? h("span", { class: "text-teal" }, "Contactable") : h("span", { class: "crm-muted" }, `Blocked: ${why}`)));
    });
    return panel("Consent", "GET /api/crm/consents/check", h("div", { class: "table-wrap" }, h("table", { class: "data-table crm-consent-table" },
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Channel"), h("th", { scope: "col" }, "Consent"), h("th", { scope: "col" }, "Send gate"))), h("tbody", null, rows))));
  }

  function accountsPanel(r) {
    if (r.status !== "fulfilled") return panel("Accounts", null, h("div", { class: "crm-state crm-state-error", role: "alert" }, `Could not load accounts: ${errMsg(r.reason)}`));
    const links = r.value.links || [];
    return panel("Accounts", null, links.length ? h("ul", { class: "crm-list" }, links.map((l) => h("li", null,
      h("button", { type: "button", class: "crm-row-btn", on: { click: () => go("crm-accounts", "account", l.account_id) } },
        h("span", { class: "crm-row-main" }, txt(l.account_name)), h("span", { class: "crm-row-sub" }, has(l.role) ? pretty(l.role) : "No role"),
        l.is_primary ? badge("badge-cobalt", "Primary") : null))))
      : emptyState("Not linked to any account."));
  }

  function relatedPanel(title, r, key, rowFn) {
    if (r.status !== "fulfilled") return panel(title, null, h("div", { class: "crm-state crm-state-error", role: "alert" }, `Could not load ${title.toLowerCase()}: ${errMsg(r.reason)}`));
    const items = r.value[key] || [];
    return panel(title, null, items.length ? h("ul", { class: "crm-list" }, items.map((it) => h("li", null, rowFn(it)))) : emptyState(`No ${title.toLowerCase()} for this contact.`));
  }
  const dealRow = (d) => h("button", { type: "button", class: "crm-row-btn", on: { click: () => openDeal(d.id) } },
    h("span", { class: "crm-row-main" }, has(d.title) ? d.title : "Untitled deal"), h("span", { class: "crm-row-sub mono" }, dealAmount(d)),
    badge(d.status === "won" ? "badge-teal" : d.status === "lost" ? "badge-terracotta" : "badge-cobalt", `${pretty(d.status)} \u00b7 ${pretty(d.stage_key)}`));
  const ticketRow = (t) => h("button", { type: "button", class: "crm-row-btn", on: { click: () => openTicket(t.id) } },
    h("span", { class: "crm-row-main" }, has(t.subject) ? t.subject : "No subject"), prioBadge(t.priority), statusBadge(t));

  function timelinePanel(r) {
    if (r.status !== "fulfilled") return panel("Timeline", "GET /api/crm/timeline", h("div", { class: "crm-state crm-state-error", role: "alert" }, `Could not load the timeline: ${errMsg(r.reason)}`));
    const evs = r.value.events || [];
    return panel("Timeline", "GET /api/crm/timeline", evs.length ? h("ol", { class: "crm-timeline" }, evs.map((e) => h("li", null,
      h("time", { class: "mono crm-muted", datetime: new Date(Number(e.created_s) * 1000).toISOString(), title: fmtDate(e.created_s, true) }, fmtRel(e.created_s)),
      badge("badge-neutral", pretty(e.kind)), h("span", { class: "crm-timeline-text" }, txt(e.summary)))))
      : emptyState("No activity recorded yet.", "Messages, deals, tickets, revenue and stage changes appear here as they happen."));
  }

  // ---------- Accounts ----------
  async function loadAccounts(more) {
    const box = $("crm-account-list"), n = nextSeq("acctlist");
    const f = { lifecycle: $("crm-acct-lifecycle").value, owner_id: $("crm-acct-owner").value.trim(), tag: $("crm-acct-tag").value.trim() };
    if (!more) { S.account.items = []; S.account.cursor = ""; busy(box, "Loading accounts\u2026"); }
    try {
      const page = await get("crm-accounts", "/api/crm/accounts", Object.assign({ limit: 50, cursor: more ? S.account.cursor : "" }, f));
      if (stale("acctlist", n)) return;
      S.account.items = S.account.items.concat(page.accounts || []);
      S.account.cursor = page.next_cursor || "";
      renderAccountList();
    } catch (err) {
      if (stale("acctlist", n)) return;
      if (more) { MC.showToast(`Could not load more accounts: ${errMsg(err)}`, true); return; }
      failed(box, "accounts", err, () => loadAccounts(false));
      mount($("crm-account-detail"));
      return;
    }
    const want = S.account.pending || (S.account.current && S.account.current.account.id);
    S.account.pending = null;
    if (want) await openAccount(want); else if (!more) { mount($("crm-account-detail"), emptyState("Select an account.", "Pick an account from the list to see its contacts, owner, revenue and custom fields.")); marked("crm-accounts"); }
  }

  function renderAccountList() {
    const box = $("crm-account-list"), items = S.account.items, cur = S.account.current && S.account.current.account.id;
    if (!items.length) {
      const filtered = $("crm-acct-lifecycle").value || $("crm-acct-owner").value.trim() || $("crm-acct-tag").value.trim();
      mount(box, filtered ? emptyState("No accounts match these filters.", "Clear a filter to widen the list.") : emptyState("No accounts yet.", "Accounts appear here once created with POST /api/crm/accounts or auto-linked from contact email domains."));
      return;
    }
    mount(box, h("ul", { class: "crm-list", "aria-label": "Accounts" }, items.map((a) => h("li", null,
      h("button", { type: "button", class: "crm-row-btn", "aria-current": a.id === cur ? "true" : null, on: { click: () => openAccount(a.id) } },
        h("span", { class: "crm-row-main" }, txt(a.name)), h("span", { class: "crm-row-sub mono" }, txt(a.domain_norm)), badge(lifeBadge(a.lifecycle), pretty(a.lifecycle)))))),
    S.account.cursor ? h("button", { type: "button", class: "btn btn-secondary btn-sm crm-more", on: { click: () => loadAccounts(true) } }, "Load more accounts") : null);
  }
  const lifeBadge = (l) => (l === "customer" ? "badge-teal" : l === "churned" ? "badge-terracotta" : "badge-neutral");

  async function openAccount(id) {
    const box = $("crm-account-detail"), n = nextSeq("acct");
    busy(box, "Loading account\u2026");
    const [viewRes, defsRes] = await Promise.allSettled([
      get("crm-accounts", "/api/crm/accounts", { id, limit: 100 }),
      S.account.defs ? Promise.resolve(S.account.defs) : get("crm-accounts", "/api/crm/fields/defs", { record_kind: "account" }),
    ]);
    if (stale("acct", n)) return;
    if (viewRes.status !== "fulfilled") { failed(box, "the account", viewRes.reason, () => openAccount(id)); return; }
    if (defsRes.status === "fulfilled") S.account.defs = defsRes.value;
    const v = viewRes.value, a = v.account;
    S.account.current = v;
    if (S.account.items.length) renderAccountList();
    const defs = (S.account.defs && S.account.defs.defs) || [];
    mount(box,
      h("section", { class: "panel crm-record-head" },
        h("div", { class: "crm-record-title" }, h("div", null, h("h2", { class: "crm-record-name" }, txt(a.name)), h("div", { class: "mono crm-muted" }, `${a.id} \u00b7 ${txt(a.domain_norm)}`)),
          badge(lifeBadge(a.lifecycle), pretty(a.lifecycle))),
        h("div", { class: "crm-tiles" },
          revenueTile(v),
          tile("Contacts", String(v.contact_count ?? DASH), "Linked to this account"), tile("Owner", txt(a.owner_id), "Record owner")),
        h("dl", { class: "crm-facts" }, field("Industry", txt(a.industry)), field("Size", txt(a.size_band)), field("Tags", tagChips(a.tags_csv)),
          field("Created", fmtDate(a.created_s)), field("Updated", fmtDate(a.updated_s)))),
      panel("Contacts", null, membersTable(v)), panel("Custom Fields", "GET /api/crm/fields/defs", fieldsList(v.fields || [], defs, defsRes)));
    marked("crm-accounts");
  }

  // The server sums LTV only when every linked contact shares a currency; "mixed" is split per currency here.
  function revenueTile(v) {
    const cur = String(v.revenue_currency || "");
    if (!cur) return tile("Revenue rollup", DASH, "No linked contacts yet");
    if (cur !== "mixed") return tile("Revenue rollup", posMoney(v.revenue_cents, cur), "Sum of linked contacts' lifetime value");
    const per = new Map();
    for (const m of v.contacts || []) { const c = String(m.currency || "").toUpperCase(); if (c) per.set(c, (per.get(c) || 0) + (Number(m.ltv_cents) || 0)); }
    const parts = [...per].filter(([, cents]) => cents > 0).map(([c, cents]) => fmtMoney(cents, c));
    const partial = Number(v.contact_count) > (v.contacts || []).length;
    return tile("Revenue rollup", parts.length ? parts.join(" + ") : "No paid revenue", partial ? "Mixed currencies; split covers the contacts shown" : "Mixed currencies, summed per currency");
  }

  function tile(label, value, sub) { return h("div", { class: "crm-tile" }, h("div", { class: "kpi-label" }, label), h("div", { class: "crm-tile-value mono" }, value), sub ? h("div", { class: "kpi-sub" }, sub) : null); }

  function membersTable(v) {
    const ms = v.contacts || [];
    if (!ms.length) return emptyState("No contacts linked yet.", "Link contacts with POST /api/crm/accounts/link.");
    const more = Number(v.contact_count) > ms.length ? h("p", { class: "crm-note" }, `Showing ${ms.length} of ${v.contact_count} contacts.`) : null;
    return [h("div", { class: "table-wrap" }, h("table", { class: "data-table crm-stack" },
      h("thead", null, h("tr", null, ["Name", "Email", "Stage", "Lifetime value", "Role"].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", null, ms.map((m) => h("tr", null,
        h("td", null, h("span", { class: "crm-cell-flex" }, linkBtn(has(m.full_name) ? m.full_name : "Unnamed contact", () => go("crm-contacts", "contact", m.contact_id)),
          m.is_primary ? badge("badge-cobalt", "Primary", "This is the contact's primary account") : null)),
        h("td", { class: "mono" }, txt(m.email_norm)), h("td", { "data-label": "Stage" }, pretty(m.lifecycle_stage)),
        h("td", { class: "mono", "data-label": "LTV" }, posMoney(m.ltv_cents, m.currency)), h("td", { "data-label": "Role" }, pretty(m.role))))))), more];
  }

  function fieldsList(vals, defs, defsRes) {
    const byKey = new Map(vals.map((f) => [f.key, f]));
    const keys = defs.map((d) => d.key).concat(vals.map((f) => f.key).filter((k) => !defs.some((d) => d.key === k)));
    const note = defsRes.status === "fulfilled" ? null : h("p", { class: "crm-note" }, `Field labels unavailable: ${errMsg(defsRes.reason)}`);
    if (!keys.length) return [note, emptyState("No custom fields defined for accounts.", "Define one with POST /api/crm/fields/defs or the crm_field_define MCP tool.")];
    return [note, h("dl", { class: "kv-list" }, keys.map((k) => {
      const d = defs.find((x) => x.key === k), f = byKey.get(k);
      const type = (d && d.field_type) || (f && f.field_type) || "text";
      let val = f && has(f.value_text) ? f.value_text : DASH;
      if (val !== DASH && type === "bool") val = /^(1|true|yes)$/i.test(val) ? "Yes" : "No";
      return field(h("span", null, (d && has(d.label)) ? d.label : k, h("span", { class: "crm-type mono" }, type)), val, type === "number");
    }))];
  }

  // ---------- Deal pipeline ----------
  async function loadPipeline() {
    const n = nextSeq("pipe"), board = $("crm-kanban");
    busy(board, "Loading pipeline\u2026");
    busy($("crm-forecast"), "Loading forecast\u2026");
    busy($("crm-stale"), "Loading stale deals\u2026");
    let savedPipe = "";
    try { savedPipe = localStorage.getItem(`freewill_crm_pipe_${S.project}`) || ""; } catch (_) { savedPipe = ""; }
    const pipeId = S.pipe.id || savedPipe;
    // Fan out in one round trip. Deals are pinned to the last-used pipeline; with none saved they are
    // fetched unfiltered, which is exact whenever the project has a single pipeline.
    const [pRes, dRes, fRes, sRes] = await Promise.allSettled([
      get("crm-pipeline", "/api/crm/pipelines"),
      get("crm-pipeline", "/api/crm/deals", { status: "open", pipeline_id: pipeId, limit: 500 }),
      get("crm-pipeline", "/api/crm/forecast", { currency: S.pipe.currency }),
      get("crm-pipeline", "/api/crm/deals/stale", { limit: 50 }),
    ]);
    if (stale("pipe", n)) return;
    renderForecast(fRes);
    renderStale(sRes);
    if (pRes.status !== "fulfilled") { $("crm-kanban-note").textContent = ""; failed(board, "pipelines", pRes.reason, loadPipeline); return; }
    S.pipe.list = pRes.value.items || [];
    const chosen = S.pipe.list.find((p) => p.id === pipeId) || S.pipe.list.find((p) => p.is_default) || S.pipe.list[0];
    renderPipeSelect(chosen);
    if (!chosen) { mount(board, emptyState("No pipelines yet.", "Create one with POST /api/crm/pipelines.")); marked("crm-pipeline"); return; }
    S.pipe.fc = fRes.status === "fulfilled" ? fRes.value : null;
    const exact = chosen.id === pipeId || (!pipeId && S.pipe.list.length === 1);
    await showDeals(chosen, n, exact && dRes.status === "fulfilled" ? dRes : null);
  }

  // Switching pipelines only refetches deals; the forecast and stale list span every pipeline.
  async function showDeals(chosen, n, pre) {
    const board = $("crm-kanban");
    let deals = pre;
    if (!deals) {
      busy(board, "Loading deals\u2026");
      deals = (await Promise.allSettled([get("crm-pipeline", "/api/crm/deals", { status: "open", pipeline_id: chosen.id, limit: 500 })]))[0];
      if (stale("pipe", n)) return;
    }
    S.pipe.id = chosen.id;
    try { localStorage.setItem(`freewill_crm_pipe_${S.project}`, chosen.id); } catch (_) { /* storage optional */ }
    if (deals.status !== "fulfilled") { $("crm-kanban-note").textContent = ""; failed(board, "deals", deals.reason, () => showDeals(chosen, nextSeq("pipe"), null)); return; }
    S.pipe.deals = deals.value.items || [];
    renderKanban(chosen, S.pipe.fc);
    marked("crm-pipeline");
  }

  function renderPipeSelect(chosen) {
    const sel = $("crm-pipe-select");
    sel.replaceChildren(...S.pipe.list.map((p) => h("option", { value: p.id, selected: chosen && p.id === chosen.id }, `${txt(p.name)}${p.is_default ? " (default)" : ""}`)));
    sel.disabled = S.pipe.list.length < 2;
  }

  function sumByCurrency(deals, weightOf) {
    const m = new Map();
    for (const d of deals) {
      if (!(Number(d.amount_cents) > 0) || !d.currency) continue;
      m.set(d.currency, (m.get(d.currency) || 0) + Number(d.amount_cents) * weightOf(d));
    }
    return m.size ? [...m].map(([c, v]) => fmtMoney(Math.round(v), c)).join(" + ") : DASH;
  }

  function renderKanban(pipe, fc) {
    const board = $("crm-kanban"), now = S.now();
    const stages = (pipe.stages || []).filter((s) => s.kind === "open").sort((a, b) => a.position - b.position);
    const groups = new Map(stages.map((s) => [s.key, []]));
    let unmapped = 0;
    for (const d of S.pipe.deals) { const g = groups.get(d.stage_key); if (g) g.push(d); else unmapped += 1; }
    const total = S.pipe.deals.length;
    const capped = total >= 500;
    $("crm-kanban-note").textContent = !total ? "" : capped
      ? `Showing the ${total} most recently updated open deals. Column totals cover these deals only; the forecast strip covers every ${fc ? fc.currency : ""} deal.`
      : `${total} open deal${total === 1 ? "" : "s"}${unmapped ? `, ${unmapped} in stages outside this pipeline` : ""}.`;
    if (!total) { mount(board, emptyState("No open deals in this pipeline.", "Create deals with POST /api/crm/deals or convert a lead from the lead inbox.")); return; }
    const cols = stages.map((s) => {
      const ds = groups.get(s.key);
      const body = h("div", { class: "crm-col-body" });
      if (ds.length) appendCards(body, ds, 0, now);
      return h("section", { class: "crm-col", role: "region", "aria-label": `${s.name}: ${ds.length} deals` },
        h("header", { class: "crm-col-head" },
          h("div", { class: "crm-col-title" }, h("h3", null, txt(s.name)), h("span", { class: "badge badge-neutral mono", title: "Stage win probability" }, fmtPct(s.win_probability_pct))),
          h("div", { class: "crm-col-sums mono" }, h("span", null, `${ds.length} \u00b7 ${sumByCurrency(ds, () => 1)}`),
            h("span", { class: "crm-muted", title: "Weighted by stage probability" }, `Weighted ${sumByCurrency(ds, (d) => Number(d.win_probability_pct) / 100)}`))),
        ds.length ? body : h("div", { class: "crm-col-empty" }, "No deals in this stage"));
    });
    mount(board, cols);
  }

  // Columns render CARD_PAGE cards at a time so a 500-deal board paints fast; the rest load on demand.
  const CARD_PAGE = 25;
  function appendCards(body, ds, from, now) {
    const frag = document.createDocumentFragment(), end = Math.min(ds.length, from + CARD_PAGE);
    for (let i = from; i < end; i += 1) frag.append(dealCard(ds[i], now));
    const left = ds.length - end;
    if (left > 0) {
      const more = h("button", { type: "button", class: "btn btn-secondary btn-sm crm-more" }, `Show ${Math.min(left, CARD_PAGE)} more (${left} hidden)`);
      more.addEventListener("click", () => { const next = more.previousElementSibling; more.remove(); appendCards(body, ds, end, now); if (next && next.nextElementSibling) next.nextElementSibling.focus(); });
      frag.append(more);
    }
    body.append(frag);
  }

  function dealCard(d, now) {
    const due = Number(d.next_step_due_s), overdue = due > 0 && due < now;
    return h("button", { type: "button", class: "crm-card", "data-deal-id": d.id, on: { click: () => openDeal(d.id) } },
      h("span", { class: "crm-card-title" }, has(d.title) ? d.title : "Untitled deal"),
      h("span", { class: "crm-card-row mono" }, h("strong", null, dealAmount(d)), h("span", { class: "crm-muted" }, fmtPct(d.win_probability_pct))),
      h("span", { class: "crm-card-row" }, h("span", { class: "crm-muted" }, has(d.next_step) ? d.next_step : "No next step"),
        due > 0 ? h("span", { class: overdue ? "crm-due is-overdue" : "crm-due" }, overdue ? `Overdue ${fmtRel(due)}` : `Due ${fmtRel(due)}`) : null),
      h("span", { class: "crm-card-meta crm-muted" }, `${has(d.owner_id) ? d.owner_id : "Unowned"} \u00b7 ${Number(d.expected_close_s) > 0 ? `closes ${fmtDate(d.expected_close_s)}` : "no close date"}`));
  }

  function renderForecast(r) {
    const box = $("crm-forecast");
    if (r.status !== "fulfilled") { failed(box, "the forecast", r.reason, loadPipeline); return; }
    const f = r.value, cur = f.currency;
    const curSel = $("crm-pipe-currency");
    if (!curSel.value || curSel.value !== cur) {
      const opts = new Set([cur, "USD", "EUR", "GBP", "BRL"]);
      curSel.replaceChildren(...[...opts].map((c) => h("option", { value: c, selected: c === cur }, c)));
    }
    const openCnt = Number(f.open_count) || 0;
    mount(box, h("div", { class: "crm-tiles" },
      tile("Open pipeline", posMoney(f.open_amount_cents, cur), `${openCnt} open ${txt(cur)} deal${openCnt === 1 ? "" : "s"}, all pipelines`),
      tile("Weighted", posMoney(f.weighted_cents, cur), "Amount \u00d7 stage probability"),
      tile("Won revenue", posMoney(f.commit_cents, cur), "Closed-won, paid revenue when linked"),
      tile("Won / Lost", `${f.won_count ?? DASH} / ${f.lost_count ?? DASH}`, `${fmtDate(f.from_s)} \u2013 ${fmtDate(f.to_s)}`),
      tile("Win rate", fmtPct(f.win_rate_pct, 1), "Closed deals in window"),
      tile("Avg cycle", f.avg_sales_cycle_days == null ? DASH : `${Number(f.avg_sales_cycle_days).toFixed(1)} d`, "Created to won")),
      monthStrip(f.by_close_month || [], cur));
  }

  // Open pipeline by expected close month: bar = open amount, label carries the weighted value.
  const monthFmt = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric", timeZone: "UTC" });
  function monthStrip(months, cur) {
    const rows = months.filter((m) => Number(m.open_count) > 0);
    if (!rows.length) return null;
    const max = Math.max(1, ...rows.map((m) => Number(m.open_amount_cents) || 0));
    return h("div", { class: "crm-months", role: "list", "aria-label": "Open pipeline by expected close month" }, rows.map((m) => {
      const [y, mo] = String(m.key).split("-").map(Number);
      const label = y && mo ? monthFmt.format(new Date(Date.UTC(y, mo - 1, 1))) : "No close date";
      const fill = h("span", { class: "crm-bar-fill" });
      fill.style.width = `${Math.round(((Number(m.open_amount_cents) || 0) / max) * 100)}%`;
      return h("div", { class: "crm-month-row", role: "listitem" }, h("span", { class: "crm-month-label" }, label),
        h("span", { class: "crm-bar", "aria-hidden": "true" }, fill),
        h("span", { class: "mono crm-month-sum" }, `${m.open_count} open \u00b7 ${posMoney(m.open_amount_cents, cur)} \u00b7 weighted ${posMoney(m.weighted_cents, cur)}`));
    }));
  }

  function renderStale(r) {
    const box = $("crm-stale");
    if (r.status !== "fulfilled") { failed(box, "stale deals", r.reason, loadPipeline); return; }
    const items = r.value.items || [];
    if (!items.length) { mount(box, emptyState("No stale deals.", "Every open deal has a next step that is not overdue.")); return; }
    mount(box, h("div", { class: "table-wrap" }, h("table", { class: "data-table crm-stack" },
      h("thead", null, h("tr", null, ["Deal", "Stage", "Issue", "Next step", "Owner", "Amount"].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", null, items.map(({ deal: d, reason, days_overdue: days }) => h("tr", null,
        h("td", null, linkBtn(has(d.title) ? d.title : "Untitled deal", () => openDeal(d.id))), h("td", { "data-label": "Stage" }, pretty(d.stage_key)),
        h("td", null, reason === "missing_next_step" ? badge("badge-amber", "No next step") : badge("badge-terracotta", `Overdue ${days} d`)),
        h("td", { "data-label": "Next step" }, txt(d.next_step)), h("td", { class: "mono", "data-label": "Owner" }, txt(d.owner_id)), h("td", { class: "mono" }, dealAmount(d))))))));
  }

  async function openDeal(id) {
    const body = openDialog("Deal", h("div", { class: "crm-state", role: "status" }, h("span", { class: "crm-spinner", "aria-hidden": "true" }), "Loading deal\u2026"));
    try {
      const res = await get("crm-pipeline", "/api/crm/deals", { id });
      const d = res.deal, hist = res.history || [];
      $("crm-dialog-title").textContent = has(d.title) ? d.title : "Untitled deal";
      mount(body,
        h("dl", { class: "crm-facts" }, field("Status", pretty(d.status)), field("Stage", pretty(d.stage_key)), field("Amount", dealAmount(d), true),
          field("Probability", fmtPct(d.win_probability_pct)), field("Owner", txt(d.owner_id), true), field("Expected close", fmtDate(d.expected_close_s)),
          field("Next step", txt(d.next_step)), field("Next step due", fmtDate(d.next_step_due_s, true)), field("Source", txt(d.source)),
          d.status === "lost" ? field("Lost reason", txt(d.lost_reason)) : null, field("Deal ID", d.id, true)),
        h("div", { class: "crm-actions" },
          has(d.contact_id) ? h("button", { type: "button", class: "btn btn-secondary btn-sm", on: { click: () => go("crm-contacts", "contact", d.contact_id) } }, "Open contact") : null,
          has(d.account_id) ? h("button", { type: "button", class: "btn btn-secondary btn-sm", on: { click: () => go("crm-accounts", "account", d.account_id) } }, "Open account") : null),
        h("h3", { class: "crm-subhead" }, "Stage history"),
        hist.length ? h("ol", { class: "crm-timeline crm-history" }, hist.map((c) => h("li", null, h("time", { class: "mono crm-muted" }, fmtDate(c.at_s, true)),
          h("span", null, `${has(c.from_stage) ? pretty(c.from_stage) : "Created"} \u2192 ${pretty(c.to_stage)}`)))) : emptyState("No stage changes yet."));
    } catch (err) { failed(body, "the deal", err, () => openDeal(id)); }
  }

  // ---------- Ticket queue ----------
  const prioBadge = (p) => badge(p === "urgent" ? "badge-terracotta" : p === "high" ? "badge-amber" : p === "low" ? "badge-neutral" : "badge-cobalt", pretty(p));
  const isDone = (t) => t.status === "solved" || t.status === "closed";
  function statusBadge(t) {
    return h("span", { class: "crm-inline" }, badge(isDone(t) ? "badge-teal" : t.status === "pending" || t.status === "on_hold" ? "badge-neutral" : "badge-cobalt", pretty(t.status)),
      t.money_gated ? badge("badge-terracotta", "Four-Stops", "Solving needs explicit human approval") : null);
  }
  function slaCell(t) {
    const now = S.now(), out = [];
    if (t.sla_first_response_breached) out.push(badge("badge-terracotta", "First reply breached"));
    if (t.sla_resolution_breached) out.push(badge("badge-terracotta", "Resolution breached"));
    if (!out.length && !isDone(t)) {
      const fr = Number(t.first_responded_s) > 0 ? 0 : Number(t.first_response_due_s), res = Number(t.resolution_due_s);
      const next = fr > 0 ? ["Reply", fr] : res > 0 ? ["Resolve", res] : null;
      if (next) out.push(h("span", { class: next[1] < now ? "crm-due is-overdue" : "crm-due", title: fmtDate(next[1], true) }, `${next[0]} ${next[1] < now ? "overdue" : "due"} ${fmtRel(next[1])}`));
    }
    if (!out.length) out.push(isDone(t) ? h("span", { class: "crm-muted" }, "Met") : h("span", { class: "crm-muted" }, "No SLA"));
    return h("td", null, h("span", { class: "crm-inline" }, out));
  }

  function ticketFilters() {
    return { status: $("crm-tk-status").value, priority: $("crm-tk-priority").value, assignee_id: $("crm-tk-assignee").value.trim(), breached: $("crm-tk-breached").checked ? "true" : "" };
  }

  // CSAT depends only on the assignee filter, so status, priority, breach toggles and saves skip it.
  async function loadTickets(queueOnly) {
    const n = nextSeq("tickets"), box = $("crm-ticket-table"), f = ticketFilters();
    const withCsat = queueOnly !== true || S.tickets.csatFor !== f.assignee_id;
    busy(box, "Loading tickets\u2026");
    if (withCsat) busy($("crm-csat"), "Loading CSAT\u2026");
    const [tRes, cRes] = await Promise.allSettled([
      get("crm-tickets", "/api/crm/tickets", Object.assign({ limit: 200 }, f)),
      withCsat ? get("crm-tickets", "/api/crm/tickets/csat/summary", { assignee_id: f.assignee_id }) : Promise.resolve(null),
    ]);
    if (stale("tickets", n)) return;
    if (withCsat) { S.tickets.csatFor = cRes.status === "fulfilled" ? f.assignee_id : null; renderCsat(cRes); }
    if (tRes.status !== "fulfilled") { $("crm-tk-count").textContent = ""; failed(box, "tickets", tRes.reason, loadTickets); return; }
    S.tickets.items = tRes.value.tickets || [];
    renderTickets();
    marked("crm-tickets");
  }

  function renderTickets() {
    const box = $("crm-ticket-table"), items = S.tickets.items;
    const breached = items.filter((t) => t.sla_first_response_breached || t.sla_resolution_breached).length;
    $("crm-tk-count").textContent = items.length ? `${items.length} ticket${items.length === 1 ? "" : "s"}${items.length >= 200 ? " (first 200 by priority, then resolution due)" : ""} \u00b7 ${breached} breached` : "";
    if (!items.length) { mount(box, emptyState("No tickets match these filters.", "Widen the status filter or clear the assignee to see more of the queue.")); return; }
    const tbody = h("tbody");
    appendTicketRows(tbody, items, 0);
    mount(box, h("div", { class: "table-wrap" }, h("table", { class: "data-table crm-ticket-table" },
      h("thead", null, h("tr", null, ["Priority", "Subject", "Status", "Assignee", "SLA", "Contact", "Opened"].map((c) => h("th", { scope: "col" }, c)))), tbody)), moreRowsBtn(tbody, items));
  }

  const ROW_PAGE = 60;
  function moreRowsBtn(tbody, items) {
    const shown = tbody.rows.length, left = items.length - shown;
    if (left <= 0) return null;
    const btn = h("button", { type: "button", class: "btn btn-secondary btn-sm crm-more" }, `Show ${Math.min(left, ROW_PAGE)} more tickets (${left} hidden)`);
    btn.addEventListener("click", () => {
      appendTicketRows(tbody, items, shown);
      const link = tbody.rows[shown] && tbody.rows[shown].querySelector("button");
      const next = moreRowsBtn(tbody, items);
      if (next) btn.replaceWith(next); else btn.remove();
      if (link) link.focus();
    });
    return btn;
  }

  function appendTicketRows(tbody, items, from) {
    const rows = document.createDocumentFragment(), end = Math.min(items.length, from + ROW_PAGE);
    for (let i = from; i < end; i += 1) {
      const t = items[i];
      rows.append(h("tr", { class: t.sla_first_response_breached || t.sla_resolution_breached ? "is-breached" : null },
        h("td", null, prioBadge(t.priority)),
        h("td", { class: "crm-subject" }, linkBtn(has(t.subject) ? t.subject : "No subject", () => openTicket(t.id)), h("div", { class: "mono crm-muted" }, `${t.id} \u00b7 ${pretty(t.category)}`)),
        h("td", null, statusBadge(t)), h("td", { class: "mono", "data-label": "Assignee" }, has(t.assignee_id) ? t.assignee_id : h("span", { class: "crm-muted" }, "Unassigned")),
        slaCell(t),
        h("td", { class: "crm-nowrap" }, has(t.contact_id) ? linkBtn("Open contact", () => go("crm-contacts", "contact", t.contact_id), `Open contact for ticket ${t.id}`) : DASH),
        h("td", { class: "mono crm-muted crm-nowrap", "data-label": "Opened", title: fmtDate(t.created_s, true) }, fmtRel(t.created_s))));
    }
    tbody.append(rows);
  }

  function renderCsat(r) {
    const box = $("crm-csat");
    if (r.status !== "fulfilled") { failed(box, "the CSAT summary", r.reason, loadTickets); return; }
    const s = r.value, dist = s.dist || [], max = Math.max(1, ...dist);
    const bars = h("div", { class: "crm-csat-dist", role: "list", "aria-label": "CSAT score distribution" }, [5, 4, 3, 2, 1].map((score) => {
      const c = Number(dist[score - 1]) || 0, fill = h("span", { class: "crm-bar-fill" });
      fill.style.width = `${Math.round((c / max) * 100)}%`;
      return h("div", { class: "crm-csat-row", role: "listitem", "aria-label": `Score ${score}: ${c} ratings` },
        h("span", { class: "mono" }, String(score)), h("span", { class: "crm-bar", "aria-hidden": "true" }, fill), h("span", { class: "mono crm-muted" }, String(c)));
    }));
    mount(box, h("div", { class: "crm-tiles" }, tile("Ratings", String(s.count ?? DASH), s.assignee_id ? `Assignee ${s.assignee_id}` : "All assignees"),
      tile("Average", s.avg_score == null ? DASH : `${Number(s.avg_score).toFixed(2)} / 5`), tile("Satisfied", fmtPct(s.satisfied_pct, 0), "Score 4 or 5")),
    s.count ? bars : emptyState("No CSAT ratings yet.", "Ratings arrive through POST /api/crm/tickets/csat after a ticket is solved."));
  }

  function selectOf(id, label, values, current) {
    return h("label", { class: "field" }, h("span", null, label), h("select", { id }, values.map((v) => h("option", { value: v, selected: v === current }, pretty(v)))));
  }

  async function openTicket(id) {
    const body = openDialog("Ticket", h("div", { class: "crm-state", role: "status" }, h("span", { class: "crm-spinner", "aria-hidden": "true" }), "Loading ticket\u2026"));
    let t;
    try { t = await get("crm-tickets", "/api/crm/tickets", { id }); } catch (err) { failed(body, "the ticket", err, () => openTicket(id)); return; }
    $("crm-dialog-title").textContent = has(t.subject) ? t.subject : "No subject";
    const gate = h("div", { class: "crm-gate", "aria-live": "polite" });
    const msg = h("p", { class: "crm-note", role: "status" });
    const form = h("form", { class: "crm-ticket-form", on: { submit: (e) => { e.preventDefault(); saveTicket(t, gate, msg); } } },
      selectOf("crm-tkd-status", "Status", TICKET_STATUSES, t.status), selectOf("crm-tkd-priority", "Priority", PRIORITIES, t.priority),
      h("label", { class: "field" }, h("span", null, "Assignee"), h("input", { id: "crm-tkd-assignee", type: "text", value: t.assignee_id || "", maxlength: "128", autocomplete: "off" })),
      h("div", { class: "form-actions" }, h("button", { type: "submit", class: "btn btn-primary btn-sm" }, "Save changes")));
    mount(body,
      h("div", { class: "crm-inline" }, prioBadge(t.priority), statusBadge(t)),
      h("dl", { class: "crm-facts" }, field("Category", pretty(t.category)), field("Assignee", txt(t.assignee_id), true), field("Opened", fmtDate(t.created_s, true)),
        field("First reply due", fmtDate(t.first_response_due_s, true)), field("First replied", fmtDate(t.first_responded_s, true)),
        field("Resolution due", fmtDate(t.resolution_due_s, true)), field("Solved", fmtDate(t.solved_s, true)), field("Tags", tagChips(t.tags_csv)),
        field("CSAT", Number(t.csat_score) > 0 ? `${t.csat_score} / 5` : DASH), field("CSAT comment", txt(t.csat_comment)), field("Ticket ID", t.id, true)),
      h("div", { class: "crm-inline" }, t.sla_first_response_breached ? badge("badge-terracotta", "First reply SLA breached") : null,
        t.sla_resolution_breached ? badge("badge-terracotta", "Resolution SLA breached") : null),
      gate, h("h3", { class: "crm-subhead" }, "Update"), form, msg,
      has(t.contact_id) ? h("div", { class: "crm-actions" }, h("button", { type: "button", class: "btn btn-secondary btn-sm", on: { click: () => go("crm-contacts", "contact", t.contact_id) } }, "Open contact")) : null);
    renderGate(t, gate);
  }

  async function renderGate(t, box) {
    if (!t.money_gated) { box.replaceChildren(); return; }
    const head = h("strong", null, "Four-Stops money lock");
    if (!has(t.approval_id)) {
      mount(box, head, h("span", null, "Setting this ticket to solved creates a pending approval. It is never auto-approved; a human must approve it with a token in Overview."));
      return;
    }
    mount(box, head, h("span", null, `Approval ${t.approval_id}: checking state\u2026`));
    try {
      const all = (await get("crm-tickets", "/api/approvals", {})).approvals || [];
      const a = all.find((x) => x.id === t.approval_id);
      const st = a ? a.status : "unknown";
      mount(box, head, h("span", { class: "crm-inline" }, `Approval ${t.approval_id}`, badge(st === "approved" ? "badge-teal" : st === "rejected" ? "badge-terracotta" : "badge-amber", pretty(st))),
        st === "pending" ? h("span", null, "Waiting for a human decision. Solving stays blocked until it is approved.") : null,
        st === "pending" ? h("button", { type: "button", class: "btn btn-secondary btn-sm", on: { click: () => { closeDialog(); MC.switchView("overview"); } } }, "Review in Overview") : null);
    } catch (err) { mount(box, head, h("span", null, `Approval ${t.approval_id}: state unknown (${errMsg(err)}).`)); }
  }

  async function saveTicket(t, gate, msg) {
    const change = { ticket_id: t.id };
    const st = $("crm-tkd-status").value, pr = $("crm-tkd-priority").value, as = $("crm-tkd-assignee").value.trim();
    if (st !== t.status) change.status = st;
    if (pr !== t.priority) change.priority = pr;
    if (as !== (t.assignee_id || "")) change.assignee_id = as;
    if (Object.keys(change).length === 1) { msg.textContent = "Nothing changed."; return; }
    msg.textContent = "Saving\u2026";
    try {
      const r = await post("crm-tickets", "/api/crm/tickets/update", change);
      Object.assign(t, r.ticket || {});
      if (r.reason === "four_stops_approval_required") {
        if (has(r.approval_id)) t.approval_id = r.approval_id;
        $("crm-tkd-status").value = t.status;
        msg.textContent = `Not solved: Four-Stops approval ${txt(r.approval_id)} is pending. The status stays ${pretty(t.status)} until a human approves it${Object.keys(change).length > 2 ? "; your other changes were saved" : ""}.`;
        MC.showToast("Ticket solve is waiting for Four-Stops approval.");
      } else { msg.textContent = "Saved."; MC.showToast("Ticket updated."); }
      renderGate(t, gate);
      loadTickets(true);
    } catch (err) { msg.textContent = `Save failed: ${errMsg(err)}`; }
  }

  // ---------- Wiring ----------
  const LOADERS = { "crm-contacts": loadContacts, "crm-accounts": () => loadAccounts(false), "crm-pipeline": loadPipeline, "crm-tickets": loadTickets };
  function load(view) {
    const fn = LOADERS[view];
    if (!fn) return Promise.resolve();
    syncProject();
    try { performance.clearMarks(`crm:${view}:rendered`); performance.mark(`crm:${view}:start`); } catch (_) { /* best effort */ }
    return fn();
  }

  function debounce(fn, ms) { let t = 0; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; }

  function bind() {
    const kind = $("crm-lookup-kind");
    kind.replaceChildren(...ID_KINDS.map(([v, l]) => h("option", { value: v }, l)));
    $("crm-contact-lookup").addEventListener("submit", (e) => { e.preventDefault(); openContact(kind.value, $("crm-lookup-value").value); });
    ["crm-acct-lifecycle", "crm-acct-owner", "crm-acct-tag"].forEach((id) => $(id).addEventListener(id === "crm-acct-lifecycle" ? "change" : "input", debounce(() => loadAccounts(false), 300)));
    $("crm-pipe-select").addEventListener("change", (e) => {
      const chosen = S.pipe.list.find((p) => p.id === e.target.value);
      if (chosen) showDeals(chosen, nextSeq("pipe"), null); else loadPipeline();
    });
    $("crm-pipe-currency").addEventListener("change", async (e) => {
      S.pipe.currency = e.target.value;
      const r = (await Promise.allSettled([get("crm-pipeline", "/api/crm/forecast", { currency: S.pipe.currency })]))[0];
      if (r.status === "fulfilled") S.pipe.fc = r.value;
      renderForecast(r);
    });
    ["crm-tk-status", "crm-tk-priority", "crm-tk-breached"].forEach((id) => $(id).addEventListener("change", () => loadTickets(true)));
    $("crm-tk-assignee").addEventListener("input", debounce(() => loadTickets(true), 300));
    $("crm-dialog-close").addEventListener("click", closeDialog);
    $("crm-dialog").addEventListener("close", () => { if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); });
    const proj = $("crm-project");
    // A value typed before this script loaded wins over the remembered one.
    let stored = "";
    try { stored = localStorage.getItem("freewill_crm_project") || ""; } catch (_) { stored = ""; }
    if (stored && proj.value === proj.defaultValue) proj.value = stored;
    syncProject();
    proj.addEventListener("change", () => {
      syncProject();
      try { localStorage.setItem("freewill_crm_project", S.project); } catch (_) { /* storage optional */ }
      const active = document.querySelector(".view.is-active");
      if (active && LOADERS[active.id.slice(5)]) load(active.id.slice(5));
    });
  }

  function syncProject() {
    const next = $("crm-project").value.trim() || "freewill";
    if (next === S.project) return;
    S.project = next;
    S.contact.current = null; S.account.current = null; S.account.items = []; S.account.defs = null; S.pipe.id = "";
  }

  bind();
  window.FreewillCrm = { load, stats: S.calls };
})();

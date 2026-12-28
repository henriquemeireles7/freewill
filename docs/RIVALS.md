# Rivals Teardown: freewill (CRM lens)

> **Checked:** 2026-12-29 (freewill codebase at `e93352e`; rival vendor pages `[S1]`–`[S50]` last verified 2026-12-28).
> **Card:** cl-e707 (refreshing cl-e1ab / cl-f8da). **Method:** read the freewill repo at `e93352e` (originally `c608419`),
> and compared against public pricing pages, official docs, and GitHub repos verified on 2026-12-28. No sign-ups,
> no paid tools, no contact with any vendor. Every competitor claim cites a source ID (`[S#]`); the full list is in
> [Sources](#sources). Anything not confirmed on a cited page is listed under [Assumptions & Unverified](#assumptions--unverified).
> All text here is our own summary (clean room); no vendor copy, code, or assets are reproduced.

**How to read the cells:** `✓` = confirmed (for freewill: in the code at `e93352e`, with landing commit SHAs noted
where closed since `c608419`; for a rival: on the cited page as of 2026-12-28). `—` = not built (freewill), or not
confirmed on any page we read (rival). A `—` for a rival does **not** prove the rival lacks the feature.

## Status Since This Teardown

> **Updated:** 2026-12-29 at `e93352e` (card cl-e707). The original teardown audited `c608419` (2026-12-28);
> Phases 1–3, 5, and 6 (plus CSAT from Phase 4 and GDPR/tenant/CLI hardening) have since landed on `main`.
> Rival vendor pages were not re-fetched on 2026-12-29 and remain as verified on 2026-12-28.

| Gap at `c608419` | Status on `main` (`e93352e`) |
|---|---|
| Companies/accounts, owners, typed custom fields | Landed in `89da1f5` (custom objects remain unbuilt) |
| Deals, pipelines, lead inbox, weighted forecast | Landed in `a6a2031` (cl-d2d3) |
| Tickets, SLA timers and policies, macros, CSAT | Landed in `ea3d8f5` (cl-5d61) |
| Remote MCP over HTTP (`POST /mcp`) | Partial: `f6bd699` (cl-11b2) ships `POST /mcp` with static scoped bearer tokens, `e966222` (cl-7c2e) maps account/sales/support tools to `crm:read`/`crm:write`, and `edc4e0d` (cl-1360) echoes JSON-RPC IDs cleanly. OAuth 2.1 is not supported. |
| CRM screens in Mission Control | Landed in `65194b7` (cl-5dd4: Contacts, Accounts, Deal Pipeline kanban, Ticket Queue) + `0cae434` (cl-7b49: bearer-token login + gzip static assets) |
| Full GDPR export & atomic forget | Landed across `1da5b00` (cl-ea1b), `708deee` (cl-6062: full timeline, deal/ticket custom fields, count-bound receipt), `48fcd9a` (cl-0c08: forget rollback proof + capped 4 MiB export paging), and `28440be` (cl-b584: atomic 21-section forget with linked revenue anonymization and project-scoped LTV copy) |
| Explicit `project_id` on CRM writes | Landed in `cb26ed5` (cl-1671): required on all 45 HTTP POST and 24 stdio MCP CRM writes |
| Zero-DB CLI help & unknown-command errors | Landed in `4d6b80f` (cl-e3ca) |
| Governance, principles & verification suite | Landed in `5bfb7a4` / `e93352e`: 179 automated tests on `e93352e` (175 in the `cb26ed5` G-08 audit snapshot, +4 in `28440be`), 8 proposed principles (`docs/principles.md`), 8 measured goals (`docs/goals.md`) |

Help Center + Four-Stops AI answer drafts (`cl-b571`), lead scoring/round-robin routing/forecast categories (`cl-6580`),
CRM event subscriptions + signed outbound webhooks (`cl-f8a5`), LTV-tiered SLAs + live customer cards, custom objects,
OAuth 2.1 for remote MCP, and email/calendar sync are still not built.

## 1. Verified Baseline

- **Target user & core job:** A founder or small team running a handful of consumer apps. They need one system
  of record for customers, leads, deals, support conversations, payments, and feedback. Agents and scripts
  reach it through REST and MCP first, and a person approves anything that moves money or messages people.
- **Built capabilities (verified from repo at `e93352e`):**
  - **Client records (`src/crm_contacts.blood`, `src/crm_accounts.blood`, `src/crm_accounts_api.blood`, `src/crm_store.blood`):**
    contacts with a 6-step lifecycle (`lead → trial → paid → at_risk → churned → advocate`) and checked stage
    changes. Identities resolve by normalized index across email, phone, WhatsApp, Instagram handle, Stripe ID,
    and Lastlink ID. Companies/accounts (with contact linking and free-mail-skipping business-domain auto-link),
    record owners, and typed custom fields (`text|number|bool|date|enum`, up to 100 per record kind) landed in
    `89da1f5`. Also: tags, `enrichment_json`, append-only timeline, consent ledger with SHA-256 proof hash,
    channel suppression, full GDPR/LGPD export (all sections, capped 4 MiB paging, count-bound receipt), and
    atomic 21-section GDPR forget with rollback proof and linked revenue anonymization (`1da5b00`, `708deee`,
    `48fcd9a`, `28440be`). All PII lives in an isolated `crm.db` (30 `fw_*` tables), separate from `freewill.db`
    (29 tables).
  - **Sales (`src/crm_sales.blood`, `src/crm_sales_api.blood`, `src/crm_growth.blood`):** default and custom
    pipelines with ordered stages and probabilities, deals with stage history, win/loss/reopen rules, stale-deal
    tracking, lead inbox with lead-to-deal conversion, and weighted forecast by close month and owner (`a6a2031`).
    First- and last-touch attribution (UTM, fbclid, gclid, ref code) and idempotent Stripe/Lastlink revenue
    events that update contact LTV atomically and link to deals.
  - **Customer support (`src/crm_support.blood`, `src/crm_support_api.blood`, `src/crm_engage.blood`):** tickets
    on threads with status/priority/assignee, SLA timers and policies (first response and resolution targets),
    macros, 1–5 CSAT ratings + summaries, ticket-to-feedback conversion, and Four-Stops money-gated ticket solve
    (`ea3d8f5`). Inbound and outbound messages on `email|whatsapp|ig_dm|sms|in_app` with threads and a 24h window.
  - **Marketing & growth (`src/crm_engage.blood`, `src/crm_growth.blood`):** parameterized segments respecting
    consent and suppression, Four-Stops-gated campaigns with a deliverability circuit breaker (`paused_spam`),
    conversions-API dry-run outbox, feedback voting ranked by summed voter LTV, referrals, and an approval-gated
    content queue.
  - **Surfaces:** `/api/crm/*` REST routes and **73 MCP tools** (35 CRM, 8 Decisions, 30 Engine) over both stdio
    (`freewill mcp`) and Streamable HTTP (`POST /mcp` with static scoped `fwm_*` bearer tokens, project
    allow-lists, rate limits, audit log, and JSON-RPC `id` echo: `f6bd699`, `e966222`, `edc4e0d`). Explicit
    `project_id` is required on all 45 HTTP POST and 24 stdio MCP CRM writes (`cb26ed5`). CLI `--help`,
    `--version`, and unknown-command errors run in zero-DB preflight (`4d6b80f`).
  - **Mission Control UI (`web/app.js` 699 lines, `web/crm.js` 776 lines, embedded in `src/web_assets_*.blood`):**
    lazy-loaded CRM screens (Contacts, Accounts, Deal Pipeline kanban, Ticket Queue with SLA/CSAT/Four-Stops
    solve), bearer-token login (`Authorization: Bearer` + `X-Freewill-Project`), and gzip-compressed static
    assets (`65194b7`, `0cae434`; 35,980 B gzipped across all 5 web files, 20.4 KB first load).
  - **Decision brain & ops engine:** Decisions Engine (`src/decisions*.blood`), ranked For-You feed, sequential
    A/B with SHA-256 bucketing, SRM checks, and Beta-Binomial / O'Brien-Fleming stopping (`src/experiments.blood`),
    Gen 3 escalation ladder + Four-Stops lock (`src/gen3.blood`), durable cron/webhook loops with DLQ replay and
    kill switch, work board DAG, OTel JSONL ingest with cached p50/p95/p99 rollups and error grouping, and health
    probes with SLO incidents and non-money auto-rollback.
  - **Packaging & governance:** one native Blood `0.0.23` binary on SQLite WAL (`BSL 1.1 → AGPLv3`), 179
    automated tests on `e93352e` (175 in the `cb26ed5` G-08 audit snapshot, +4 in `28440be`), 8 proposed design
    principles (`docs/principles.md`), and 8 measured project goals (`docs/goals.md`).
- **UX flows & architectural boundaries:** agents and scripts hit REST or MCP (stdio or remote `POST /mcp`),
  while operators use embedded Mission Control (zero CDN, offline-capable) for ops panels, Four-Stops approvals,
  and CRM Contacts/Accounts/Pipeline/Ticket screens. `freewill.db` and `crm.db` enforce a strict PII wall so
  ops telemetry, pulses, and remote MCP audit rows never store customer PII. `README.md`, `docs/ARCHITECTURE.md`,
  and `docs/MCP-REFERENCE.md` all lead with freewill as a headless CRM + decision brain.
- **Observed friction (at `e93352e`):**
  - No Help Center / knowledge base or Four-Stops-gated AI answer drafts (`cl-b571`).
  - No rules-based lead scoring, round-robin owner routing, or deal forecast categories (`cl-6580`).
  - No CRM event subscriptions or signed outbound webhooks (`cl-f8a5`).
  - No LTV-derived SLA tiers or live customer cards in support views, and no custom objects yet (only typed
    custom fields on contacts, accounts, deals, and tickets).
  - Remote MCP (`POST /mcp`) uses static scoped bearer tokens; OAuth 2.1 is not supported, and 43 of 73 MCP
    tools still use dotted `freewill.*` names (`docs/goals.md` G-04).
  - No email/calendar sync and no built-in outbound send transport: campaigns write `fw_deliveries` rows and
    ticket replies record on the thread without delivering externally.

## 2. Sixteen Competitors (8 Direct + 8 Indirect)

### Direct Competitors

1. **HubSpot** — the default all-in-one CRM for small teams: free tier, sales, service, and marketing hubs,
   and a generally available remote MCP server [S1][S2][S5].
2. **Attio** — a data-model-first CRM priced per workspace: custom objects, an MCP server on every plan, and
   SQL over API/MCP at the top tier [S9].
3. **Salesforce** — the enterprise reference for leads, opportunities, and forecasting, plus hosted MCP
   servers [S12][S13].
4. **Pipedrive** — a pipeline-first SMB sales CRM with a forecast view and a native MCP server on all plans
   [S15][S16][S18].
5. **Intercom** — an AI-first support suite: shared inbox, tickets, help center, Fin billed per outcome, and
   a remote MCP server [S20][S21].
6. **Zendesk** — the incumbent help desk: tickets, SLAs, macros, CSAT, help centers, and priced automated
   resolutions [S25].
7. **Plain** — API-first B2B support: GraphQL API, threads, tiers, SLAs, CSAT, and MCP on all plans
   [S29][S30].
8. **Twenty** — an open-source CRM (AGPLv3 core) you can self-host, with unlimited custom objects, REST and
   GraphQL, webhooks, and MCP [S33][S34][S35].

### Indirect Competitors

1. **n8n** — the workflow layer founders use to glue CRMs together; freewill Loops replaces it [S38][S39].
2. **Temporal** — the reference for durable execution; freewill Loops competes on the "durable" claim [S40].
3. **Linear** — the work board, with customer requests and issue SLAs that link support to engineering
   [S41].
4. **PostHog** — product analytics, flags, experiments, and errors in one free-tier-heavy suite [S42][S43].
5. **Sentry** — error tracking and tracing, with an AI debugger and MCP access [S44][S45].
6. **Statsig** — the experimentation bar: sequential testing, CUPED, and session replay [S46].
7. **BetterStack** — uptime, on-call, status pages, and logs; freewill Health replaces part of it [S47].
8. **CrewAI** — multi-agent orchestration with human-in-the-loop input and OTel tracing; competes with Gen 3
   governors [S48][S49].

## 3. Competitive Teardown & Verified Gap Analysis

### HubSpot (`Direct`)
- **What Users Love (Evidence-Backed):** free CRM for up to 2 users [S1]. Sales Hub allows 15, 100, or 350
  pipelines by tier [S3]. Ticketing starts at Starter [S1]. CRM segments, multi-touch revenue attribution, and
  marketing email are in Marketing Hub [S4]. The remote MCP server is generally available, uses OAuth, can
  read contacts, companies, deals, and tickets, and has write tools [S2]. Permanent (GDPR) delete with proof
  of deletion [S7]. Payments can be linked to records [S8].
- **Verified Gaps:** `Partial` remote MCP over HTTP (`f6bd699`, `e966222`, `edc4e0d` ship `POST /mcp` with
  static scoped bearer tokens and JSON-RPC id echo; OAuth 2.1 is still `Missing`). `Missing` custom objects
  (HubSpot needs Enterprise for them [S6]; companies/accounts and typed custom fields landed in `89da1f5`).
  `Missing` knowledge base [S5] (CSAT and tickets landed in `ea3d8f5`; deals and pipelines in `a6a2031`).
  `Partial` attribution: freewill has first and last touch, while HubSpot offers multi-touch [S4].
- **80/20 Clean-Room Adaptation:** an HTTP MCP endpoint backed by the existing dispatcher, with scoped
  tokens, search with filter groups and pagination, and batch get by ID. Agents then reach `crm.db` from
  hosted clients.
- **What NOT to Copy:** pricing tiers based on contact count [S4], one-time onboarding fees [S4], and
  gating custom objects behind the top tier [S6].

### Attio (`Direct`)
- **What Users Love (Evidence-Backed):** custom objects (12 on Pro, unlimited on Ultra) and an MCP server on
  every plan, including Free [S9]. Workflows, API, and webhooks on all plans; sequences from Pro; SQL over
  API/MCP on Ultra [S9]. Several pipelines in one Deals object, and a weighted pipeline built from a stage
  probability formula [S10][S11].
- **Verified Gaps:** `Missing` custom objects (typed custom fields landed in `89da1f5`). `Missing` outbound
  webhooks. `Missing` sequences. `Missing` email sync [S9]. `Partial` reporting: Mission Control now ships CRM
  record, kanban, and ticket views (`65194b7`) and weighted forecasts (`a6a2031`), but custom CRM report
  builders and read-only SQL over API/MCP are not built.
- **80/20 Clean-Room Adaptation:** typed custom fields on contact, account, deal, and ticket. Stage
  probability lives on the stage row so weighted value is computed in SQL. Add a read-only SQL MCP tool
  against a `crm.db` view that excludes PII.
- **What NOT to Copy:** a per-workspace credit system for AI questions [S9], and record caps by tier
  [S9].

### Salesforce (`Direct`)
- **What Users Love (Evidence-Backed):** lead management, assignment, routing, and scoring. Opportunity
  management, pipeline inspection, and advanced or predictive forecasting [S12]. Hosted MCP servers became
  GA in April 2026 for Enterprise Edition and above, and custom logic can be exposed as MCP tools [S13][S14].
- **Verified Gaps:** `Missing` lead routing and scoring. `Partial` forecasting: weighted forecast by owner and
  close month landed (`a6a2031`), while commit/best-case forecast categories remain `Missing`. `Partial` custom
  MCP tools: freewill's 73-tool catalog is fixed at compile time.
- **80/20 Clean-Room Adaptation:** forecast by owner and close month, using commit/best-case categories
  computed from stage. Round-robin lead assignment as a durable loop step.
- **What NOT to Copy:** charging for API access as a per-user add-on [S12], MCP usage metered by credits
  [S13], and a large edition matrix ($25 to $550 per user [S12]).

### Pipedrive (`Direct`)
- **What Users Love (Evidence-Backed):** a forecast view that buckets deals by expected close date, with
  weighted values from deal or stage probability [S15]. A revenue forecast report [S16]. A Leads Inbox that
  shares custom fields with deals [S17]. A native MCP server on all plans, launched 2026-06-30, with OAuth,
  read, and create/update [S18].
- **Verified Gaps:** `Partial` deal probability: deals, pipelines, stage probability, weighted forecast, and a
  separate lead inbox all landed (`a6a2031`); per-deal probability overrides (separate from stage probability)
  remain `Missing`.
- **80/20 Clean-Room Adaptation:** a deal's own probability overrides its stage probability. A forecast
  endpoint groups open and won deals by month. A lead can become a deal and keeps its contact link.
- **What NOT to Copy:** caps on custom fields by plan [S17], and forecasting locked to higher plans [S15].

### Intercom (`Direct`)
- **What Users Love (Evidence-Backed):** a shared inbox with ticketing on Essential, a workflow builder on
  Advanced, and SLAs on Expert [S20]. Fin AI agent at $0.99 per outcome [S20]. A public help center
  (multilingual on Advanced) [S20]. CSAT surveys sent on close [S22]. Remote MCP over Streamable HTTP, US
  workspaces only [S21]. A user-delete-request API [S23]. Series campaigns via a $99/month add-on [S24].
- **Verified Gaps:** `Missing` help center. `Missing` customer-facing AI answer agent / drafts. `Partial`
  inbox: tickets, SLA clocks, assignment, macros, and CSAT landed (`ea3d8f5`), and Mission Control includes a
  Ticket Queue view (`65194b7`), but a unified multichannel conversation inbox view is still `Missing`.
- **80/20 Clean-Room Adaptation:** a markdown help center served by the binary. An AI answer drafter that
  posts drafts to the Decisions feed, and auto-sends only within a policy the human approved. Count
  resolutions as a metric, not as a bill.
- **What NOT to Copy:** pricing per AI outcome [S20], outbound messaging sold as a separate add-on [S24],
  and MCP limited by region [S21].

### Zendesk (`Direct`)
- **What Users Love (Evidence-Backed):** Suite Team has ticketing, macros, and a help center; Professional
  adds SLAs, CSAT, skills routing, and up to 5 help centers [S25]. AI agents with automated resolutions
  included per agent, then charged per resolution [S25]. A documented two-step permanent delete and
  automatic PII removal from the audit log [S26][S27].
- **Verified Gaps:** `Missing` skills routing and help center. (Tickets, priorities, SLA policies, macros, and
  CSAT landed in `ea3d8f5`.)
- **80/20 Clean-Room Adaptation:** a ticket object linked to contact, account, and thread. An SLA policy
  table (first reply and next reply by priority and tier). Macros as stored action bundles that MCP can
  call. A CSAT request on solve, consent-checked.
- **What NOT to Copy:** per-resolution AI pricing [S25], and the rule that open tickets block a user
  delete [S26]. freewill's forget should close or redact tickets atomically instead.

### Plain (`Direct`)
- **What Users Love (Evidence-Backed):** a public API on all plans; GraphQL for customers, threads, tenants,
  and import [S29][S30][S31][S32]. Thread fields and tiers. SLAs on Horizon and up. CSAT, a knowledge base,
  Customer Agent, and MCP on all plans [S29]. Customer cards that show live data from your own systems
  [S29]. Imported threads skip SLAs [S31].
- **Verified Gaps:** `Missing` customer cards (live app data next to a conversation). `Missing` tiers tied
  to SLA. `Partial` thread/ticket fields: typed custom fields landed on tickets (`89da1f5`), and explicit
  `project_id` enforces app isolation (`cb26ed5`), but there is no B2B tenant object separate from accounts.
- **80/20 Clean-Room Adaptation:** tie SLA tier to LTV band, since freewill already knows LTV. A card
  endpoint pulls a JSON summary from each app's health or admin URL when an agent opens a thread. Imports
  skip SLA clocks.
- **What NOT to Copy:** a minimum or maximum seat band per plan [S29], and AI billed through credits
  [S29].

### Twenty (`Direct`)
- **What Users Love (Evidence-Backed):** open-source core under AGPLv3 (some files under an enterprise
  license) [S33]. Free to self-host with Docker Compose [S34][S35]. Unlimited custom objects and fields,
  workflows, REST and GraphQL, webhooks, MCP, and AI agents on every plan [S34]. Objects can be defined as
  code with an SDK [S36].
- **Verified Gaps:** `Missing` custom objects (typed custom fields landed in `89da1f5`). `Missing` outbound
  webhooks. `Missing` email and calendar sync [S34]. (Deal pipeline kanban and CRM list/record views landed in
  Mission Control in `65194b7`.)
- **80/20 Clean-Room Adaptation:** field definitions as rows (`fw_field_defs`) validated on write. Objects
  declared in a small manifest, not a UI builder. Kanban in Mission Control, driven by stage.
- **What NOT to Copy:** a multi-service stack (Postgres, Redis, BullMQ, and at least 2 GB of RAM)
  [S35][S36], and a web app that has to be online before the API works.

### n8n (`Indirect`)
- **What Users Love (Evidence-Backed):** a visual workflow builder. Billing counts each whole workflow run
  as one execution [S38]. A self-hosted edition on GitHub [S38].
- **Verified Gaps:** `Missing` CRM event triggers (deal stage changed, SLA breached) that start loops.
  `Partial` connectors: freewill loops have cron, webhooks, and step specs, but no connector catalog.
- **80/20 Clean-Room Adaptation:** emit typed CRM events into `fw_workflow_runs` so loops can subscribe.
  Add a short list of first-party steps (send via provider, post webhook).
- **What NOT to Copy:** a source-available "sustainable use" license plus enterprise files [S39], and a
  large node catalog to maintain.

### Temporal (`Indirect`)
- **What Users Love (Evidence-Backed):** durable workflows with timers, signals, and queries. MIT core,
  self-hostable [S40][S50]. Cloud is billed per action, and replay actions are not billed [S40].
- **Verified Gaps:** `Partial` durable timers: freewill has cron and retry, but no per-entity timers or
  signals, which SLA clocks and sequences need.
- **80/20 Clean-Room Adaptation:** a `fw_timers` table keyed to an entity, with fire-at and cancel on
  signal. SLA clocks and sequence steps run on it.
- **What NOT to Copy:** a separate cluster to run, and metering per action [S40].

### Linear (`Indirect`)
- **What Users Love (Evidence-Backed):** customer requests on every plan. Triage, plus Triage Intelligence
  and Issue SLAs on Business. API, webhooks, and MCP on all plans [S41].
- **Verified Gaps:** `Missing` links between a ticket or feedback item and a board task, with the
  customer's LTV shown on the task. `Missing` issue SLAs on board tasks.
- **80/20 Clean-Room Adaptation:** a `fw_task_customer_links` table. Task priority gets a boost from the
  summed LTV of linked customers, reusing `top_feedback_by_ltv`.
- **What NOT to Copy:** per-seat pricing for collaborators [S41].

### PostHog (`Indirect`)
- **What Users Love (Evidence-Backed):** a generous monthly free tier across analytics, replay, flags and
  experiments, surveys, and errors. A free MCP server [S42]. MIT outside the `ee/` directory [S43].
- **Verified Gaps:** `Missing` product events per contact (identify, then funnels feeding segments).
  `Missing` surveys beyond feedback votes. `Missing` session replay.
- **80/20 Clean-Room Adaptation:** OTel spans with `contact_id` resolve through the identity index, so
  segments can filter on "did X in the last N days". Skip replay.
- **What NOT to Copy:** charging per event and per recording [S42].

### Sentry (`Indirect`)
- **What Users Love (Evidence-Backed):** errors plus spans, with Seer AI root-cause and fix generation on
  paid plans. CLI and MCP access [S44]. The FSL license turns into Apache 2.0 later [S45].
- **Verified Gaps:** `Missing` links from an error group to affected contacts and open tickets (support
  context). `Partial` AI triage: Gen 3 triages ops findings, but not customer impact.
- **80/20 Clean-Room Adaptation:** when `fw_otel_errors` rows carry a user identity, a ticket thread shows
  "errors this customer hit in the last 24h".
- **What NOT to Copy:** AI debugging sold as prepaid credits [S44].

### Statsig (`Indirect`)
- **What Users Love (Evidence-Backed):** sequential testing to stop peeking, CUPED variance reduction,
  session replay, and warehouse-native deployment on Enterprise [S46].
- **Verified Gaps:** `Missing` CUPED. `Partial` experiment targets: freewill can test product surfaces,
  but CRM campaigns cannot yet be experiment arms or holdouts.
- **80/20 Clean-Room Adaptation:** a campaign holdout arm (bucketing by contact ID) whose outcome is
  revenue events. CUPED uses each contact's LTV before the experiment.
- **What NOT to Copy:** pricing per event above the free tier [S46].

### BetterStack (`Indirect`)
- **What Users Love (Evidence-Backed):** uptime monitors, on-call with phone and SMS, public status pages,
  logs, and error tracking, all with a free tier [S47].
- **Verified Gaps:** `Missing` public status page. `Missing` on-call paging. `Missing` proactive notice to
  affected customers during an incident.
- **80/20 Clean-Room Adaptation:** the binary serves a read-only status page from `fw_health_incidents`.
  An incident can draft a customer notice to the affected segment, gated by Four-Stops.
- **What NOT to Copy:** per-responder license pricing [S47], and telephony infrastructure.

### CrewAI (`Indirect`)
- **What Users Love (Evidence-Backed):** human-in-the-loop input, tracing, and OpenTelemetry on all plans
  [S48]. MIT framework [S49].
- **Verified Gaps:** `Partial` agent traces: Gen 3 logs ladder tiers, but agent tool calls through MCP
  are not yet emitted as OTel spans per decision.
- **80/20 Clean-Room Adaptation:** every MCP `tools/call` writes a span (tool, project, latency, money
  gate), and each Decision links to its spans.
- **What NOT to Copy:** a general-purpose agent framework. freewill should stay the system of record and
  safety lock, not the agent runtime.

### Master Comparison Matrix

#### A. CRM pillars (direct rivals)

| Capability Pillar | freewill | HubSpot | Attio | Salesforce | Pipedrive | Intercom | Zendesk | Plain | Twenty |
|---|---|---|---|---|---|---|---|---|---|
| **Client records** | | | | | | | | | |
| Contact/customer records via API | ✓ | ✓ [S2] | ✓ [S9] | ✓ [S12] | ✓ [S18] | ✓ [S21] | ✓ [S27] | ✓ [S30] | ✓ [S34] |
| Multi-identity resolution (email/phone/WA/IG/payment IDs) | ✓ | — | — | — | — | — | — | — | — |
| Companies / accounts | ✓ `89da1f5` | ✓ [S2] | — | — | ✓ [S18] | ✓ [S21] | ✓ [S26] | ✓ tenants [S31] | — |
| Custom fields | ✓ `89da1f5` | ✓ [S2] | ✓ [S11] | — | ✓ [S17] | — | — | ✓ [S29] | ✓ [S34] |
| Custom objects | — | ✓ Ent. [S6] | ✓ Pro+ [S9] | — | — | — | — | — | ✓ [S34] |
| Activity timeline | ✓ | ✓ [S2] | ✓ [S9] | — | — | — | — | ✓ [S31] | — |
| GDPR export + permanent forget | ✓ `1da5b00`..`28440be` | ✓ [S7] | — | — | — | ✓ [S23] | ✓ [S26] | — | — |
| Consent ledger + suppression | ✓ | — | — | — | — | — | — | — | — |
| **Sales** | | | | | | | | | |
| Leads | ✓ inbox `a6a2031` | — | — | ✓ [S12] | ✓ [S17] | — | — | — | — |
| Deals + multiple pipelines | ✓ `a6a2031` | ✓ [S3] | ✓ [S10] | ✓ [S12] | ✓ [S15] | — | — | — | ✓ [S34] |
| Forecasting / weighted pipeline | ✓ `a6a2031` | ✓ [S3] | ✓ [S11] | ✓ [S12] | ✓ [S15][S16] | — | — | — | — |
| Payment-linked revenue + LTV | ✓ | ✓ [S8] | — | — | — | — | — | — | — |
| Revenue attribution | ✓ first/last | ✓ multi-touch [S4] | — | — | — | — | — | — | — |
| **Support** | | | | | | | | | |
| Multichannel conversations / inbox | Partial: API + ticket queue UI `65194b7` | ✓ [S5] | — | — | — | ✓ [S20] | ✓ [S25] | ✓ [S29] | — |
| Tickets | ✓ `ea3d8f5` | ✓ [S1] | — | — | — | ✓ [S20] | ✓ [S25] | ✓ threads [S29] | — |
| SLA policies | ✓ `ea3d8f5` | ✓ [S5] | — | — | — | ✓ [S20] | ✓ [S25] | ✓ [S29] | — |
| Macros | ✓ `ea3d8f5` | — | — | — | — | ✓ [S22] | ✓ [S25] | — | — |
| CSAT | ✓ `ea3d8f5` | ✓ [S5] | — | — | — | ✓ [S22] | ✓ [S25] | ✓ [S29] | — |
| Help center / knowledge base | — | ✓ [S5] | — | — | — | ✓ [S20] | ✓ [S25] | ✓ [S29] | — |
| Customer-facing AI support agent | — | ✓ [S5] | — | — | — | ✓ [S20] | ✓ [S25] | ✓ [S29] | — |
| **Marketing** | | | | | | | | | |
| Segments | ✓ consent-aware | ✓ [S4] | — | — | — | — | — | — | — |
| Campaigns / sequences | ✓ | ✓ [S4] | ✓ Pro+ [S9] | — | — | ✓ add-on [S24] | — | — | — |
| Human approval on bulk/cold sends | ✓ | — | — | — | — | — | — | — | — |
| Feedback ranked by customer LTV | ✓ | — | — | — | — | — | — | — | — |
| **API / MCP / agents** | | | | | | | | | |
| Public API | ✓ REST | ✓ [S2] | ✓ [S9] | ✓ add-on [S12] | — | ✓ [S21] | ✓ [S27] | ✓ GraphQL [S30] | ✓ REST+GraphQL [S34] |
| First-party MCP server | ✓ stdio + HTTP (73 tools) | ✓ [S2] | ✓ [S9] | ✓ [S13] | ✓ [S18] | ✓ [S21] | — | ✓ [S29] | ✓ [S34] |
| Remote MCP (HTTP + OAuth) | Partial: bearer tokens, no OAuth `f6bd699`, `e966222`, `edc4e0d` | ✓ [S2] | — | ✓ [S13] | ✓ [S18] | ✓ [S21] | — | — | ✓ [S34] |
| Outbound webhooks | — | — | ✓ [S9] | — | — | — | — | — | ✓ [S34] |
| Engine-enforced human lock on money/messaging | ✓ | — | — | — | — | — | — | — | — |
| **Self-hosting / licensing / pricing** | | | | | | | | | |
| Self-host | ✓ single binary | — | — | — | — | — | — | — | ✓ Docker [S35] |
| Source-available or OSS | ✓ BSL→AGPLv3 | — | — | — | — | — | — | — | ✓ AGPLv3 core [S33] |
| Free tier | ✓ self-host | ✓ 2 users [S1] | ✓ 3 users [S9] | ✓ Free Suite [S12] | — | — | — | — | ✓ self-host [S34] |
| Pricing model | none per seat | per seat [S1] | per workspace + seats [S9] | per user [S12] | per seat (unverified) | per seat + per AI outcome [S20] | per agent + per AI resolution [S25] | per user [S29] | per user; self-host free [S34] |

#### B. Decision & engine layer (indirect rivals, second priority)

| Capability Pillar | freewill | n8n | Temporal | Linear | PostHog | Sentry | Statsig | BetterStack | CrewAI |
|---|---|---|---|---|---|---|---|---|---|
| Durable cron/webhook workflows | ✓ | ✓ [S38] | ✓ [S40] | — | — | — | — | — | — |
| Per-entity durable timers/signals | — | — | ✓ [S40] | — | — | — | — | — | — |
| Work board / issues | ✓ | — | — | ✓ [S41] | — | — | — | — | — |
| Customer requests linked to work | — | — | — | ✓ [S41] | — | — | — | — | — |
| Telemetry (spans/metrics) | ✓ | — | — | — | ✓ [S42] | ✓ [S44] | — | ✓ [S47] | ✓ [S48] |
| Error tracking + grouping | ✓ | — | — | — | ✓ [S42] | ✓ [S44] | — | ✓ [S47] | — |
| A/B experiments with sequential stopping | ✓ | — | — | — | ✓ [S42] | — | ✓ [S46] | — | — |
| CUPED variance reduction | — | — | — | — | — | — | ✓ [S46] | — | — |
| Session replay | — | — | — | — | ✓ [S42] | — | ✓ [S46] | — | — |
| Health probes + SLO incidents | ✓ | — | — | — | — | — | — | ✓ [S47] | — |
| Auto-rollback that skips money actions | ✓ | — | — | — | — | — | — | — | — |
| Status pages / on-call paging | — | — | — | — | — | — | — | ✓ [S47] | — |
| AI escalation with human-in-the-loop | ✓ Gen 3 + Four-Stops | — | — | ✓ agents [S41] | — | ✓ Seer [S44] | — | — | ✓ [S48] |
| MCP access | ✓ stdio + HTTP | — | — | ✓ [S41] | ✓ [S42] | ✓ [S44] | — | — | — |
| Self-host / open license | ✓ BSL→AGPLv3 | ✓ source-available [S39] | ✓ MIT [S50] | — | ✓ MIT core [S43] | ✓ FSL [S45] | — | — | ✓ MIT [S49] |

### Top Verified Gaps (ranked by leverage for freewill at `e93352e`)

The original top 5 foundation gaps from `c608419` have landed on `main`: remote MCP over HTTP with scoped
bearer tokens (`f6bd699`, `e966222`, `edc4e0d`), tickets + SLA + macros + CSAT (`ea3d8f5`), accounts + owners +
typed custom fields (`89da1f5`), Mission Control CRM views + bearer-token login + gzip (`65194b7`, `0cae434`),
and sales pipelines + weighted forecast + lead inbox (`a6a2031`). Remaining verified gaps, ranked by leverage:

1. **Help center + AI answer drafts under Four-Stops (`cl-b571`, Phase 7)** — Intercom, Zendesk, Plain, and
   HubSpot all bundle a knowledge base and AI resolution [S20][S25][S29][S5]. Deflection is the highest-leverage
   support cost lever, and freewill can ship it without per-outcome billing while keeping refund/billing intents
   human-gated.
2. **Rules-based lead scoring, round-robin owner routing, and forecast categories (`cl-6580`, Phase 8)** —
   Salesforce sets the reference [S12]. With pipelines and lead inbox live (`a6a2031`), scoring and routing turn
   raw leads into evenly assigned, prioritized work and add commit/best-case rollups to the forecast.
3. **CRM event subscriptions and signed outbound webhooks (`cl-f8a5`, Phase 9)** — Attio, Twenty, and n8n prove
   automation glue is table stakes [S9][S34][S38]. Emitting typed CRM events into loops + signed webhooks with
   retry, DLQ, and idempotent replay lets every app react to stage changes and SLA breaches.
4. **LTV-derived SLA tiers and live customer cards (Phase 4 remainder)** — Plain's tiers and live cards [S29]
   turn freewill's existing revenue/LTV data into automatic support prioritization and live app context.
5. **Custom objects (Phase 1 remainder) & OAuth 2.1 for remote MCP (Phase 2 remainder)** — Twenty and Attio
   offer custom objects [S34][S9]; hosted connectors expect OAuth 2.1 [S2][S13][S18].
6. **Customer requests linked to work-board tasks with summed LTV (Phase 10)** [S41].
7. **Product events per contact for behavioural segments (Phase 11)** [S42].
8. **Campaign holdouts + CUPED variance reduction (Phase 12)** [S46].
9. **Per-entity durable timers for SLA clocks and sequences (Phase 13)** [S40].
10. **Errors linked to customers/tickets, public status page + gated notices, and MCP decision tracing (Phases 14–16)** [S44][S47][S48].

### What freewill Already Does Better

- **Human lock enforced by the engine:** bulk or cold campaigns and queued content cannot send without
  approval (`crm_queue_campaign`, `crm_queue_content` set `money_gated`). Money actions are never
  auto-healed. None of the rival pages we read documents an equivalent hard lock; their AI agents are sold
  on autonomy (per outcome [S20], per resolution [S25]).
- **One binary, one SQLite file, PII in its own database:** compare Twenty's self-host, which needs
  Postgres, Redis, and at least 2 GB of RAM [S35][S36]. Every other direct rival is SaaS only in the
  sources we read.
- **No per-seat, per-outcome, or per-credit metering:** compare Intercom at $0.99 per outcome [S20],
  Zendesk at €1.50–€2.00 per extra resolution [S25], Salesforce MCP usage billed through Flex Credits [S13],
  and per-action billing [S40].
- **GDPR forget is one atomic call with a receipt that holds no PII:** compare HubSpot (up to 30 days, no
  bulk) [S7], Zendesk (two steps, blocked by open tickets) [S26], and Intercom (hard delete within up to
  90 days) [S23].
- **Identity resolution across consumer channels and payment providers:** WhatsApp, Instagram, Stripe, and
  Lastlink IDs resolve to one contact by index. No rival page we read shows this mix.
- **Customer data, revenue, experiments, and ops in one store:** feedback is ranked by voter LTV, campaigns
  check consent and suppression and have a spam circuit breaker, and sequential A/B with SRM is built in.
  A rival needs HubSpot plus PostHog or Statsig plus n8n to get the same.

## 4. 16-Phase Clean-Room Implementation Plan

Order is CRM-first and by dependency. Phases 1–3, 5, and 6 (plus CSAT from Phase 4) have landed on `main`
(`e93352e`); Phases 7, 8, and 9 are the active Start-Now slice (`cl-b571`, `cl-6580`, `cl-f8a5`). All phases
reuse `bloodkit` (`http`, `sqlite`, `mcp`, `otel_sink`) and existing freewill modules. `bloodui` and
`bloodflows` are named only where applicable; freewill remains a Layer-2 OSS repo that never imports higher layers.

### Phase 1: Twenty (`Direct`) — Data model: accounts, owners, typed custom fields, custom objects
- **Status:** Core landed in `89da1f5` (accounts, contact links, owners, and typed custom fields; full GDPR
  export/forget coverage in `1da5b00`, `708deee`, `48fcd9a`, `28440be`). Custom objects remain unbuilt.
- **Strategic Rationale:** every later phase filters on structured fields. Twenty proves that unlimited
  custom objects can be a baseline feature, not a premium tier [S34].
- **Capabilities to Harvest (80/20 Scope + Cuts):** accounts and owners (sibling WIP), plus
  `fw_field_defs(object, key, type, enum_values, required)` with validation on write for contact, account,
  deal, and ticket. Custom objects come from a declarative manifest. **Cuts:** no formula fields, no UI
  schema builder, no per-field permissions.
- **How We Out-Execute:** field definitions live in `crm.db` beside the data. MCP `tools/list` exposes each
  custom field in the JSON schema, so agents see them without a separate API.
- **Technical & UX Specification:** `src/crm_accounts.blood` (finish), a new `crm_fields.blood`, and
  `bloodkit.sqlite` migrations. MCP gains `crm_define_field`, `crm_upsert_record`, and `crm_list_records`.
- **Dependencies:** None.
- **Verification & Acceptance Criteria:** set a custom field over MCP, then a segment filter on it returns
  the right contacts. A bad type gets a 422. GDPR forget wipes the field values.

### Phase 2: HubSpot (`Direct`) — Remote MCP over HTTP with scoped tokens
- **Status:** Landed for static scoped bearer tokens in `f6bd699` (cl-11b2: `POST /mcp`, `fw_mcp_tokens`, audit
  log), `e966222` (cl-7c2e: account/sales/support scope mapping), `edc4e0d` (cl-1360: JSON-RPC id echo), and
  `cb26ed5` (cl-1671: explicit `project_id` on writes). OAuth 2.1 remains deferred.
- **Strategic Rationale:** this is the gap with the most leverage. Every hosted AI client expects a remote
  endpoint [S2][S21].
- **Capabilities to Harvest (80/20 Scope + Cuts):** a Streamable-HTTP `/mcp` route on the existing server,
  bearer tokens scoped per project (read or write), search with filter groups and pagination, and batch get
  by ID. **Cuts:** a full OAuth 2.1 authorization server comes later; start with static scoped tokens.
- **How We Out-Execute:** the same dispatcher (51 tools at `c608419`, 73 now) serves stdio and HTTP. Write tools still pass through
  the Four-Stops lock.
- **Technical & UX Specification:** `src/server_api.blood` route, `bloodkit.mcp`, and token table
  `fw_api_tokens(scope, project_id, hash)`.
- **Dependencies:** Phase 1.
- **Verification & Acceptance Criteria:** MCP Inspector lists tools over HTTPS. A read-scope token is
  refused on `crm_upsert_contact`. A money-gated tool returns `pending_approval`.

### Phase 3: Zendesk (`Direct`) — Tickets, priorities, SLA policies, macros
- **Status:** Landed in `ea3d8f5` (cl-5d61): tickets, priorities, SLA timers/policies, macros, CSAT, and
  Four-Stops money-gated ticket solve (GDPR export/forget coverage in `1da5b00`, `708deee`, `48fcd9a`, `28440be`).
- **Strategic Rationale:** this is the core help desk that consumer apps need. Zendesk sets the scope
  [S25].
- **Capabilities to Harvest (80/20 Scope + Cuts):** tickets (status, priority, assignee, contact, account,
  thread), SLA policies (first and next reply targets by priority), and macros as stored action bundles.
  `freewill.support.ingest` should create a ticket. **Cuts:** skills routing, multiple brands, side
  conversations.
- **How We Out-Execute:** a billing-category ticket automatically carries the money gate. Forget redacts
  tickets instead of blocking on them [S26].
- **Technical & UX Specification:** `src/crm_support.blood` (finish), with `fw_tickets`,
  `fw_sla_policies`, and `fw_macros`. SLA breaches raise Gen 3 findings.
- **Dependencies:** Phase 1.
- **Verification & Acceptance Criteria:** an inbound message on an open thread updates the ticket. An SLA
  breach shows up in Mission Control within one tick. Applying a macro is idempotent.

### Phase 4: Plain (`Direct`) — LTV tiers, customer cards, CSAT
- **Status:** Partial — CSAT (1–5 rating + summary) landed with Phase 3 (`ea3d8f5`). LTV-derived SLA tiers and
  live customer card fetches remain unbuilt.
- **Strategic Rationale:** Plain shows that support built API-first wins with technical teams [S29][S30].
  freewill already knows LTV.
- **Capabilities to Harvest (80/20 Scope + Cuts):** tiers derived from LTV bands that drive SLA targets.
  Customer cards fetch JSON from each app's admin endpoint with a timeout. A CSAT request on solve, checked
  for consent. **Cuts:** a Slack or Discord channel bridge.
- **How We Out-Execute:** tiers compute themselves from revenue events; nobody maintains them by hand.
- **Technical & UX Specification:** `fw_csat`, `fw_card_sources`. Card fetches use `bloodkit.http` with
  results cached for 15s.
- **Dependencies:** Phase 3.
- **Verification & Acceptance Criteria:** a paid customer above the threshold gets the tighter SLA. A
  suppressed address gets no CSAT request.

### Phase 5: Pipedrive (`Direct`) — Deals, stages, probability, forecast view, leads
- **Status:** Landed in `a6a2031` (cl-d2d3): pipelines, stages with win probability, deals, stage history,
  win/loss/reopen, revenue reconciliation, lead inbox + convert, and weighted forecast by owner and close month.
- **Strategic Rationale:** the pipeline is the core sales object. Pipedrive's forecast view is the bar for
  simplicity [S15][S16].
- **Capabilities to Harvest (80/20 Scope + Cuts):** deals and stages with probability (a deal value
  overrides its stage), won/lost with a reason, a forecast grouped by expected close month, and a lead that
  converts to a deal. **Cuts:** products and line items, quotes.
- **How We Out-Execute:** a "won" deal is reconciled with Stripe/Lastlink revenue events, so forecast and
  cash can be compared.
- **Technical & UX Specification:** `src/crm_sales.blood` (finish), with `fw_deals`, `fw_stages`, and the
  `/api/crm/deals/forecast` route.
- **Dependencies:** Phase 1.
- **Verification & Acceptance Criteria:** the forecast totals match the sum of weighted open deals plus won
  deals for the month, and the won total matches recorded revenue.

### Phase 6: Attio (`Direct`) — CRM record views in Mission Control
- **Status:** Landed in `65194b7` (cl-5dd4: Contacts, Accounts, Deal Pipeline kanban, Ticket Queue; lazy-loaded
  `web/crm.js` + `web/crm.css`) and `0cae434` (cl-7b49: bearer-token login + gzipped static assets, 35,980 B
  total / 20.4 KB first load).
- **Strategic Rationale:** the UI has 0 CRM screens. Attio's views and weighted pipeline show what
  operators expect [S10][S11].
- **Capabilities to Harvest (80/20 Scope + Cuts):** a contact or account record page (fields, timeline,
  tickets, deals, revenue), a deals kanban, and a ticket queue. **Cuts:** drag-to-edit tables, saved views
  per user.
- **How We Out-Execute:** each pending approval shows the customer it affects inline. Zero CDN, works
  offline.
- **Technical & UX Specification:** `web/app.js` and embedded assets (`src/web_assets_*.blood`), reusing
  `/api/crm/*` only.
- **Dependencies:** Phases 1, 3, 5.
- **Verification & Acceptance Criteria:** the asset-parity test passes. A record page loads in under 200ms
  on 10k contacts. The layout works on mobile.

### Phase 7: Intercom (`Direct`) — Help center + AI answer drafts under Four-Stops
- **Status:** Queued / Start-Now #1 (`cl-b571`) — markdown Help Center (`/help`, `/api/crm/kb`) + Four-Stops-gated AI answer drafts.
- **Strategic Rationale:** deflection is the biggest cost lever in support. Intercom, Zendesk, and Plain
  all bundle it [S20][S25][S29].
- **Capabilities to Harvest (80/20 Scope + Cuts):** markdown articles served by the binary, AI drafts that
  land in the Decisions feed, and auto-send only for intents the founder approved. **Cuts:** a chat widget,
  multilingual content in v1.
- **How We Out-Execute:** no per-outcome bill. Each auto-send is traceable through decision lineage.
- **Technical & UX Specification:** `fw_articles`, Gen 3 small-AI tier for drafting, and
  `propose_decision` for review.
- **Dependencies:** Phases 3, 4.
- **Verification & Acceptance Criteria:** a refund-intent draft can never auto-send. The deflection rate
  appears in pulse.

### Phase 8: Salesforce (`Direct`) — Lead routing, scoring, forecast categories
- **Status:** Queued / Start-Now #2 (`cl-6580`) — rules-based lead scoring, round-robin owner routing, and deal forecast categories.
- **Strategic Rationale:** Salesforce sets the reference for these mechanics [S12]. A small team needs
  only the core.
- **Capabilities to Harvest (80/20 Scope + Cuts):** round-robin assignment, a rules-based score (fields
  plus attribution), and commit/best-case categories rolled up by owner. **Cuts:** territory management,
  predictive AI forecasting.
- **How We Out-Execute:** scoring rules can be A/B tested with the existing experiments engine.
- **Technical & UX Specification:** a loop step `assign_lead` and `fw_score_rules`.
- **Dependencies:** Phase 5.
- **Verification & Acceptance Criteria:** 100 leads spread evenly across 4 owners, ±1.

### Phase 9: n8n (`Indirect`) — CRM events + outbound webhooks
- **Status:** Queued / Start-Now #3 (`cl-f8a5`) — CRM event subscriptions and signed outbound webhooks with retry, DLQ, and idempotent replay.
- **Strategic Rationale:** automation glue is why founders add n8n [S38]. Attio and Twenty include
  webhooks [S9][S34].
- **Capabilities to Harvest (80/20 Scope + Cuts):** typed events (`contact.stage_changed`,
  `deal.won`, `ticket.sla_breached`) that can trigger loops, plus signed outbound webhooks with retries and
  a DLQ. **Cuts:** a visual builder, a connector catalog.
- **How We Out-Execute:** this reuses the existing retry and DLQ machinery. PII is redacted from payloads
  by default.
- **Technical & UX Specification:** `fw_event_subscriptions`, with emits in `crm_*` writes.
- **Dependencies:** Phases 1, 3, 5.
- **Verification & Acceptance Criteria:** a delivery that failed and was replayed arrives exactly once at
  the receiver (idempotency key).

### Phase 10: Linear (`Indirect`) — Customer requests linked to board tasks
- **Status:** Not started.
- **Strategic Rationale:** Linear links customer requests to engineering work [S41].
- **Capabilities to Harvest (80/20 Scope + Cuts):** link tickets or feedback to tasks, show summed LTV on
  the task, and notify linked customers when a task is done (gated). **Cuts:** Linear sync.
- **How We Out-Execute:** prioritization weighted by LTV already exists (`top_feedback_by_ltv`).
- **Technical & UX Specification:** `fw_task_customer_links`.
- **Dependencies:** Phase 3.
- **Verification & Acceptance Criteria:** closing a task queues one approval-gated notice per linked
  contact.

### Phase 11: PostHog (`Indirect`) — Product events per contact for behavioural segments
- **Status:** Not started.
- **Strategic Rationale:** segments get much sharper with "did X recently" [S42].
- **Capabilities to Harvest (80/20 Scope + Cuts):** OTel events carrying an identity resolve to a contact,
  and segments can filter on event recency and count. **Cuts:** replay, funnels UI.
- **How We Out-Execute:** this runs on the existing OTel ingest, keeping PII in `crm.db` and only a hashed
  contact ID in `ops.db`.
- **Technical & UX Specification:** `fw_contact_events` rollup table and a segment filter extension.
- **Dependencies:** Phase 1.
- **Verification & Acceptance Criteria:** a segment for "active 7d" matches a fixture count.

### Phase 12: Statsig (`Indirect`) — Campaign holdouts + CUPED
- **Status:** Not started.
- **Strategic Rationale:** to prove a campaign caused revenue, you need a holdout [S46].
- **Capabilities to Harvest (80/20 Scope + Cuts):** a campaign holdout arm bucketed by contact, the outcome
  taken from revenue events, and CUPED using LTV before the campaign. **Cuts:** warehouse-native mode.
- **How We Out-Execute:** the same sequential stopping and SRM checks already in `experiments.blood`.
- **Technical & UX Specification:** `experiment_create` with `surface=crm_campaign`.
- **Dependencies:** Phase 11.
- **Verification & Acceptance Criteria:** on synthetic data, the variance with CUPED is lower than
  without.

### Phase 13: Temporal (`Indirect`) — Per-entity durable timers
- **Status:** Not started.
- **Strategic Rationale:** SLA clocks, sequences, and follow-ups need timers that survive restarts [S40].
- **Capabilities to Harvest (80/20 Scope + Cuts):** `fw_timers` (entity, fire_at, cancel_on signal) driven
  by loop ticks. **Cuts:** workflow versioning, replay semantics.
- **How We Out-Execute:** no cluster; it is a single table.
- **Technical & UX Specification:** `loops.blood` tick extension.
- **Dependencies:** Phase 9.
- **Verification & Acceptance Criteria:** a kill -9 mid-wait still fires once after restart.

### Phase 14: Sentry (`Indirect`) — Errors linked to customers and tickets
- **Status:** Not started.
- **Strategic Rationale:** support replies get better with context like "this user hit error X" [S44].
- **Capabilities to Harvest (80/20 Scope + Cuts):** link error fingerprints to contacts by hashed identity,
  and show them in the ticket view. **Cuts:** source maps, AI fixes.
- **How We Out-Execute:** the same binary holds both the error and the customer.
- **Technical & UX Specification:** a join over `fw_otel_errors` and the identity hash.
- **Dependencies:** Phases 3, 11.
- **Verification & Acceptance Criteria:** a ticket shows the errors from the last 24h for its contact.

### Phase 15: BetterStack (`Indirect`) — Status page + gated incident notices
- **Status:** Not started.
- **Strategic Rationale:** a public status page cuts duplicate tickets during incidents [S47].
- **Capabilities to Harvest (80/20 Scope + Cuts):** a read-only status page from `fw_health_incidents`, and
  an incident notice drafted to the affected segment, gated by Four-Stops. **Cuts:** phone or SMS paging.
- **How We Out-Execute:** health, CRM segments, and the approval lock already share one store.
- **Technical & UX Specification:** a `/status` route in the embedded UI.
- **Dependencies:** Phase 7.
- **Verification & Acceptance Criteria:** an incident opens the status page within one tick, and no notice
  sends without approval.

### Phase 16: CrewAI (`Indirect`) — MCP tool-call tracing tied to decisions
- **Status:** Not started.
- **Strategic Rationale:** agent actions need an audit trail. CrewAI ships tracing with OTel [S48].
- **Capabilities to Harvest (80/20 Scope + Cuts):** a span for every MCP `tools/call` (tool, project,
  latency, gate), with spans linked to the Decision that caused them. **Cuts:** an agent runtime.
- **How We Out-Execute:** traces land in the existing OTel store, which needs no extra vendor.
- **Technical & UX Specification:** `mcp_dispatch.blood` wrapper and `bloodkit.otel_sink`.
- **Dependencies:** Phase 2.
- **Verification & Acceptance Criteria:** the lineage view for a decision lists its tool-call spans.

## 5. Executive Summary & Start-Now Slice

At `e93352e`, freewill already leads on an engine-enforced human safety lock (Four-Stops), a single-binary
self-host with strict `crm.db` / `freewill.db` PII isolation, atomic 21-section GDPR erasure with linked
revenue anonymization, and unified customer/revenue/experiment/ops storage — and has now closed the visible
CRM foundation gaps (accounts + custom fields, pipelines + weighted forecast, tickets + SLA + macros + CSAT,
Mission Control CRM views with bearer auth + gzip, and bearer-token remote MCP). The next highest-leverage
wave adds self-serve deflection, sales routing/scoring, and event/webhook extensibility (Phases 7–9).

### Phased Roadmap Table
| Phase | Competitor | Type | Core Harvest | Effort | Impact | Dependencies | Status (`e93352e`) |
|---|---|---|---|---|---|---|---|
| Phase 1 | Twenty | Direct | Accounts, owners, typed custom fields, custom objects | M | High | None | Core landed (`89da1f5`); custom objects open |
| Phase 2 | HubSpot | Direct | Remote MCP over HTTP + scoped tokens | S | High | 1 | Landed (`f6bd699`, `e966222`, `edc4e0d`); OAuth deferred |
| Phase 3 | Zendesk | Direct | Tickets, SLA policies, macros | M | High | 1 | Landed (`ea3d8f5`) |
| Phase 4 | Plain | Direct | LTV tiers, customer cards, CSAT | S | High | 3 | Partial (CSAT landed `ea3d8f5`; tiers/cards open) |
| Phase 5 | Pipedrive | Direct | Deals, stages, forecast, leads | M | High | 1 | Landed (`a6a2031`) |
| Phase 6 | Attio | Direct | CRM record views in Mission Control | M | High | 1, 3, 5 | Landed (`65194b7`, `0cae434`) |
| Phase 7 | Intercom | Direct | Help center + gated AI drafts | M | High | 3, 4 | **Start-Now #1 (`cl-b571`)** |
| Phase 8 | Salesforce | Direct | Lead routing, scoring, forecast categories | S | Med | 5 | **Start-Now #2 (`cl-6580`)** |
| Phase 9 | n8n | Indirect | CRM events + outbound webhooks | M | High | 1, 3, 5 | **Start-Now #3 (`cl-f8a5`)** |
| Phase 10 | Linear | Indirect | Customer requests linked to tasks | S | Med | 3 | Not started |
| Phase 11 | PostHog | Indirect | Product events per contact | M | Med | 1 | Not started |
| Phase 12 | Statsig | Indirect | Campaign holdouts + CUPED | S | Med | 11 | Not started |
| Phase 13 | Temporal | Indirect | Per-entity durable timers | S | Med | 9 | Not started |
| Phase 14 | Sentry | Indirect | Errors linked to customers/tickets | S | Med | 3, 11 | Not started |
| Phase 15 | BetterStack | Indirect | Status page + gated incident notices | S | Med | 7 | Not started |
| Phase 16 | CrewAI | Indirect | MCP tool-call tracing per decision | S | Med | 2 | Not started |

### Top 3 Start-Now Slice
1. **Phase 7 (Intercom):** Markdown Help Center (`/help`, `/api/crm/kb`) + Four-Stops-gated AI answer drafts (`cl-b571`).
2. **Phase 8 (Salesforce):** Rules-based lead scoring, round-robin owner routing, and deal forecast categories (`cl-6580`).
3. **Phase 9 (n8n):** CRM event subscriptions and signed outbound webhooks with retry, DLQ, and idempotent replay (`cl-f8a5`).

### Assumptions & Unverified
- **Rival vendor pages last verified 2026-12-28:** all competitor pricing, feature, and license citations (`[S1]`–`[S50]`) were verified on 2026-12-28 and were **not re-fetched** during the 2026-12-29 freewill baseline refresh (`e93352e`).
- **Pipedrive pricing:** the pricing page [S19] returned HTTP 403 to our fetch. Per-seat prices (search snippets
  suggested about $14/$39/$59/$79) are **unverified** and left out of the matrix.
- **Zendesk prices** come from the geo-redirected French page in EUR (Team €55, Professional €115 per agent
  per month, annual) [S25]. USD prices are **unverified**. A first-party general-purpose Zendesk MCP server
  is **unverified**: only a secondary source [S28] describes a help-center-only server.
- **Intercom Essential** shows a $29 list price with a $19 new-customer price [S20]. Whether the promo still
  runs is **unverified**.
- **HubSpot:** Starter shows a $20 list and a $7 limited-time price. Professional and Enterprise
  per-seat figures ($90/$100, $150) appear on hub pages [S3][S5], but the tier mapping for forecasting,
  SLAs, CSAT, and knowledge base could not be read reliably from the extracted page text (**unverified per
  tier**).
- **Salesforce:** edition names and prices ($25–$550 per user per month) come from the current pricing page
  [S12]. Its feature checkmarks did not survive extraction, so per-edition feature availability is
  **unverified**. Custom objects are not stated there.
- **Attio, Plain, and Twenty:** whether their MCP servers are remote with OAuth (Attio, Plain) is
  **unverified**. Twenty's remote MCP with OAuth is stated for cloud workspaces [S34].
- **n8n** Community Edition being free is not stated on the pricing page [S38] (**unverified**). MCP
  support was not checked.
- **Statsig:** SRM checks are not on the pricing page (**unverified**). Ownership changes were not checked.
- **Every rival cell marked `—`** means "not confirmed in the sources read", not "proven absent".
- **freewill facts** are verified from the repo at `e93352e` (2026-12-29), including `docs/ARCHITECTURE.md`,
  `docs/MCP-REFERENCE.md`, `docs/principles.md`, `docs/goals.md`, and `docs/audit/2026-12-29.md` (179 test
  declarations in `src/*_tests.blood` at `e93352e`; 175 in the `cb26ed5` G-08 audit snapshot, +4 in `28440be`).
  No freewill binary was rebuilt during this docs-only refresh; runtime figures cited (`20.4 KB` gzip first
  load, `35,980 B` total gzipped UI) come from `0cae434` and `docs/audit/2026-12-29.md`.
- Effort (S/M) and Impact ratings are judgment calls, not measurements.

## Sources

All accessed 2026-12-28 (not re-fetched on 2026-12-29).

- [S1] HubSpot CRM pricing — https://www.hubspot.com/pricing/crm
- [S2] HubSpot remote MCP server docs — https://developers.hubspot.com/docs/apps/developer-platform/build-apps/integrate-with-the-remote-hubspot-mcp-server ; GA changelog — https://developers.hubspot.com/changelog/remote-hubspot-mcp-server-is-now-generally-available
- [S3] HubSpot Sales Hub pricing — https://www.hubspot.com/pricing/sales/enterprise
- [S4] HubSpot Marketing Hub pricing — https://www.hubspot.com/pricing/marketing/enterprise
- [S5] HubSpot Service Hub pricing — https://www.hubspot.com/pricing/service/enterprise
- [S6] HubSpot data model (custom objects require Enterprise) — https://knowledge.hubspot.com/data-management/manage-your-data-model
- [S7] HubSpot permanent delete — https://knowledge.hubspot.com/privacy-and-consent/how-do-i-perform-a-gdpr-delete-in-hubspot
- [S8] HubSpot payments association — https://knowledge.hubspot.com/payments/manually-associate-payments-with-other-records
- [S9] Attio pricing — https://attio.com/pricing
- [S10] Attio multiple pipelines — https://attio.com/help/reference/how-to-guides/creating-multiple-pipelines
- [S11] Attio weighted pipeline — https://attio.com/help/reference/how-to-guides/setting-up-a-weighted-pipeline
- [S12] Salesforce Sales Cloud pricing — https://www.salesforce.com/sales/pricing/
- [S13] Salesforce hosted MCP servers guide — https://developer.salesforce.com/docs/platform/hosted-mcp-servers/guide/hosted-mcp-servers-overview.html
- [S14] Salesforce hosted MCP GA (Apr 2026) — https://developer.salesforce.com/blogs/2026/04/salesforce-hosted-mcp-servers-are-now-generally-available
- [S15] Pipedrive forecast view — https://support.pipedrive.com/en/article/the-forecast-view-revenue-projection
- [S16] Pipedrive revenue forecast report — https://support.pipedrive.com/en/article/insights-reports-revenue-forecast
- [S17] Pipedrive Leads Inbox / custom fields — https://support.pipedrive.com/en/article/leads-inbox ; https://support.pipedrive.com/en/article/custom-fields
- [S18] Pipedrive native MCP server launch — https://www.pipedrive.com/en/newsroom/pipedrive-launches-native-mcp-server-bringing-crm-workflows-directly-into-ai-assistants
- [S19] Pipedrive pricing (HTTP 403, not readable) — https://www.pipedrive.com/en/pricing
- [S20] Intercom pricing — https://www.intercom.com/pricing
- [S21] Intercom MCP guide — https://developers.intercom.com/docs/guides/mcp
- [S22] Intercom CSAT / conversation ratings — https://www.intercom.com/help/en/articles/7872853-measure-customer-satisfaction-with-conversation-ratings ; https://www.intercom.com/help/en/articles/11799242-configuring-and-sending-a-csat-survey-when-a-conversation-is-closed
- [S23] Intercom permanent user delete API — https://developers.intercom.com/docs/references/1.0/rest-api/users/delete-users
- [S24] Intercom Proactive Support Plus add-on — https://www.intercom.com/help/en/articles/9061648-proactive-support-plus-add-on
- [S25] Zendesk Suite pricing (FR geo-redirect, EUR) — https://www.zendesk.fr/pricing/
- [S26] Zendesk deleting end users — https://support.zendesk.com/hc/en-us/articles/4408821737498-Deleting-end-users ; audit log PII — https://support.zendesk.com/hc/en-us/articles/4418433154074-Removing-personally-identifiable-information-from-the-audit-log
- [S27] Zendesk Users API — https://developer.zendesk.com/api-reference/ticketing/users/users/
- [S28] Secondary source on Zendesk MCP status (unverified) — https://tldv.io/blog/zendesk-mcp/
- [S29] Plain pricing — https://www.plain.com/pricing
- [S30] Plain GraphQL introduction — https://www.plain.com/docs/graphql/introduction
- [S31] Plain threads import / tenants — https://www.plain.com/docs/graphql/threads/import ; https://www.plain.com/docs/api-reference/graphql/tenants
- [S32] Plain thread creation — https://www.plain.com/docs/graphql/threads/create
- [S33] Twenty LICENSE (AGPLv3 + enterprise files + MIT packages) — https://github.com/twentyhq/twenty/blob/main/LICENSE
- [S34] Twenty pricing — https://twenty.com/pricing
- [S35] Twenty self-host with Docker Compose — https://docs.twenty.com/developers/self-host/capabilities/docker-compose
- [S36] Twenty GitHub README (stack, SDK) — https://github.com/twentyhq/twenty
- [S38] n8n pricing — https://n8n.io/pricing/
- [S39] n8n LICENSE — https://github.com/n8n-io/n8n/blob/master/LICENSE.md
- [S40] Temporal pricing — https://temporal.io/pricing
- [S41] Linear pricing — https://linear.app/pricing
- [S42] PostHog pricing — https://posthog.com/pricing
- [S43] PostHog LICENSE — https://github.com/PostHog/posthog/blob/master/LICENSE
- [S44] Sentry pricing — https://sentry.io/pricing/
- [S45] Sentry LICENSE (FSL-1.1-Apache-2.0) — https://github.com/getsentry/sentry/blob/master/LICENSE.md
- [S46] Statsig pricing — https://www.statsig.com/pricing
- [S47] BetterStack pricing — https://betterstack.com/pricing
- [S48] CrewAI pricing — https://www.crewai.com/pricing
- [S49] CrewAI repo (MIT) — https://github.com/crewAIInc/crewAI
- [S50] Temporal repo (MIT) — https://github.com/temporalio/temporal

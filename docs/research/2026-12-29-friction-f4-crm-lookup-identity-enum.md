# Research: Friction F4 — crm_lookup_contact schema omits identity kind enum and fails with empty error

_Opened 2026-12-29. Phase 1b live-use friction #4 (from `docs/audit/2026-12-28.md`), carded as `cl-5dff`._

## Ask

Why does a fresh agent calling `freewill.crm_lookup_contact` with `{"project_id":"demo","email":"t@example.com"}` get an unhelpful `"unsupported identity kind: "` error?

## Principles and goals touched

- `C-04` (prove it like a customer would)
- `G-04` (MCP agent surface ergonomics)

## Hypothesis

`freewill.crm_lookup_contact`'s MCP JSON Schema omits an `enum` on `kind` (and does not accept shorthand `email`/`phone` or clearly require `kind`+`value`), and `crm_validate_identity_kind` in `src/crm_store.blood` prints `"unsupported identity kind: ${raw}"` without listing the allowed values.

## Prediction

Inspecting `src/crm_api.blood` and `src/crm_store.blood` will confirm: (1) `kind` in the tool schema is bare `{"type":"string"}` with no `enum`, (2) omitted `kind` defaults to `""`, and (3) `crm_store.blood:110` returns `"unsupported identity kind: "` with no valid-kind list or fix hint.

## Method

Inspect the tool schema and handler in `src/crm_api.blood:326,350-360` and the validator in `src/crm_store.blood:100-112`.

## Evidence

```text
$ sed -n '326p' src/crm_api.blood
    add_mcp_tool(mut tools, "freewill.crm_lookup_contact", "Resolve a customer contact by id or O(1) indexed identity (email/phone/whatsapp/ig/stripe/lastlink)", r#"{"type":"object","properties":{"project_id":{"type":"string"},"contact_id":{"type":"string"},"kind":{"type":"string"},"value":{"type":"string"}},"required":["project_id"]}"#, false)

$ sed -n '350,360p' src/crm_api.blood
    if name == "freewill.crm_lookup_contact" {
        return .Some(try {
            let cid = d_str2(args, "contact_id", "id", "")
            if !cid.trim().is_empty() {
                (true, std.json.encode(get_contact(mut crm_db, proj, cid)?))
            } else {
                match resolve_contact_by_identity(mut crm_db, proj, d_str(args, "kind", ""), d_str(args, "value", ""))? {
                    .Some(ct) => (true, std.json.encode(ct))
                    .None => (false, "contact not found")
                }
            }

$ sed -n '107,111p' src/crm_store.blood
    if k == "ig" || k == "ig_handle" || k == "instagram" { return "ig" }
    if k == "stripe" || k == "stripe_customer_id" { return "stripe" }
    if k == "lastlink" || k == "lastlink_customer_id" { return "lastlink" }
    fail crm_err("unsupported identity kind: ${raw}")
}
```

## Verdict

VERIFIED — When an agent passes `{"project_id":"demo","email":"t@example.com"}` (a natural guess given no `enum` in the schema), `d_str(args, "kind", "")` passes `""`, and `crm_store.blood:110` returns `"unsupported identity kind: "` without naming the valid kinds (`email`, `phone`, `whatsapp`, `ig`, `stripe`, `lastlink`) or telling the caller to pass `contact_id` or `kind`+`value`.

## Decision

Do it — tracked by open P2 bug `cl-5dff`: add `"enum":["email","phone","whatsapp","ig","stripe","lastlink"]` to `crm_lookup_contact`'s `kind` schema and upgrade CRM validation errors to `what failed / why / exact fix`.

## Lesson encoded

none — once `cl-5dff` lands, consider a schema-lint check ensuring all enum-validated MCP fields declare `"enum"` in `tools/list`.

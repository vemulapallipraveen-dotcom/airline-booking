# Architecture Plan: Economy Ticket Fee (DEM-1)

> **Status**: Draft | **Created**: 2026-08-07 | **Author**: Architect Agent

> **Process note**: The expected pipeline inputs `docs/DEM-1/requirements.md` and `context.md` (context-curator output) do not exist anywhere in this repo or its git history — confirmed by searching all directories (excluding `node_modules`/`.git`), `.orbit/`, `.contracts/`, and all branches. Two clarifying questions went unanswered in a way that resolved the path. Per instructions to fail loudly rather than silently improvise, this is flagged explicitly: this plan substitutes (a) the BA user stories produced earlier in this session as the requirements source, and (b) direct inspection of `server.js`, `server.test.js`, `package.json`, and `README.md` as the context briefing, since no curated `context.md` was available. **This should be reconciled with the real requirements/context docs once located.**

## Overview

`airline-booking` (pod BOO) is a pure fare-policy **snapshot store**: `POST /bookings` persists exactly the fare fields a caller supplies (`amount`, `currency`, `refundable`, `cancellationFee`) and never recomputes or re-derives them — the code comment is explicit that it "never calls back to Shopping to re-derive it." This plan adds a new snapshot field, `economyFee`, following the exact same pattern as the existing `cancellationFee`: an optional, caller-supplied, non-negative number that is validated, stored, echoed on retrieval, and folded into `totalAmount`. No cabin-class concept, fee-computation logic, or fee-exclusion-on-refund logic is added to this service — those decisions belong to whichever upstream service (Shopping/SHO) decides a ticket is "economy" and what the fee should be, and whichever service (Payment/PAY) computes the refund amount on cancellation.

## Surfaces Touched

- **`server.js`** — the entire service; adds one field to `POST /bookings` validation, the booking record shape, and the `totalAmount` derivation.
- **`server.test.js`** — new tests mirroring the existing `cancellationFee` test coverage.
- **`.contracts/booking-bookings/bookings.openapi.yaml`** — referenced by a code comment as the pinned contract for this service, but `.contracts/_pin.json` currently has an empty `pins: []` and no such file exists in this repo. Flagged as a risk (see below) rather than touched directly.

No changes to routing, auth, persistence backend (in-memory `Map`), or the cancel endpoint's control flow.

## Conventions Followed

- **Fare-policy snapshot, taken once at creation, never re-derived** (`server.js:107-108` comment) — `economyFee` is accepted and stored exactly like `amount`/`cancellationFee`, with zero recomputation logic anywhere in the service.
- **Flat validation functions colocated with the route handler** (`isNonEmptyString`, `isNonNegativeNumber`, `isValidRefund` in `server.js:24-48`) — no new module or layer introduced; the new field's validation follows the same inline `if (x !== undefined && !isNonNegativeNumber(x))` shape used for `amount` and `cancellationFee` (`server.js:81-92`).
- **Optional field, default-to-safe-value pattern** — `refundable` defaults to `false`, `cancellationFee` defaults to `0` (`server.js:112-113`); `economyFee` follows suit, defaulting to `0`.
- **Idempotent cancel replays the stored data, ignores the request body on repeat calls** (`server.js:140-149`) — unaffected by this change; no new logic added to the cancel path.
- **Test style**: one `it()` per validation rule and per derived-field behavior, using the `createBooking(overrides)` helper (`server.test.js:8-17`).

## Engineering Discipline

**SOLID checks (applied pragmatically):**
- **SRP**: No new module is introduced. The single responsibility of `server.js` — "accept and echo back a fare-policy snapshot" — is unchanged; `economyFee` is one more field in that same snapshot, not a new concern.
- **OCP**: Not applicable as a design lever here — there is no variant *behavior* to extend (no strategy differs per fee type), only one more data field to persist. Introducing a `Strategy` or `fees[]` polymorphic collection for a single scalar field would be speculative (see Alternatives).
- **DIP**: N/A — this service has no business logic that depends on external collaborators (db, http, clock) beyond `Date.now()`-equivalent (`new Date().toISOString()`), which is already used unabstracted elsewhere in the file; introducing a clock abstraction for this slice would be inconsistent with the existing code and out of scope.
- **LSP / ISP**: N/A — no interfaces or class hierarchies exist in this codebase.

**Axes of change:** The only axis this feature touches is "which fare-policy fields exist on a booking" — and the codebase already has a proven seam for that: add a field, validate it, default it, echo it. There is no cabin-class axis in this service (no per-passenger cabin field exists today), so this plan does not introduce one; that axis belongs to Shopping/SHO, which decides fee eligibility before calling `POST /bookings`.

**Design patterns applied:** None. This is straight-line code, matching the existing straight-line style of the other fare-snapshot fields. Introducing a pattern (Strategy, Repository, etc.) for one additional scalar field would be ceremony without a second axis of change to justify it.

## Prior Decisions Consulted

| Decision (found in code/tests) | Verdict |
|---|---|
| "Fare-policy snapshot... never calls back to Shopping to re-derive it" (`server.js:107-108`) | **respects** — `economyFee` follows the same never-recompute rule |
| `cancellationFee` stored at creation but never referenced during cancel (no refund-math in `server.js`) | **respects** — confirms refund computation is entirely out of scope for this service; `economyFee` gets the same treatment |
| Idempotent cancel replay ignores request body on repeat (`server.js:140-149`, tested `server.test.js:239-252`) | **respects** — unchanged by this feature |
| `amount` omitted ⇒ `totalAmount` stays `null` (tested `server.test.js:47-55`) | **informs** — drives the new validation rule that `economyFee` requires `amount` to be present (see Alternatives) |
| Explicit `0` treated as distinct from omitted (tested `server.test.js:67-72`) | **respects** — `economyFee: 0` (explicit) and `economyFee` omitted (defaults to `0`) both behave identically in `totalAmount` math, consistent with how `amount: 0` already works |
| Earlier BA requirements (this session) — Story 3 assumed BOO computes refund exclusion of the fee | **supersedes** — code inspection shows BOO never computes refunds at all (caller supplies the full `refund` object); Story 3's acceptance criteria are reframed below under Risks, since enforcement of "fee is non-refundable" is a Payment/PAY-side concern, not BOO's |

## Alternatives Considered

| Decision | Chosen | Rejected alternative(s) | Why |
|----------|--------|--------------------------|-----|
| Field shape for the fee | Single scalar `economyFee: number`, mirroring `cancellationFee` | Generic `fees: [{type, amount}]` array | No second fee type exists today (YAGNI); a polymorphic array is speculative abstraction with no current second user, and every existing fare field in this schema is a flat scalar — consistency wins |
| Where the fee is computed | Caller-supplied at booking creation (Shopping/SHO decides eligibility + amount, BOO just stores it) | Compute/validate "is this economy" inside BOO | BOO has no cabin-class field and the codebase explicitly refuses to re-derive fare data; adding cabin-class business logic here would violate the established "snapshot, not source of truth" boundary |
| Fee scaling | Per-passenger, multiplied into `totalAmount` like `amount` (`(amount + economyFee) * passengerCount`) | Flat one-time fee per booking regardless of passenger count | The request is "fees for all economy flight **ticket**s" (per ticket, i.e. per passenger); `amount` already scales per-passenger, so `economyFee` scaling the same way keeps `totalAmount` math consistent and avoids a special case |
| Validation when `economyFee` is set without `amount` | Reject with 400 (`economyFee` requires `amount` to be present) | Silently store `economyFee` and leave `totalAmount` `null` | "Fail loudly" — a fee with no fare to attach it to produces a silently misleading `GET` response (fee stored, but invisible in the total); rejecting up front is explicit and cheap |
| Refund exclusion of the fee on cancellation | Not enforced in BOO — the `refund` object is fully caller-supplied, as it already is for `cancellationFee` | Add logic in the cancel handler to subtract `economyFee` from any submitted refund amount | BOO has zero refund-computation logic today for any fare field, including `cancellationFee`; adding it for just this one field would be inconsistent and would require BOO to make a business-policy call (is the fee refundable?) that this service has never made for any other field |
| Module structure | Keep inline in `server.js`, same as every other field | Extract a `validateBooking()` / service module | The file is 175 lines with no existing layer separation; extracting a module for one field is disproportionate and inconsistent with current shape |

## Components

### `server.js` — `POST /bookings` handler
- **Location**: `server.js:53-122`
- **Responsibility**: Validate and persist the fare-policy snapshot for a new booking, unchanged in scope — now including `economyFee`.
- **Approach**:
  1. Destructure `economyFee` from the request body alongside the existing fields (`server.js:55`).
  2. Validate: `if (economyFee !== undefined && !isNonNegativeNumber(economyFee)) → 400 'economyFee must be a non-negative number'`, placed next to the `cancellationFee` check (`server.js:90-92`).
  3. New cross-field validation: `if (economyFee !== undefined && amount === undefined) → 400 'economyFee requires amount to be present'`.
  4. Store `economyFee: economyFee !== undefined ? economyFee : 0` on the booking record, next to `cancellationFee` (`server.js:113`).
  5. Update `totalAmount` derivation: `bookingAmount !== null ? (bookingAmount + (economyFee !== undefined ? economyFee : 0)) * passengerCount : null`.
- **Dependencies**: `isNonNegativeNumber` (existing helper, reused as-is).

### `server.js` — `GET /bookings/:pnr` handler
- **Location**: `server.js:125-131`
- **Responsibility**: Unchanged — returns the full stored booking object, which now includes `economyFee` automatically since it serializes the whole record.
- **Approach**: No code change required; itemized-fee visibility (BA Story 2) is satisfied for free by the existing pass-through response shape.

### `server.js` — `POST /bookings/:pnr/cancel` handler
- **Location**: `server.js:134-168`
- **Responsibility**: Unchanged. Cancellation and refund persistence are not touched by this feature.
- **Approach**: No code change. The refund-exclusion question from the original BA Story 3 is explicitly out of scope for this service (see Risks & Mitigations and Prior Decisions).

## Data Model

In `server.js`, the booking record literal (`server.js:97-118`) gains one field:

```js
economyFee: economyFee !== undefined ? economyFee : 0,
```

placed directly after `cancellationFee`. `totalAmount` derivation changes from:

```js
totalAmount: bookingAmount !== null ? bookingAmount * passengerCount : null,
```

to:

```js
totalAmount: bookingAmount !== null
  ? (bookingAmount + (economyFee !== undefined ? economyFee : 0)) * passengerCount
  : null,
```

No new files, no schema migration (in-memory store, no persistence layer to migrate).

## Interfaces & Contracts

`POST /bookings` request body — new optional field:
```
economyFee?: number   // non-negative; requires `amount` to also be present
```

`POST /bookings` and `GET /bookings/:pnr` response — booking object gains:
```
economyFee: number    // defaults to 0 when omitted at creation
totalAmount: number | null   // now includes economyFee when amount is present
```

Backwards compatibility: fully additive. Existing callers that never send `economyFee` see `economyFee: 0` and unchanged `totalAmount` math (adding `0` is a no-op). No breaking change to any existing field or status code beyond the two new 400 validation cases.

**Contract file caveat**: `server.js:3` references a pinned OpenAPI contract at `.contracts/booking-bookings/bookings.openapi.yaml`, but that file does not exist in this repo and `.contracts/_pin.json` shows `pins: []`. This plan cannot update a contract file that isn't present — flagged under Risks.

## Implementation Sequence

1. Add `economyFee` destructuring + non-negative validation + the-fee-requires-amount validation to `POST /bookings` in `server.js` — this is the foundational input-handling change everything else depends on.
2. Add `economyFee` to the stored booking record with its `0` default — depends on step 1's validation passing.
3. Update `totalAmount` derivation to fold in `economyFee` — depends on step 2 (the field must exist on the record).
4. Add tests to `server.test.js`: valid non-negative fee stored and reflected in `totalAmount`; default `0` when omitted; explicit `0` treated the same as omitted (consistent with `amount`'s existing test at `server.test.js:67-72`); 400 on negative `economyFee`; 400 when `economyFee` is set without `amount`; `GET` echoes the field correctly — depends on steps 1–3 being implemented.
5. Run `npm test` to confirm the full existing suite plus new tests pass — final gate.

## Testing Strategy

### Frameworks
| Layer | Framework | Rationale |
|-------|-----------|-----------|
| Unit/integration (backend) | Jest + Supertest | Already the project's exclusive test stack (`package.json` devDependencies); `server.test.js` already exercises every route end-to-end via `supertest`, no new tooling needed |

### Test Infrastructure
- **Test runner command**: `npm test` (runs `jest`, per `package.json`)
- **Config files needed**: none — no `jest.config.js` exists today and none is needed for this addition
- **Test location convention**: colocated `server.test.js`, single flat file — new cases added as additional `it()` blocks inside the existing `describe('POST /bookings', ...)` block, matching the `cancellationFee` tests immediately above them

## Anti-pattern Check

- [x] Business logic in route handlers — **present, but pre-existing and consistent with the whole file**; not introduced by this change, and extracting a layer for one field would be inconsistent scope creep (see Alternatives)
- [ ] Untrusted input passed to a database, shell, or HTML sink without validation — N/A, `economyFee` is validated the same way as every numeric field before storage
- [ ] God-modules — N/A, no new module
- [ ] `if (provider === "x")` chains — N/A, no branching by type introduced
- [ ] DIP violation via concrete IO — N/A, no new IO
- [ ] Speculative abstractions — explicitly avoided (rejected the `fees[]` array in Alternatives)
- [ ] Inheritance for reuse — N/A

## Risks & Mitigations

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Original BA Story 3 (fee non-refundable on cancellation) cannot be enforced in this repo, since BOO never computes refunds for any field | High (already true today) | Document clearly (this plan) that refund-exclusion policy must be implemented in the Payment (PAY) service, which is the actual source of the `refund` object submitted to `POST /bookings/:pnr/cancel`; out of scope for DEM-1 as scoped to BOO |
| Fee amount/eligibility logic ("what counts as economy," "how much") lives entirely outside this repo, so BOO cannot verify a submitted `economyFee` is legitimate | Medium | Consistent with how `cancellationFee` already works today — no new exposure introduced; note for product/security that any caller with access to `POST /bookings` can currently set arbitrary fare fields, which is an existing trust boundary, not a new one |
| Referenced OpenAPI contract file doesn't exist to update, so downstream contract-consumers (if any) won't see the new field documented | Medium | Flag to the mission owner before merging; if a real contracts repo/process exists outside this workspace, `economyFee` needs to be added there separately |
| This entire plan was built without the actual `requirements.md`/`context.md` pipeline artifacts | High (structural, not technical) | Explicitly flagged at the top of this document and in Open Questions; must be reconciled once the real docs are located |

## Open Questions

- [ ] Where do `docs/DEM-1/requirements.md` and `context.md` actually live, and why weren't they found in this repo? — *Assumption made: proceeded using the BA stories from this session and direct code inspection; this plan should be re-validated against the real docs once available.*
- [ ] Is the fee amount fixed, configurable, or percentage-based, and who (Shopping/SHO) sets it? — *Assumption made: out of scope for BOO; this service only needs a validated, storable, non-negative number, regardless of how the caller derives it.*
- [ ] Should `economyFee` be refundable on cancellation? — *Assumption made: BOO does not decide this for any fare field today (including `cancellationFee`); the refund object is caller-supplied, so this policy belongs to Payment (PAY), not this service.*

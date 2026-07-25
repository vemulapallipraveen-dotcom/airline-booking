<!-- ORBIT:START — auto-maintained; edit outside this block -->
# Retrieve Booking — Orbit pod `BOO`

> Orbit-maintained context so agents don't re-explore this repo on every mission.
> Regenerated when the pod/squad is set up and after each mission ships. Put your own notes outside the ORBIT block.

## Role
- Pod **BOO** — Retrieve Booking
- Squad **Retail**: UI, BOO, CHE, SHO, PAY

## Stack
- `airline-booking` · entry `server.js` · listens on :3304
- deps: express
- start: `node server.js`

## HTTP endpoints
- GET /health
- POST /bookings
- GET /bookings/:pnr
- POST /bookings/:pnr/cancel

## Key files
- CLAUDE.md
- README.md
- package-lock.json
- package.json
- server.js
- server.test.js
<!-- ORBIT:END -->

## Mission notes

- **CATA-1 (2026-07-25):** Audited for the CATA pod / suite-auth mission. This repo (pod BOO — Retrieve Booking)
  does not match the CATA brief (FastAPI catering-assistant service handling inbound Email/SMS/WhatsApp/Telegram).
  No auth, session, or tenant-config surface exists here to integrate suite-auth into. Flagged to squad/PM for
  CATA repo re-mapping; suite-auth (`suite-auth-v0.1.0`, FastAPI `Depends(suite_auth.current_user)`) integration
  is tracked as a Phase 2 follow-up against the correct repo once located — not against `airline-booking`.
  No functional code changes were made in this repo for CATA-1.

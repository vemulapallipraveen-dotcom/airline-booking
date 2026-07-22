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
- GET /bookings/${create.body.pnr}
- GET /bookings/ZZZZZZ
- GET /bookings/${create.body.pnr.toLowerCase()}
- POST /bookings/ZZZZZZ/cancel
- POST /bookings/${create.body.pnr}/cancel
- POST /bookings/${create.body.pnr.toLowerCase()}/cancel

## Key files
- README.md
- package-lock.json
- package.json
- server.js
- server.test.js
<!-- ORBIT:END -->

// airline-booking — Booking store + retrieval. POST /bookings creates a booking (returns PNR); GET /bookings/{pnr} retrieves it.
const express = require('express');
const app = express();
app.use(express.json());
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'airline-booking' }));
// TODO: implement this service's endpoints (see README + pinned contracts).
app.listen(3304, () => console.log('airline-booking on :3304'));

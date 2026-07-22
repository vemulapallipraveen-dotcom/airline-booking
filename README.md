# airline-booking
Booking store + retrieval. POST /bookings creates a booking (returns PNR); GET /bookings/{pnr} retrieves it.
Node + Express microservice, listens on :3304. Health at `GET /health`.
Cross-service contracts (once a mission pins them) live in ./.contracts/ (read-only).

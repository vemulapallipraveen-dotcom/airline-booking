// airline-booking — Booking store + retrieval. POST /bookings creates a booking (returns PNR); GET /bookings/{pnr}
// retrieves it; POST /bookings/{pnr}/cancel cancels it (idempotent).
// Implements the pinned `booking-bookings` contract (.contracts/booking-bookings/bookings.openapi.yaml).
const express = require('express');
const app = express();
app.use(express.json());

// In-memory booking store, keyed by uppercase PNR.
const bookings = new Map();

const PNR_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

// Generate a unique 6-char uppercase alphanumeric PNR.
function generatePnr() {
  for (;;) {
    let pnr = '';
    for (let i = 0; i < 6; i++) {
      pnr += PNR_ALPHABET[Math.floor(Math.random() * PNR_ALPHABET.length)];
    }
    if (!bookings.has(pnr)) return pnr;
  }
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

// Minimal email shape check: something@something.something with no spaces.
function isValidEmail(v) {
  return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

function isNonNegativeNumber(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

// Shape check for the optional refund receipt on POST /bookings/{pnr}/cancel.
function isValidRefund(v) {
  return (
    v !== null &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    isNonNegativeNumber(v.amount) &&
    isNonEmptyString(v.currency) &&
    isNonEmptyString(v.refundId) &&
    isNonEmptyString(v.status)
  );
}

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'airline-booking' }));

// POST /bookings — create a booking record and return its PNR.
app.post('/bookings', (req, res) => {
  const body = req.body || {};
  const { flightId, passengers, paymentId, amount, currency, refundable, cancellationFee, economyFee } = body;

  if (!isNonEmptyString(flightId)) {
    return res.status(400).json({ error: 'flightId is required' });
  }
  if (!isNonEmptyString(paymentId)) {
    return res.status(400).json({ error: 'paymentId is required' });
  }
  if (!Array.isArray(passengers) || passengers.length < 1 || passengers.length > 9) {
    return res.status(400).json({ error: 'passengers is required and must be an array of 1 to 9 passengers' });
  }
  for (let i = 0; i < passengers.length; i++) {
    const passenger = passengers[i];
    if (passenger === null || typeof passenger !== 'object' || Array.isArray(passenger)) {
      return res.status(400).json({ error: `passengers[${i}] is required` });
    }
    if (!isNonEmptyString(passenger.firstName)) {
      return res.status(400).json({ error: `passengers[${i}].firstName is required` });
    }
    if (!isNonEmptyString(passenger.lastName)) {
      return res.status(400).json({ error: `passengers[${i}].lastName is required` });
    }
    if (!isValidEmail(passenger.email)) {
      return res.status(400).json({ error: `passengers[${i}].email is required and must be a valid email` });
    }
  }
  if (amount !== undefined && !isNonNegativeNumber(amount)) {
    return res.status(400).json({ error: 'amount must be a non-negative number' });
  }
  if (currency !== undefined && !isNonEmptyString(currency)) {
    return res.status(400).json({ error: 'currency must be a non-empty string' });
  }
  if (refundable !== undefined && typeof refundable !== 'boolean') {
    return res.status(400).json({ error: 'refundable must be a boolean' });
  }
  if (cancellationFee !== undefined && !isNonNegativeNumber(cancellationFee)) {
    return res.status(400).json({ error: 'cancellationFee must be a non-negative number' });
  }
  if (economyFee !== undefined && !isNonNegativeNumber(economyFee)) {
    return res.status(400).json({ error: 'economyFee must be a non-negative number' });
  }
  if (economyFee !== undefined && amount === undefined) {
    return res.status(400).json({ error: 'economyFee requires amount to be present' });
  }

  const pnr = generatePnr();
  const passengerCount = passengers.length;
  const bookingAmount = amount !== undefined ? amount : null;
  const bookingEconomyFee = economyFee !== undefined ? economyFee : 0;
  const booking = {
    pnr,
    flightId,
    passengers: passengers.map((passenger) => ({
      firstName: passenger.firstName,
      lastName: passenger.lastName,
      email: passenger.email,
    })),
    passengerCount,
    paymentId,
    // Fare-policy snapshot: this service owns its own copy, taken at creation time,
    // and never calls back to Shopping to re-derive it.
    amount: bookingAmount,
    totalAmount: bookingAmount !== null ? (bookingAmount + bookingEconomyFee) * passengerCount : null,
    currency: currency !== undefined ? currency : null,
    refundable: refundable !== undefined ? refundable : false,
    cancellationFee: cancellationFee !== undefined ? cancellationFee : 0,
    economyFee: bookingEconomyFee,
    status: 'confirmed',
    createdAt: new Date().toISOString(),
    cancelledAt: null,
    refund: null,
  };
  bookings.set(pnr, booking);

  return res.status(201).json({ pnr });
});

// GET /bookings/{pnr} — retrieve a booking by PNR (matched case-insensitively).
app.get('/bookings/:pnr', (req, res) => {
  const booking = bookings.get(String(req.params.pnr).toUpperCase());
  if (!booking) {
    return res.status(404).json({ error: 'booking not found' });
  }
  return res.status(200).json(booking);
});

// POST /bookings/{pnr}/cancel — cancel a booking (idempotent).
app.post('/bookings/:pnr/cancel', (req, res) => {
  const booking = bookings.get(String(req.params.pnr).toUpperCase());
  if (!booking) {
    return res.status(404).json({ error: 'booking not found' });
  }

  if (booking.status === 'cancelled') {
    // Idempotent replay: ignore the request body entirely so a second refund
    // payload can never overwrite the receipt persisted by the first cancel call.
    return res.status(200).json({
      pnr: booking.pnr,
      status: booking.status,
      cancelledAt: booking.cancelledAt,
      refund: booking.refund,
      alreadyCancelled: true,
    });
  }

  const { refund } = req.body || {};
  if (refund !== undefined && refund !== null && !isValidRefund(refund)) {
    return res.status(400).json({ error: 'refund must include amount, currency, refundId, and status' });
  }

  booking.status = 'cancelled';
  booking.cancelledAt = new Date().toISOString();
  booking.refund = refund || null;

  return res.status(200).json({
    pnr: booking.pnr,
    status: booking.status,
    cancelledAt: booking.cancelledAt,
    refund: booking.refund,
    alreadyCancelled: false,
  });
});

if (require.main === module) {
  app.listen(3304, () => console.log('airline-booking on :3304'));
}

module.exports = app;

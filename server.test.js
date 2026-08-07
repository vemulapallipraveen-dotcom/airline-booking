const request = require('supertest');
const app = require('./server');

function validPassenger() {
  return { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' };
}

function createBooking(overrides = {}) {
  return request(app)
    .post('/bookings')
    .send({
      flightId: 'FL123',
      passengers: [validPassenger()],
      paymentId: 'PAY-1',
      ...overrides,
    });
}

describe('GET /health', () => {
  it('reports ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'airline-booking' });
  });
});

describe('POST /bookings', () => {
  it('creates a booking and returns only the pnr', async () => {
    const res = await createBooking();
    expect(res.status).toBe(201);
    expect(Object.keys(res.body)).toEqual(['pnr']);
    expect(typeof res.body.pnr).toBe('string');
    expect(res.body.pnr).toHaveLength(6);
  });

  it('stores the fare-policy snapshot when provided', async () => {
    const create = await createBooking({
      amount: 250.5,
      currency: 'USD',
      refundable: true,
      cancellationFee: 25,
      economyFee: 15,
    });
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body).toMatchObject({
      amount: 250.5,
      currency: 'USD',
      refundable: true,
      cancellationFee: 25,
      economyFee: 15,
    });
  });

  it('defaults fare-policy fields when omitted', async () => {
    const create = await createBooking();
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.amount).toBeNull();
    expect(get.body.totalAmount).toBeNull();
    expect(get.body.currency).toBeNull();
    expect(get.body.refundable).toBe(false);
    expect(get.body.cancellationFee).toBe(0);
    expect(get.body.economyFee).toBe(0);
  });

  it('folds economyFee into totalAmount, scaled per passenger', async () => {
    const passengers = [validPassenger(), { firstName: 'Alan', lastName: 'Turing', email: 'alan@example.com' }];
    const create = await createBooking({ passengers, amount: 100, economyFee: 20 });
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.economyFee).toBe(20);
    expect(get.body.totalAmount).toBe(240);
  });

  it('treats an explicit economyFee of 0 the same as omitted', async () => {
    const create = await createBooking({ amount: 100, economyFee: 0 });
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.economyFee).toBe(0);
    expect(get.body.totalAmount).toBe(100);
  });

  it('derives passengerCount and totalAmount from the passengers array and per-passenger amount', async () => {
    const passengers = [validPassenger(), { firstName: 'Alan', lastName: 'Turing', email: 'alan@example.com' }];
    const create = await createBooking({ passengers, amount: 100 });
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.passengers).toEqual(passengers);
    expect(get.body.passengerCount).toBe(2);
    expect(get.body.amount).toBe(100);
    expect(get.body.totalAmount).toBe(200);
  });

  it('treats an explicit amount of 0 as distinct from an omitted amount', async () => {
    const create = await createBooking({ amount: 0 });
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.amount).toBe(0);
    expect(get.body.totalAmount).toBe(0);
  });

  it('accepts the maximum of 9 passengers', async () => {
    const passengers = Array.from({ length: 9 }, (_, i) => ({
      firstName: `First${i}`,
      lastName: `Last${i}`,
      email: `p${i}@example.com`,
    }));
    const create = await createBooking({ passengers });
    expect(create.status).toBe(201);
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.passengerCount).toBe(9);
  });

  it('400s when passengers is missing', async () => {
    const res = await createBooking({ passengers: undefined });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/passengers/);
  });

  it('400s when passengers is an empty array', async () => {
    const res = await createBooking({ passengers: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/passengers/);
  });

  it('400s when passengers has more than 9 entries', async () => {
    const passengers = Array.from({ length: 10 }, () => validPassenger());
    const res = await createBooking({ passengers });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/passengers/);
  });

  it('400s when passengers is not an array', async () => {
    const res = await createBooking({ passengers: validPassenger() });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/passengers/);
  });

  it('initializes status, cancelledAt, and refund for a new booking', async () => {
    const create = await createBooking();
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.status).toBe('confirmed');
    expect(get.body.cancelledAt).toBeNull();
    expect(get.body.refund).toBeNull();
  });

  it.each([
    ['flightId', {}],
    ['paymentId', {}],
  ])('400s when %s is missing', async (field) => {
    const overrides = { [field]: undefined };
    const res = await createBooking(overrides);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(new RegExp(field));
  });

  it('400s when a passenger email is invalid', async () => {
    const res = await createBooking({ passengers: [{ ...validPassenger(), email: 'not-an-email' }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/passengers\[0\].email/);
  });

  it('400s identifying the offending index when a later passenger is malformed', async () => {
    const res = await createBooking({
      passengers: [validPassenger(), { firstName: '', lastName: 'Turing', email: 'alan@example.com' }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/passengers\[1\].firstName/);
  });

  it('400s when a passenger lastName is missing', async () => {
    const res = await createBooking({ passengers: [{ ...validPassenger(), lastName: '' }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/passengers\[0\].lastName/);
  });

  it.each([
    ['null', null],
    ['a string', 'not-an-object'],
    ['a number', 42],
    ['an array', ['nested']],
  ])('400s when a passenger entry is %s instead of an object', async (_label, badEntry) => {
    const res = await createBooking({ passengers: [badEntry] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/passengers\[0\]/);
  });

  it('strips unexpected fields from each passenger before storing', async () => {
    const create = await createBooking({
      passengers: [{ ...validPassenger(), passengerId: 'should-not-be-stored', frequentFlyer: 'GOLD' }],
    });
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.passengers).toEqual([validPassenger()]);
  });

  it('400s when amount is negative', async () => {
    const res = await createBooking({ amount: -1 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/amount/);
  });

  it('400s when cancellationFee is negative', async () => {
    const res = await createBooking({ cancellationFee: -5 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/cancellationFee/);
  });

  it('400s when economyFee is negative', async () => {
    const res = await createBooking({ amount: 100, economyFee: -5 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/economyFee/);
  });

  it('400s when economyFee is provided without amount', async () => {
    const res = await createBooking({ economyFee: 15 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/economyFee/);
  });

  it('400s when economyFee is not a number', async () => {
    const res = await createBooking({ amount: 100, economyFee: '15' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/economyFee/);
  });

  it('folds economyFee in when amount is explicitly 0', async () => {
    const create = await createBooking({ amount: 0, economyFee: 15 });
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.amount).toBe(0);
    expect(get.body.economyFee).toBe(15);
    expect(get.body.totalAmount).toBe(15);
  });

  it('400s when refundable is not a boolean', async () => {
    const res = await createBooking({ refundable: 'yes' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/refundable/);
  });

  it('400s when currency is an empty string', async () => {
    const res = await createBooking({ currency: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/currency/);
  });
});

describe('GET /bookings/{pnr}', () => {
  it('404s for an unknown pnr', async () => {
    const res = await request(app).get('/bookings/ZZZZZZ');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'booking not found' });
  });

  it('matches pnr case-insensitively', async () => {
    const create = await createBooking();
    const res = await request(app).get(`/bookings/${create.body.pnr.toLowerCase()}`);
    expect(res.status).toBe(200);
    expect(res.body.pnr).toBe(create.body.pnr);
  });
});

describe('POST /bookings/{pnr}/cancel', () => {
  it('404s for an unknown pnr, matching GET\'s error shape', async () => {
    const res = await request(app).post('/bookings/ZZZZZZ/cancel');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'booking not found' });
  });

  it('cancels a confirmed booking with no refund body', async () => {
    const create = await createBooking();
    const res = await request(app).post(`/bookings/${create.body.pnr}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
    expect(res.body.alreadyCancelled).toBe(false);
    expect(res.body.refund).toBeNull();
    expect(typeof res.body.cancelledAt).toBe('string');
  });

  it('cancels a confirmed booking and persists the supplied refund receipt', async () => {
    const create = await createBooking();
    const refund = { amount: 100, currency: 'USD', refundId: 'R-1', status: 'completed' };
    const res = await request(app).post(`/bookings/${create.body.pnr}/cancel`).send({ refund });
    expect(res.status).toBe(200);
    expect(res.body.alreadyCancelled).toBe(false);
    expect(res.body.refund).toEqual(refund);

    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.status).toBe('cancelled');
    expect(get.body.refund).toEqual(refund);
    expect(get.body.cancelledAt).toBe(res.body.cancelledAt);
  });

  it('is idempotent: replaying cancel ignores the body and never overwrites the stored refund', async () => {
    const create = await createBooking();
    const firstRefund = { amount: 100, currency: 'USD', refundId: 'R-1', status: 'completed' };
    const first = await request(app).post(`/bookings/${create.body.pnr}/cancel`).send({ refund: firstRefund });

    const replay = await request(app)
      .post(`/bookings/${create.body.pnr}/cancel`)
      .send({ refund: { amount: 999, currency: 'XXX', refundId: 'HACK', status: 'other' } });

    expect(replay.status).toBe(200);
    expect(replay.body.alreadyCancelled).toBe(true);
    expect(replay.body.refund).toEqual(firstRefund);
    expect(replay.body.cancelledAt).toBe(first.body.cancelledAt);
  });

  it('rejects a malformed refund object and leaves the booking confirmed', async () => {
    const create = await createBooking();
    const res = await request(app)
      .post(`/bookings/${create.body.pnr}/cancel`)
      .send({ refund: { amount: 100 } });
    expect(res.status).toBe(400);

    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.status).toBe('confirmed');
    expect(get.body.cancelledAt).toBeNull();
    expect(get.body.refund).toBeNull();
  });

  it('rejects a negative refund amount', async () => {
    const create = await createBooking();
    const res = await request(app)
      .post(`/bookings/${create.body.pnr}/cancel`)
      .send({ refund: { amount: -1, currency: 'USD', refundId: 'R-1', status: 'completed' } });
    expect(res.status).toBe(400);
  });

  it('matches pnr case-insensitively', async () => {
    const create = await createBooking();
    const res = await request(app).post(`/bookings/${create.body.pnr.toLowerCase()}/cancel`);
    expect(res.status).toBe(200);
  });

  it('leaves the stored economyFee and totalAmount unchanged on cancellation', async () => {
    const create = await createBooking({ amount: 100, economyFee: 20 });
    await request(app).post(`/bookings/${create.body.pnr}/cancel`);
    const get = await request(app).get(`/bookings/${create.body.pnr}`);
    expect(get.body.economyFee).toBe(20);
    expect(get.body.totalAmount).toBe(120);
  });
});

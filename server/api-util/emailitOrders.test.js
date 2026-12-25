const { syncOrder, orderStatusFor } = require('./emailitOrders');

const realFetch = global.fetch;
const NOW = new Date().toISOString();
const DAYS_AGO_9 = new Date(Date.now() - 9 * 86400e3).toISOString();

const resource = (lastTransition, over = {}) => ({
  id: { uuid: 'tx-1' },
  attributes: {
    lastTransition,
    processName: 'default-booking',
    lastTransitionedAt: NOW,
    ...over,
  },
});
const loaded = {
  txId: 'tx-1',
  tx: {
    attributes: {
      payinTotal: { amount: 8050, currency: 'USD' },
      lastTransitionedAt: NOW,
      transitions: [
        { transition: 'transition/request-payment', createdAt: '2027-01-02T10:00:00.000Z' },
        { transition: 'transition/confirm-payment', createdAt: '2027-01-02T10:01:00.000Z' },
      ],
    },
  },
  listing: { id: { uuid: 'listing-1' }, attributes: { title: 'Blue pool' } },
  customer: { attributes: { email: 'guest@example.org' } },
};

// codes: the HTTP status of each request, in order
const run = async (res, codes = [201], { tx = loaded, isTestAccount = () => false } = {}) => {
  const calls = [];
  global.fetch = async (url, init) => {
    const code = codes[calls.length];
    calls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization });
    if (code instanceof Error) throw code;
    return { status: code, text: async () => '{}' };
  };
  const logs = [];
  const result = await syncOrder({
    resource: res,
    isTestAccount,
    loadTransaction: async () => tx,
    log: (...a) => logs.push(a.join(' ')),
  });
  return { result, calls, logs };
};

describe('emailitOrders', () => {
  beforeEach(() => {
    process.env.EMAILIT_ORDERS_API_KEY = 'test-key';
  });
  afterEach(() => {
    delete process.env.EMAILIT_ORDERS_API_KEY;
    global.fetch = realFetch;
  });

  it('does nothing without a key', async () => {
    delete process.env.EMAILIT_ORDERS_API_KEY;
    const { result, calls } = await run(resource('transition/confirm-payment'));
    expect(result).toBe('ignored');
    expect(calls).toEqual([]);
  });

  it('sends a paid request as a placed order with the total the guest pays', async () => {
    const { result, calls } = await run(resource('transition/confirm-payment'));
    expect(result).toBe('created');
    expect(calls).toEqual([
      {
        url: 'https://api.emailit.com/v2/orders',
        auth: 'Bearer test-key',
        body: {
          id: 'tx-1',
          email: 'guest@example.org',
          create_contact: false,
          status: 'placed',
          total: 80.5,
          currency: 'USD',
          placed_at: '2027-01-02T10:01:00.000Z',
          items: [{ product_id: 'listing-1', title: 'Blue pool', quantity: 1, price: 80.5 }],
        },
      },
    ]);
  });

  it.each([
    ['transition/accept', 'paid'],
    ['transition/operator-accept', 'paid'],
    ['transition/decline', 'canceled'],
    ['transition/expire', 'canceled'],
    ['transition/cancel', 'canceled'],
    ['transition/complete', 'fulfilled'],
  ])('%s only changes the status to %s', async (transition, status) => {
    const { result, calls } = await run(resource(transition), [200]);
    expect(result).toBe('updated');
    expect(calls.map((c) => [c.url, c.body])).toEqual([
      ['https://api.emailit.com/v2/orders/tx-1', { status }],
    ]);
  });

  it('adds an accepted booking that Emailit never got', async () => {
    const { result, calls } = await run(resource('transition/accept'), [404, 201]);
    expect(result).toBe('created');
    expect(calls[1].body.status).toBe('paid');
  });

  it('does not add a declined booking that Emailit never got', async () => {
    const { result, calls } = await run(resource('transition/decline'), [404]);
    expect(result).toBe('unknown-order');
    expect(calls.length).toBe(1);
  });

  it('does not turn a replayed backlog into new orders', async () => {
    const old = { lastTransitionedAt: DAYS_AGO_9 };
    expect((await run(resource('transition/confirm-payment', old))).calls).toEqual([]);
    const accept = await run(resource('transition/accept', old), [404]);
    expect(accept.result).toBe('too-old');
    expect(accept.calls.length).toBe(1);
  });

  it('ignores inquiries, unknown transitions and additional charges', () => {
    expect(orderStatusFor(resource('transition/inquire'))).toBe(null);
    expect(orderStatusFor(resource('transition/request-payment'))).toBe(null);
    expect(
      orderStatusFor(resource('transition/confirm-payment', { processName: 'additional-charge' }))
    ).toBe(null);
  });

  it('ignores our own test accounts', async () => {
    const { result, calls } = await run(resource('transition/confirm-payment'), [201], {
      isTestAccount: () => true,
    });
    expect(result).toBe('ignored');
    expect(calls).toEqual([]);
  });

  it('never throws, and never logs the guest email', async () => {
    const down = await run(resource('transition/confirm-payment'), [new Error('timeout')]);
    expect(down.result).toBe('failed');
    const refused = await run(resource('transition/confirm-payment'), [403]);
    expect(refused.result).toBe('refused');
    const broken = await run(resource('transition/confirm-payment'), [201], { tx: null });
    expect(broken.result).toBe('failed');
    const logs = [...down.logs, ...refused.logs, ...broken.logs];
    expect(logs.length).toBe(3);
    expect(logs.join(' ')).not.toMatch(/guest@example/);
  });
});

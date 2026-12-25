const { queueOrderSync, syncOrder, orderStatusFor } = require('./emailitOrders');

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
    ['transition/expire-no-payment', 'canceled'],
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

  it('ignores inquiries, unknown transitions and other processes', () => {
    expect(orderStatusFor(resource('transition/inquire'))).toBe(null);
    expect(orderStatusFor(resource('transition/request-payment'))).toBe(null);
    ['additional-charge', 'default-purchase', undefined].forEach((processName) => {
      expect(orderStatusFor(resource('transition/request', { processName }))).toBe(null);
    });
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
    expect(down.result).toBe('retry');
    const busy = await run(resource('transition/decline'), [503]);
    expect(busy.result).toBe('retry');
    const refused = await run(resource('transition/confirm-payment'), [403]);
    expect(refused.result).toBe('refused');
    const logs = [...down.logs, ...busy.logs, ...refused.logs];
    expect(logs.length).toBe(3);
    expect(logs.join(' ')).not.toMatch(/guest@example/);
  });

  describe('queue', () => {
    // codes: the HTTP status of each request, in order. The last one repeats.
    const queueAll = async (transitions, codes) => {
      const calls = [];
      global.fetch = async (url, init) => {
        const code = codes[Math.min(calls.length, codes.length - 1)];
        calls.push(JSON.parse(init.body).status);
        return { status: code, text: async () => '{}' };
      };
      const logs = [];
      const results = await Promise.all(
        transitions.map((t) =>
          queueOrderSync({
            resource: resource(t),
            isTestAccount: () => false,
            loadTransaction: async () => loaded,
            log: (...a) => logs.push(a.join(' ')),
            retryDelayMs: 0,
          })
        )
      );
      return { calls, results, logs };
    };

    it('retries a failed cancel, and keeps the changes to a booking in order', async () => {
      const { calls, results } = await queueAll(
        ['transition/confirm-payment', 'transition/decline'],
        [503, 201, 429, 200]
      );
      expect(calls).toEqual(['placed', 'placed', 'canceled', 'canceled']);
      expect(results).toEqual(['created', 'updated']);
    });

    it('gives up in the end and carries on with the next booking', async () => {
      const { calls, results, logs } = await queueAll(['transition/decline'], [503]);
      expect(results).toEqual(['given-up']);
      expect(calls).toHaveLength(20);
      expect(logs[logs.length - 1]).toMatch(/given up tx-1 transition\/decline/);
      expect((await queueAll(['transition/decline'], [200])).results).toEqual(['updated']);
    });

    it('returns at once, before Emailit answers', () => {
      let answered = false;
      global.fetch = async () => {
        answered = true;
        return { status: 200, text: async () => '{}' };
      };
      const job = { resource: resource('transition/decline'), log: () => {} };
      const pending = queueOrderSync(job);
      expect(answered).toBe(false);
      return pending;
    });
  });
});

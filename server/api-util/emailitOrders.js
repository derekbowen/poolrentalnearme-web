/**
 * Sends bookings to Emailit as orders, and keeps their status right when the host
 * accepts or declines. The browser reports a booking too (src/util/emailitTracking.js)
 * under the same id, but ad blockers can stop it and it never hears the host's answer.
 * Docs: https://emailit.com/docs/api-reference/orders/create/
 *
 * Off unless EMAILIT_ORDERS_API_KEY is set. Use an "Events Only" key: it can write
 * orders but can't read anything or send email.
 *
 * The SMS poller queues each transaction event here and doesn't wait for it, so a
 * slow or broken Emailit can't delay a text message.
 */
const Decimal = require('decimal.js');
const { unitDivisor } = require('./currency');
const T = require('../extensions/sms-messaging/config/events');

const ORDERS_ENDPOINT = 'https://api.emailit.com/v2/orders';
const TIMEOUT_MS = 5000;
// A lost cancel would count as revenue for good, so keep trying for about 10 minutes.
// Waiting jobs live in memory: a restart drops them.
const MAX_ATTEMPTS = 20;
const RETRY_DELAY_MS = 30 * 1000;
// An older event is a backlog being replayed. Creating an order from one would
// count as a new sale today and could start a "Placed an order" automation.
const MAX_NEW_ORDER_AGE_MS = 24 * 60 * 60 * 1000;

const PLACED = [
  T.TRANSITION_CONFIRM_PAYMENT,
  T.TRANSITION_REQUEST,
  T.TRANSITION_REQUEST_AFTER_INQUIRY,
];
const STATUS_BY_TRANSITION = {
  ...Object.fromEntries(PLACED.map((t) => [t, 'placed'])),
  [T.TRANSITION_ACCEPT]: 'paid',
  [T.TRANSITION_ACCEPT_WITH_PAYMENT]: 'paid',
  [T.TRANSITION_OPERATOR_ACCEPT_WITH_PAYMENT]: 'paid',
  'transition/operator-accept': 'paid',
  [T.TRANSITION_DECLINE]: 'canceled',
  [T.TRANSITION_DECLINE_WITHOUT_PAYMENT]: 'canceled',
  [T.TRANSITION_OPERATOR_DECLINE_WITHOUT_PAYMENT]: 'canceled',
  'transition/operator-decline': 'canceled',
  [T.TRANSITION_EXPIRE]: 'canceled',
  'transition/expire-no-payment': 'canceled',
  [T.TRANSITION_CANCEL]: 'canceled',
  [T.TRANSITION_COMPLETE]: 'fulfilled',
  [T.TRANSITION_OPERATOR_COMPLETE]: 'fulfilled',
};

const isOn = () => !!process.env.EMAILIT_ORDERS_API_KEY;

/** The order status a transition leads to, or null if it doesn't change the order. */
const orderStatusFor = (resource) => {
  const { lastTransition, processName } = resource?.attributes || {};
  // Other processes (additional charges, purchases) reuse these names with other meanings
  if (processName !== 'default-booking') return null;
  return STATUS_BY_TRANSITION[lastTransition] || null;
};

const orderPayload = ({ tx, txId, listing, customer }, status) => {
  const { payinTotal, lastTransitionedAt, transitions = [] } = tx.attributes;
  const placed = transitions.find((t) => PLACED.includes(t.transition));
  const total = new Decimal(payinTotal.amount.toString())
    .dividedBy(unitDivisor(payinTotal.currency))
    .toNumber();
  return {
    id: txId,
    email: customer.attributes.email,
    // Only Derek decides who becomes a marketing contact
    create_contact: false,
    status,
    total,
    currency: payinTotal.currency,
    placed_at: new Date(placed?.createdAt || lastTransitionedAt).toISOString(),
    items: [
      { product_id: listing.id.uuid, title: listing.attributes.title, quantity: 1, price: total },
    ],
  };
};

const post = async (url, body) => {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.EMAILIT_ORDERS_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // Read to the end so the connection is released
  await res.text();
  return res.status;
};

const isTemporary = (code) => code === 429 || code >= 500;

/**
 * @param {Object} job
 * @param {Object} job.resource the transaction from the event
 * @param {Function} job.loadTransaction resolves to { tx, txId, listing, customer }
 * @param {Function} job.isTestAccount true for our own probe accounts
 * @param {Function} job.log
 * @param {number} [job.retryDelayMs] wait between tries, for the tests
 * @returns {Promise<string>} what happened. 'retry' means it may work later. Never throws.
 */
const syncOrder = async ({ resource, loadTransaction, isTestAccount, log = () => {} }) => {
  try {
    const status = isOn() ? orderStatusFor(resource) : null;
    if (!status) return 'ignored';
    const txId = resource.id.uuid;

    const failed = (code) => {
      log('emailit order refused', txId, status, code);
      return isTemporary(code) ? 'retry' : 'refused';
    };

    if (status !== 'placed') {
      const code = await post(`${ORDERS_ENDPOINT}/${encodeURIComponent(txId)}`, { status });
      if (code < 400) return 'updated';
      if (code !== 404) return failed(code);
      // Emailit doesn't have this order. Only an accepted booking is worth adding.
      if (status !== 'paid') return 'unknown-order';
    }

    const happenedAt = new Date(resource.attributes.lastTransitionedAt).getTime();
    if (!(Date.now() - happenedAt < MAX_NEW_ORDER_AGE_MS)) return 'too-old';

    const r = await loadTransaction();
    if (!r.customer || !r.listing || isTestAccount(r.customer)) return 'ignored';
    const code = await post(ORDERS_ENDPOINT, orderPayload(r, status));
    return code < 400 ? 'created' : failed(code);
  } catch (e) {
    log('emailit order sync failed', e.message);
    return 'retry';
  }
};

const syncWithRetries = async (job, attempt = 1) => {
  const result = await syncOrder(job);
  if (result !== 'retry') return result;
  if (attempt >= MAX_ATTEMPTS) {
    job.log('emailit order given up', job.resource.id.uuid, job.resource.attributes.lastTransition);
    return 'given-up';
  }
  await new Promise((resolve) => {
    setTimeout(resolve, job.retryDelayMs ?? RETRY_DELAY_MS);
  });
  return syncWithRetries(job, attempt + 1);
};

let queue = Promise.resolve();

/**
 * Sync in the background, one job at a time, so an order's changes arrive in order.
 * The returned promise is for the tests: the poller must not wait for it.
 */
const queueOrderSync = (job) => {
  if (!isOn() || !orderStatusFor(job.resource)) return Promise.resolve('ignored');
  queue = queue.then(() => syncWithRetries(job));
  return queue;
};

module.exports = { queueOrderSync, syncOrder, orderStatusFor };

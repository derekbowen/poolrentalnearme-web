import { types as sdkTypes } from './sdkLoader';
import {
  cartPayload,
  isEmailitTrackingOn,
  productPayload,
  purchasePayload,
  syncEmailitIdentity,
  trackBooking,
  trackListingView,
} from './emailitTracking';

const { Money, UUID } = sdkTypes;
const ROOT = 'https://www.poolrentalnearme.com';
const LISTING_ID = '6a1f2c3d-0000-4000-8000-000000000001';

const listing = {
  id: new UUID(LISTING_ID),
  attributes: {
    title: 'Desert Splash Pad',
    price: new Money(2500, 'USD'),
    publicData: { location: { address: '123 Main St, Phoenix, AZ 85001, USA' } },
  },
  images: [{ attributes: { variants: { 'listing-card-2x': { url: 'https://img.test/2x.jpg' } } } }],
};
const transaction = { attributes: { payinTotal: new Money(8050, 'USD') } };
const user = (id) => ({ id: new UUID(id), attributes: { email: `${id}@example.org` } });

const setBrowser = (hostname = 'www.poolrentalnearme.com', cookie = '') => {
  const stored = {};
  const scripts = [];
  global.window = {
    location: { hostname },
    localStorage: {
      getItem: (k) => (k in stored ? stored[k] : null),
      setItem: (k, v) => {
        stored[k] = v;
      },
      removeItem: (k) => {
        delete stored[k];
      },
    },
  };
  global.document = {
    cookie,
    getElementById: (id) => scripts.find((s) => s.id === id) || null,
    createElement: () => ({}),
    head: { appendChild: (s) => scripts.push(s) },
  };
  return { stored, scripts, sent: () => (window._emailitq || []).map((a) => Array.from(a)) };
};

describe('emailitTracking', () => {
  beforeEach(() => {
    import.meta.env.VITE_EMAILIT_TRACKING_KEY = 'trk_test';
  });
  afterEach(() => {
    delete import.meta.env.VITE_EMAILIT_TRACKING_KEY;
    delete global.window;
    delete global.document;
  });

  it('is off without a key, on other sites, and for an operator acting as a user', () => {
    setBrowser();
    expect(isEmailitTrackingOn()).toBe(true);
    setBrowser('www.poolrentalnearme.com', 'st-super-login-as-impersonating=1');
    expect(isEmailitTrackingOn()).toBe(false);
    for (const host of ['www.poolrentalnearme.co.uk', 'localhost', 'evilpoolrentalnearme.com']) {
      setBrowser(host);
      expect(isEmailitTrackingOn()).toBe(false);
    }
    const { scripts, sent } = setBrowser();
    delete import.meta.env.VITE_EMAILIT_TRACKING_KEY;
    trackListingView(listing, ROOT);
    expect(scripts).toEqual([]);
    expect(sent()).toEqual([]);
  });

  it('sends the all-in price and the city, never the street address', () => {
    const payload = productPayload(listing, ROOT);
    expect(payload).toEqual({
      id: LISTING_ID,
      title: 'Desert Splash Pad',
      url: `${ROOT}/l/desert-splash-pad/${LISTING_ID}`,
      image_url: 'https://img.test/2x.jpg',
      price: 28.75,
      currency: 'USD',
      categories: ['Phoenix, AZ'],
    });
    expect(JSON.stringify(payload)).not.toMatch(/Main St/);
  });

  it('sends the checkout as a cart with the total the guest pays', () => {
    const cart = cartPayload(listing, transaction, ROOT);
    expect(cart.total).toBe(80.5);
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({ product_id: LISTING_ID, quantity: 1, price: 80.5 });
    expect(cart.checkout_url).toBe(`${ROOT}/l/desert-splash-pad/${LISTING_ID}`);
    expect(cartPayload(listing, { attributes: {} }, ROOT)).toBe(null);
  });

  it('sends the booking under the transaction id', () => {
    const order = purchasePayload({
      orderId: new UUID('tx-1'),
      listing,
      transaction,
      rootURL: ROOT,
    });
    expect(order).toMatchObject({ id: 'tx-1', total: 80.5, currency: 'USD' });
    expect(order).not.toHaveProperty('coupon_codes');
  });

  it('sends a promo code only when it lowered the price', () => {
    const order = (lineItems) =>
      purchasePayload({
        orderId: new UUID('tx-1'),
        listing,
        transaction: {
          attributes: {
            ...transaction.attributes,
            lineItems,
            protectedData: { promoCodeUsed: 'WELCOME10' },
          },
        },
        rootURL: ROOT,
      });
    expect(order([{ code: 'line-item/hour' }])).not.toHaveProperty('coupon_codes');
    expect(
      order([{ code: 'line-item/hour' }, { code: 'line-item/promo-discount', reversal: false }])
        .coupon_codes
    ).toEqual(['WELCOME10']);
  });

  it('loads the script once', () => {
    const { scripts, sent } = setBrowser();
    trackListingView(listing, ROOT);
    trackListingView(listing, ROOT);
    expect(scripts.map((s) => s.src)).toEqual(['https://js.emailit.com/track/trk_test/events.js']);
    expect(sent().map((c) => c[0])).toEqual(['product', 'product']);
  });

  it('identifies each person once and forgets them after sign-out', () => {
    const { sent, stored } = setBrowser();
    // What Emailit's own script stores when it runs the command
    const emailitStored = (identity) => {
      stored['emailit:identity'] = JSON.stringify(identity);
    };
    syncEmailitIdentity(null);
    expect(sent()).toEqual([]);

    syncEmailitIdentity(user('Ann'));
    emailitStored({ email: 'ann@example.org' });
    syncEmailitIdentity(user('Ann'));
    expect(sent()).toEqual([['identify', { email: 'ann@example.org' }]]);

    syncEmailitIdentity(user('bob'));
    expect(sent().slice(1)).toEqual([['reset'], ['identify', { email: 'bob@example.org' }]]);
  });

  it('forgets the last person on the next page if the first reset was lost', () => {
    const { sent, stored } = setBrowser();
    stored['emailit:identity'] = JSON.stringify({ email: 'ann@example.org' });
    syncEmailitIdentity(null);
    // The page closed before Emailit's script ran, so Ann is still stored
    syncEmailitIdentity(null);
    expect(sent()).toEqual([['reset'], ['reset']]);
  });

  it('leaves a signed-out visitor from an email link recognised', () => {
    const { sent, stored } = setBrowser();
    stored['emailit:identity'] = JSON.stringify({ eit: 'signed' });
    syncEmailitIdentity(null);
    expect(sent()).toEqual([]);
  });

  it('never throws into checkout', () => {
    setBrowser();
    const warn = console.warn;
    console.warn = () => {};
    try {
      global.document.head.appendChild = () => {
        throw new Error('blocked');
      };
      expect(() =>
        trackBooking({ orderId: new UUID('tx-1'), listing, transaction, rootURL: ROOT })
      ).not.toThrow();
      expect(() => trackBooking({})).not.toThrow();
      expect(() =>
        trackBooking({ orderId: { uuid: 'x' }, listing: { id: {} }, transaction })
      ).not.toThrow();
    } finally {
      console.warn = warn;
    }
  });
});

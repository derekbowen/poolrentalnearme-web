/**
 * Emailit shop tracking: which pool a guest looked at, which checkout they
 * started, and which booking they made.
 * Docs: https://emailit.com/docs/commerce/connect-your-shop/
 *
 * Off unless VITE_EMAILIT_TRACKING_KEY was set when the client was built. The key
 * is public: it can only send events, never read data.
 *
 * Nothing here may throw. It runs inside checkout, after the guest has paid.
 */
import { convertMoneyToNumber, priceWithBookingFee } from './currency';
import { publicLocationLabel } from './address';
import { getSuperLoginAsUser } from './cookie';
import { createSlug } from './urlHelpers';

const SCRIPT_ID = 'emailit-tracking';
// Where Emailit's script keeps the visitor: { email } once signed in, { eit } from an email link
const EMAILIT_IDENTITY_KEY = 'emailit:identity';
const MAIN_SITE_HOST = /(^|\.)poolrentalnearme\.com$/;

const trackingKey = () => import.meta.env.VITE_EMAILIT_TRACKING_KEY || null;

// The country sites (.co.uk, .ca, .com.au) are left out: they need their own
// consent decision first.
const isMainSite = () =>
  typeof window !== 'undefined' && MAIN_SITE_HOST.test(window.location.hostname);

// An operator acting as another user must not be recorded as that user.
export const isEmailitTrackingOn = () => !!trackingKey() && isMainSite() && !getSuperLoginAsUser();

const quietly = (fn) => {
  try {
    return fn();
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('emailit tracking skipped', e?.message);
    return null;
  }
};

const loadScript = () => {
  window.emailit =
    window.emailit ||
    function emailitQueue() {
      // Emailit's script reads this queue when it loads
      // eslint-disable-next-line prefer-rest-params, no-underscore-dangle
      (window._emailitq = window._emailitq || []).push(arguments);
    };
  if (!document.getElementById(SCRIPT_ID)) {
    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.async = true;
    script.src = `https://js.emailit.com/track/${encodeURIComponent(trackingKey())}/events.js`;
    document.head.appendChild(script);
  }
};

const send = (command, payload) => {
  loadScript();
  if (payload === undefined) {
    window.emailit(command);
  } else {
    window.emailit(command, payload);
  }
};

// ================ Payloads ================ //

// Same path as listingCanonicalPath in ListingPage.shared.js, which can't be
// imported here without pulling the whole listing page into checkout.
const listingUrl = (listing, rootURL) =>
  `${rootURL}/l/${createSlug(listing.attributes.title || '')}/${listing.id.uuid}`;

const listingImageUrl = (listing) => {
  const variants = listing?.images?.[0]?.attributes?.variants || {};
  const variant =
    variants['listing-card-2x'] || variants['listing-card'] || Object.values(variants)[0];
  return variant?.url || null;
};

const withoutEmpty = (obj) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined));

/**
 * The price is the all-in price the listing page shows (guest fee included), so
 * an email built from it never quotes less than checkout charges.
 */
export const productPayload = (listing, rootURL) => {
  const { title, price, publicData } = listing.attributes;
  // City level only. Never the street address (see publicLocationLabel).
  const area = publicData?.location ? publicLocationLabel(publicData.location) : null;
  return withoutEmpty({
    id: listing.id.uuid,
    title,
    url: listingUrl(listing, rootURL),
    image_url: listingImageUrl(listing),
    price: price ? convertMoneyToNumber(priceWithBookingFee(price)) : null,
    currency: price?.currency,
    categories: area ? [area] : null,
  });
};

const bookingItem = (listing, total, rootURL) =>
  withoutEmpty({
    product_id: listing.id.uuid,
    title: listing.attributes.title,
    quantity: 1,
    price: total,
    url: listingUrl(listing, rootURL),
    image_url: listingImageUrl(listing),
  });

/**
 * One checkout is a cart with one booking in it. No id is sent, so Emailit keeps
 * a single cart per visitor. checkout_url is the listing page, because the dates
 * picked are only in that browser tab and /checkout can't be opened from an email.
 */
export const cartPayload = (listing, transaction, rootURL) => {
  const payinTotal = transaction?.attributes?.payinTotal;
  if (!listing?.id || !payinTotal) {
    return null;
  }
  const total = convertMoneyToNumber(payinTotal);
  return withoutEmpty({
    currency: payinTotal.currency,
    total,
    checkout_url: listingUrl(listing, rootURL),
    items: [bookingItem(listing, total, rootURL)],
  });
};

// The code that lowered the price. What the guest typed may have been expired or wrong.
const appliedPromoCode = (transaction) => {
  const { lineItems = [], protectedData } = transaction.attributes;
  const hasDiscount = lineItems.some(
    (li) => li.code === 'line-item/promo-discount' && !li.reversal
  );
  return (hasDiscount && protectedData?.promoCodeUsed?.trim()) || null;
};

export const purchasePayload = ({ orderId, listing, transaction, rootURL }) => {
  const payinTotal = transaction?.attributes?.payinTotal;
  if (!orderId?.uuid || !listing?.id || !payinTotal) {
    return null;
  }
  const total = convertMoneyToNumber(payinTotal);
  const promoCode = appliedPromoCode(transaction);
  return withoutEmpty({
    // The server sends later changes to the same order (server/api-util/emailitOrders.js)
    id: orderId.uuid,
    total,
    currency: payinTotal.currency,
    items: [bookingItem(listing, total, rootURL)],
    coupon_codes: promoCode ? [promoCode] : null,
  });
};

// ================ Commands ================ //

/**
 * Tell Emailit who is browsing, and forget the last person after they sign out.
 * Compares with what Emailit's script has stored, not with a note of our own: a
 * command lost because the page closed too early is then sent again on the next page.
 * A visitor known only from an email link has no stored email and is left alone.
 */
export const syncEmailitIdentity = (currentUser) =>
  quietly(() => {
    if (!isEmailitTrackingOn()) return;
    const email = currentUser?.attributes?.email?.trim().toLowerCase() || null;
    const stored = JSON.parse(window.localStorage.getItem(EMAILIT_IDENTITY_KEY))?.email || null;
    if (stored === email) return;
    if (stored) send('reset');
    if (email) send('identify', { email });
  });

export const trackListingView = (listing, rootURL) =>
  quietly(() => {
    if (isEmailitTrackingOn()) send('product', productPayload(listing, rootURL));
  });

export const trackCheckout = (listing, transaction, rootURL) =>
  quietly(() => {
    if (!isEmailitTrackingOn()) return;
    const payload = cartPayload(listing, transaction, rootURL);
    if (payload) send('cart', payload);
  });

export const trackBooking = (params) =>
  quietly(() => {
    if (!isEmailitTrackingOn()) return;
    const payload = purchasePayload(params);
    if (payload) send('purchase', payload);
  });

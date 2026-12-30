import { money } from "../sunoblack-sdk.js";
import { resolvePlace } from "../places-us.js";

/*
 * The sentence search engines and shared links show under a pool's name (its meta description): what it is, near
 * where, for how many guests and from what price, then the host's own first words. Only what the page already
 * says, so nothing is claimed that a guest won't find on it. Every pool gets one, new ones included.
 */

/** Search results cut longer ones off. */
const MOST = 158;

/**
 * The host's own words as one plain line: no web or email address, phone number, emoji or list marks.
 * @param {string} text
 */
export function plainWords(text) {
  return text
    .replace(/https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+/gi, " ")
    .replace(/\+?\d?[\s.-]?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/g, " ")
    .replace(/\p{Extended_Pictographic}|[\u200d\ufe0f\u20e3#*_~`|>•●▪✓✔★☆]|[\u{1f1e6}-\u{1f1ff}]|[\u{1f3fb}-\u{1f3ff}]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/^[\s,.;:!?–—-]+/, "")
    .trim();
}

/**
 * Lines of the host's that don't belong in a search result: another site's name, a price, a discount or a minimum
 * that may have changed, a year's notes, or a "please note".
 */
const LEFT_OUT = /swimply|airbnb|peerspace|giggster|vrbo|[$%]|\bminimum\b|\brefund|\bdeposit\b|\bnot(?:es?|ice)\s*:|\bupdated\b|\b20\d\d\b|\breviews?\b|\brestrictions?\b|\bcannot\b/i;

/**
 * The host's sentences worth showing, in their order.
 * @param {string} text
 */
function goodWords(text) {
  return text
    .split(/\n+/)
    .flatMap((line) => plainWords(line).split(/(?<=[.!?])\s+(?=["'“‘(]?[A-Z0-9])/))
    .filter((sentence) => /\p{L}{3}/u.test(sentence) && !LEFT_OUT.test(sentence))
    .map((sentence) => (/[.!?…:,;–—-]$/.test(sentence) ? sentence : `${sentence}.`))
    .join(" ");
}

/**
 * Cut at a word so it fits, with an ellipsis when something was left off.
 * @param {string} text
 * @param {number} most
 */
function cut(text, most) {
  if (text.length <= most) return text;
  const at = text.lastIndexOf(" ", most - 1);
  return `${text.slice(0, at > 0 ? at : most - 1).replace(/[\s,.;:!?&–—-]+$/, "")}…`;
}

/**
 * The hourly price in plain text, the one priceOf (ui.js) shows on the page: the fee in, and "from" when some
 * guests, options or days cost more. "" when it isn't priced by the hour or has no price.
 * @param {any} item
 */
function hourly(item) {
  if (item.catalog === true || item.unit !== "per hour") return "";
  const lowest = item.prices_by_date === true && typeof item.from_all_in_price_cents === "number" && item.from_all_in_price_cents > 0 ? item.from_all_in_price_cents : null;
  const cents = lowest ?? (typeof item.all_in_price_cents === "number" ? item.all_in_price_cents : item.price_cents);
  if (typeof cents !== "number" || cents <= 0) return "";
  const varies = (Array.isArray(item.priceVariants) && item.priceVariants.length > 1) || (Array.isArray(item.guestBands) && item.guestBands.length > 1) || item.prices_by_date === true;
  return `${varies ? "from " : ""}${money(cents, item.currency)} an hour${cents !== item.price_cents ? " with fees included" : ""}`;
}

/**
 * The description of one pool's page.
 * @param {{ description?: string, unit?: string, extendedData?: Record<string, unknown>, location?: { label?: string, lat: number, lng: number } | null }} item
 * @param {string} guests The guest limit as the page shows it, "" for none.
 */
export function poolDescription(item, guests) {
  const place = item.location ?? null;
  // The same city the public feed names, worked out from the area the page's map shows, never the address.
  const at = place === null ? null : resolvePlace(place.label ?? "", place.lat, place.lng);
  const what = item.extendedData?.has_pool === "no" ? "Private backyard space" : "Private pool";
  const near = at !== null && at.city !== null && at.stateCode !== null ? ` near ${at.city}, ${at.stateCode}` : "";
  const party = /^[1-9][0-9]*$/.test(guests) ? ` for up to ${guests} guest${guests === "1" ? "" : "s"}` : "";
  const price = hourly(item);
  const facts = `${what}${near}${party}${price === "" ? "" : `, ${price}`}.`;
  const words = goodWords(item.description ?? "");
  // A few leftover letters of the host's words would say nothing.
  const room = MOST - facts.length - 1;
  return words === "" || room < 25 ? facts : `${facts} ${cut(words, room)}`;
}

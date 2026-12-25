import { useEffect } from 'react';
import { useSelector } from 'react-redux';

import { useConfiguration } from '../../context/configurationContext';
import {
  isEmailitTrackingOn,
  syncEmailitIdentity,
  trackCheckout,
  trackListingView,
} from '../../util/emailitTracking';
import { LISTING_STATE_PUBLISHED } from '../../util/types';

/**
 * Who is browsing, once that is known. `ready` stays false while the sign-in state
 * is loading, and for an operator logged in as someone else: their clicks must not
 * be recorded as that person's.
 */
const useVisitor = () => {
  const { authInfoLoaded, isAuthenticated, isLoggedInAs } = useSelector((state) => state.auth);
  const currentUser = useSelector((state) => state.user.currentUser);
  const isKnown = authInfoLoaded && (!isAuthenticated || !!currentUser?.id);
  const ready = isEmailitTrackingOn() && isKnown && !isLoggedInAs;
  return { ready, currentUser: isAuthenticated ? currentUser : null };
};

/** Records one view of a published listing, unless the viewer is its host. */
export const EmailitListingView = ({ listing }) => {
  const { marketplaceRootURL } = useConfiguration();
  const { ready, currentUser } = useVisitor();
  const listingId = listing?.id?.uuid;
  const userId = currentUser?.id?.uuid;
  const isOwnListing = !!userId && listing?.author?.id?.uuid === userId;
  const isPublished = listing?.attributes?.state === LISTING_STATE_PUBLISHED;

  useEffect(() => {
    // The address of a private deal link holds its token, and Emailit's script
    // sends the page address with every event.
    const isDealLink = new URLSearchParams(window.location.search).has('deal');
    if (!ready || !listingId || !isPublished || isOwnListing || isDealLink) return;
    syncEmailitIdentity(currentUser);
    trackListingView(listing, marketplaceRootURL);
  }, [ready, listingId, isPublished, isOwnListing, userId]);

  return null;
};

/** Records the checkout, and records it again when the total changes. */
export const EmailitCheckout = ({ listing, transaction }) => {
  const { marketplaceRootURL } = useConfiguration();
  const { ready, currentUser } = useVisitor();
  const listingId = listing?.id?.uuid;
  const total = transaction?.attributes?.payinTotal?.amount;

  useEffect(() => {
    if (!ready || !listingId || !total) return;
    syncEmailitIdentity(currentUser);
    trackCheckout(listing, transaction, marketplaceRootURL);
  }, [ready, listingId, total, currentUser?.id?.uuid]);

  return null;
};

# Rockstar Texting chat bubble

**Status 2026-12-26: built and tested, NOT live.** Waiting on Derek.

- Appended to `/tools/cta.js` (WEST `/var/www/prnm-tools/cta.js`), which nginx loads on every page
  except the listing wizard. No image build, no container or pm2 restart.
- **Hold:** the window is Rockstar's AI assistant. In a test on 2026-12-26 it answered coverage questions
  itself. CLAUDE.md rule 8: insurance goes to Derek. Release only after the assistant hands those over
  (re-test it), or on Derek's explicit decision.
- We build the button and iframe ourselves instead of loading Rockstar's script, so no third-party
  JavaScript runs on sign-in or payment pages. Rockstar gets the page path, never the query string, and only
  when a visitor opens the chat. Colour or label changes made in Rockstar do not carry over.
- Hidden on checkout, orders, account, password and email-verification pages, and on the ccTLDs.

## Install
1. Check the live `cta.js` still has sha256 `34605dcd…70d0` (same as `ops/east/tools/cta.js`), then back it up.
2. New file = old file with the badge `0% comisión hasta 2026` changed to `0% comisión`, plus `chat-block.js`.
3. `node --check`, move into place, purge `/tools/cta.js` at Cloudflare or wait 4 h, check `/`, `/s`, a listing, `/reset-password`.
4. Mirror into `ops/east/tools/cta.js`.

Undo: restore the backup, or set `ON = false`.

Tested against live pages with the file swapped in the browser: `/`, `/s`, a listing, `/login`,
`/reset-password` at 360, 820 and 1280 px. `/s` logs the same 6 React hydration errors with and without it.

# 2026-12-23: footer year 2027 and dated host-fee wording

Derek asked for the footer to say 2027 and for the dated "0% host fee for 2026" and "0% host fees
forever" wording to go.

## Live now (database only)
- `site_footer_settings` id 1, `bottom_text` = `© 2027 PRNM CORP Riverside, Ca 92509`. Before: NULL.
- 3,961 rows in `content_pages` and 10 in `blog_posts`: the 2026 date (and "promotional") was removed
  from host-fee claims. The 0% claim itself was kept. `updated_at` was left alone.
- Every old and new value is in `seo_repair.fee2026_20261223` (`id, slug, col, old_value, new_value`;
  blog rows have `col` like `blog.%`). Undo: write `old_value` back per `id` and `col` with
  `session_replication_role = replica`.
- Checked: every row equals its `new_value`; 41 of the changed pages read live with no dated wording.
- Three facts were corrected on the way: two city pages that subtracted 10% from a 0% fee, and the
  `/p/blog` line "after the 2026 promotional period our standard host fee is just 10%".

## Not live
- fresh-web branch `seo/09-footer-2027-fee-wording` (ced0b13): comparison-page footer, `FOOTER_YEAR`,
  footer fallback, Start Hosting, Peerspace city pages. Needs a deploy.
- "Forever" wording: about 60 UK / Canada / Australia pages, `country-launch.tsx`, `home-page-winter.tsx`.
- On the marketplace server, still dated 2026: `pp-ssr/server.js` (about 2,500 public-pools pages, wording
  and footer year), `/var/www/prnm-tools/llms.txt` and `llms-full.txt`, 107 kit pages, `facts/facts.json`,
  and text/email templates (`photo-concierge/nudge.js` has an active daily cron entry).
- `/login` shows "© 2026 PRNM CORP"; its source was not traced.
- 36 Spanish host pages have wording that says hosts pay 10% or keep 90%.

## Open policy question
`/home/ubuntu/facts/FEE-REVERT-PLAYBOOK.md` (2026-07-20) says the host fee returns to 10% after
2026-12-31 with founding hosts kept at 0%. `FEE-PERMANENT-SCOPE.md` (2026-08-01) says 0% is permanent.
Derek has to say which holds before "forever" is edited or the server files are changed.

## The pages server moved
EAST (`i-060692efd53e6e853`) was stopped 2026-12-13 and terminated 2026-12-20 by the `admin` login.
fresh-web now runs on WEST beside the marketplace (`/home/ubuntu/fresh-web`, pm2, release 9b2f432, same
five local files). A final EAST snapshot exists: `snap-0fb2db84d65731d72`. `ops/east/*` tools and
`east_runx.py` still target the old instance and cannot deploy. A build on WEST shares 2 GB of memory with
the marketplace, so a page deploy now needs Derek's marketplace yes and a new procedure.

Pages were checked after the move: 0 of the 4,008 rows recorded on 2026-11-19 are missing, none was edited
in December before today, sitemaps list 9,912 URLs, and 231 sampled URLs all answered 200 with a title.

# 2026-12-25/26: "forever" removed, wrong Spanish fees fixed

Derek answered the open question on 2026-12-25: **hosts stay at 0%**. That settles the policy question above.
`FEE-REVERT-PLAYBOOK.md` on the server is out of date and must not be run.

## Live (database only)
- 264 text fields on 152 live `content_pages` rows. Undo: `seo_repair.forever_20261225`
  (`id, slug, col, old_value, new_value, applied_at`), same method as above.
- 70 UK, Canada, Australia and blog pages: "forever", "permanently", "locked in for the life of your listing"
  and similar came off the 0% host-fee claim. The 0% claim stays.
- 74 Spanish host pages: wording that said hosts pay 10% or keep 90% now says 0% and 100%, and dollar
  examples that took 10% off (for example "$1,000, you take home $900") now show the full amount.
- 8 English host pages that still mentioned a 10% fee (Elizabethton, Providence, Milton, Southfield, Zachary,
  Seguin, Mendota Heights, Tinton Falls).
- Staging functions left in `seo_repair`: `strip_forever`, `es_host_fee`, `es_host_math` (not callable by
  anon; safe to drop).

## Still not live
- fresh-web branch `seo/09-footer-2027-fee-wording` (now 0e0b867): also takes "forever" off the homepage, the
  country launch template and its FAQ. Until it is deployed, the 9 country launch pages still show "forever"
  from the template.
- The marketplace-server items listed above are unchanged.

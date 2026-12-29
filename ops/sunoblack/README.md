# Relaunch home page on Sunoblack (2026-12-29)

The .com now runs on Sunoblack. This session reaches the **Test** marketplace only; Derek promotes Test to Live.

- `pages/home.js`: `RELAUNCHING = true` shows the relaunch hero and "Here's what we're building", with the
  search, pools and how-it-works kept between them (Sunoblack's developer asked, for bookings and Google). **Undo or reopen: set it to `false`** and the old home page is back unchanged.
- `ui/prnm.js`: `launchHero()` part and its styles; `stepCards()` takes `{ numbered: false }`.
- `pages/notify.js`: `/notify`, the launch list form. Saves through `join_launch_list()` to `public.launch_list`
  (Supabase). The public key can add an address and can't read the list. It sends no email.
- Before any launch email: leave out `source = 'test'`, check the opt-out lists, and get Derek's OK for that send.
  People were promised "We'll only email you about the launch."
- Images: `launch-duo`, `launch-duo-phone` (site assets). Colours: `color.night`, `color.on-night`, `color.aqua`.
- Outbound host added: the Supabase project's.

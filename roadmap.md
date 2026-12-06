# Group practice foundation
## Consultation currency correction
- [x] Report affected rows first: 29 NGN Doctors Onlining payments, zero payout requests; defaults already ZAR.
- [x] Relabel only matching Doctors Onlining payments and ensure both defaults are ZAR; amounts and fee snapshots unchanged.
- [x] Unify money displays and derive consultation currency from doctor country, not patient location or the first payment; non-consultation reports preserve explicit currency.
- [x] Deploy explicit ZAR Paystack initialization in test/live; 64 tests pass, including both dashboard regression tests, with real public and simulated dashboard browser checks.
- [ ] Verify real signed-in checkout and bank settlement: external Supabase provides no test sign-in session; merchant ZAR acceptance is not exercised by unit tests.

## Patient booking and appointment access
- [x] Review and repair public schedule access without exposing private bookings or blocked-time notes; public blocked times are returned as start/end-only busy ranges, not full rows.
- [x] Use one server-side available-slot function across directory, profile and booking screens, with country timezone conversion and reservation/appointment conflicts.
- [x] Add appointment-scoped names/avatars and patient/guardian prescription access and controls; remove whole-profile appointment sharing.
- [x] Pass non-admin patient/doctor/anon database access and denial tests, 25 regression tests, real public browser checks and simulated patient phone/desktop prescription and slot checks.
- [ ] Verify a real signed-in patient booking and prescription journey: external unmanaged Supabase does not provide a test sign-in session.

- [x] Configure direct Paystack fee splits with approved doctor/practice recipients; split rule tests passed and direct payments excluded from manual payouts.
- [ ] Verify a real patient payment and bank settlement: external Supabase sign-in unavailable; independent doctors currently have no Paystack subaccounts.
- [x] Repair authenticated automatic doctor reminders; scheduled runs and delivery confirmations verified for four incomplete doctors.
- [x] Align scheduling completion checks; six reminder regression tests passed and app checks succeeded (external Supabase admin UI testing unavailable).
- [x] Extend existing practice schema and secure practice-admin access without changing cash booking.
- [x] Add practice details and doctor membership dashboard with role-based navigation.
- [x] Add doctor regulatory profile fields and validate the requested rules.
- [x] Verify signed-out navigation, four tests, successful app checks and schema; authenticated end-to-end checks unavailable for external unmanaged Supabase.

# Solo practice medical aid setup
- [x] Replace group-only labels with practice labels and expose solo-owner registration and medical aid settings.
- [x] Preserve existing approvals, team relationships and payout routing; solo registration/save/reload verified with synthetic phone/desktop tests. Real signed-in checks remain unavailable for external unmanaged Supabase.
- [x] Rechecked solo registration from dashboard/menu, saved settings, team and earnings on phone/desktop in light/dark mode; repaired duplicate notification subscriptions encountered when opening the menu.

# Practice pre-phase review
- [x] Document live practice schema, policies, enums and payout relationships.
- [x] Verify the five group-practice security-definer functions and fix unsafe access; executed database denial tests and four frontend tests.
- [x] Public-logo migration superseded: user requests private group-practice-logos with authenticated reads.
- [x] Confirm existing administrator assignment control and document how to use it; real-account browser checks unavailable with external unmanaged Supabase.

# Phase 6A fix
- [x] Audit currency counts and live Paystack currency; ZAR defaults changed without modifying existing rows.
- [x] Harden definer view and function grants; report 118 remaining findings; leave no-policy table unchanged.
- [x] Add platform-admin-only administrator removal with last-link role cleanup; rollback-only database tests passed.
- [x] Distinguish practice dashboard navigation labels.
- [x] Confirm authenticated private logo reads without widening writes; public browser and four unit tests passed; signed-in end-to-end checks unavailable for external unmanaged Supabase.

# Current-consultation medical history
- [x] Add audited, treating-doctor-only access to previous consultations without widening direct record access; private reader and public invoker entry point introduce no new security warnings.
- [x] Show history automatically during consultations and keep dependent records separate; uploaded documents still require explicit sharing.
- [x] Verify access boundaries with rollback-only database checks and 34 passing app tests; synthetic phone/desktop displays and access removal passed with no runtime errors. Real signed-in consultation checks remain unavailable for external unmanaged Supabase.
- [x] Check full doctor-dashboard appointment lists and consultation routes with three synthetic patients in light/dark themes at 390px/1280px widths; inspect every prior consultation, medicine and prescription, open each patient's prescription form, switch chat, and confirm completion removes history. Corrected floating-help obstruction, dark warning contrast and clipped phone call controls; 34 tests pass. Real-account end-to-end verification remains unavailable for external unmanaged Supabase.

## Wallet fee transparency
- [x] Report active default/founding plans and Paystack gateway payer before changes.
- [x] Restore requested fixed bands and 3% gateway estimate without changing settlement routing or historical payments.
- [x] Replace fee examples and founding labels with active-plan calculations; 84 tests pass and simulated standard/founding Wallet checks passed. Real signed-in checks unavailable for user-managed Supabase.

# Doctor booking options and direct settlement
- [x] Add server-side card/medical-aid booking eligibility and use it consistently in directory, profiles, booking and co-payment flows.
- [x] Enforce active Paystack subaccount and platform fee on every card initialization; audited 33 historical initializations without subaccounts (11 successful, 22 expired) without altering payments.
- [x] Validate bank accounts with Paystack, automate subaccount creation on approval, and update existing subaccounts after approved bank changes; Paystack errors reach the admin/doctor UI.
- [x] Add admin booking-status badges/reasons and a doctor go-live checklist for both payment paths.
- [x] Verify anonymous booking options and Coming soon/no-book behavior on directory and profile, 96 app tests, type checks and builds; all three current public doctors correctly show Coming soon until one payment path is configured.
- [ ] Exercise real signed-in patient/admin journeys and real Paystack resolve/create/update/settlement calls: external Supabase test sessions and safe live bank/payment fixtures are unavailable; no real bank details or payments were changed.

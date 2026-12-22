# Current tasks
- Real signed-in dependant editing and medical-aid saves remain blocked by unavailable external Supabase test sessions; simulated browser, birthday-rule and rollback-only permission tests passed.
- Real signed-in patient identity submission and under-review refresh remain blocked by unavailable external Supabase test sessions; simulated browser and rolled-back patient-permission database checks passed.
- Real signed-in practice registration and admin follow-up checks remain blocked by unavailable external Supabase test sessions; simulated browser and temporary-record rule checks passed.
- Real signed-in doctor/admin HPCSA save and approval checks remain blocked by unavailable external Supabase test sessions.
- Real signed-in patient booking, prescription and payment journeys remain blocked by unavailable external Supabase test sessions.
- Real Paystack bank resolution, subaccount updates and bank settlement checks remain blocked by safe live bank/payment fixtures and test sessions.

- Real signed-in availability saves and patient booking-screen checks remain blocked by unavailable external Supabase test sessions; simulated browser, public slot RPC and rolled-back database rule tests passed.
- Real signed-in checks of the new Appointments tab (reschedule, cancel, no-show report, live call marking) remain blocked by unavailable test sessions; simulated browser and rolled-back database rule tests passed.
- Refunds are still issued by hand: admins get an in-app "Refund to review" alert, and "Refunded" shows once a payment is marked refunded.
- Real signed-in check of the regrouped nine-tab doctor dashboard remains blocked by unavailable test sessions.
- Real signed-in checks of practice payouts (join, invite, leave, a live card payment recording its payout target) remain blocked by unavailable test sessions; simulated browser and rolled-back database rule tests passed.
- Real signed-in check of the admin Demo Data section and a real "Clear demo transactions" run remain untested with a live admin session; simulated browser and rolled-back database rule tests passed. Demo Health still holds its existing Paystack payout account.

- Real signed-in Auth ban/anonymisation and empty-account hard deletion remain unchecked without a disposable external Supabase test session; rollback-only retention/permission tests, simulated admin-screen checks and all 233 unit tests passed.

- Before copying/rebuilding this database from migration history, remove or squash the already-applied rollback-test migration 20261222032722 through a supported migration-history maintenance process: it requires production demo fixtures. It does not affect this existing connected database.

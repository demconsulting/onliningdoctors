# Architecture rules
- Consultation Paystack initialization must send the approved payout target and server-resolved fixed platform fee as transaction_charge, with the main account bearing gateway fees; preserve the fee snapshot on callbacks and exclude these payments from manual withdrawals to avoid duplicate payouts.
- Extend existing practice tables additively; never replace the legacy team, approval or payout relationships because cash booking must remain compatible.
- The separate group-practice dashboard uses scoped practice-admin assignments and role-checked RPCs; keep the existing practice financial dashboard independent.
- HPCSA and individual BHF columns are generated aliases of existing license/BHF fields; edit the source fields to preserve identity approval and avoid diverging credentials.
- Booking-directory RPCs return only active, non-banking practice/member fields rather than granting all authenticated users access to sensitive legacy rows.
- Foundation doctor membership does not mutate doctors.practice_id or payout approval; legacy owner approval continues governing cash settlement.
- Practice logos use private storage with authenticated reads, signed URLs and practice-scoped write policies to keep clinical assets separate.
- Practice administrator links are created or changed only by platform admins; a global practice_admin role alone never authorizes a practice, and the legacy payout-manager relationships remain separate.
- Practice administrator listing and removal use platform-admin-checked RPCs; removal cleans up the role only after the final link and serializes against assignment.
- Public doctor-directory consumers use an allowlisted RPC because the invoker view must not bypass restricted doctor/profile RLS or expose banking fields.- Saved patient medical aid rows are owner-only (patient, or guardian for dependants) plus platform-admin read; verification fields are trigger-protected so patients cannot self-verify, and doctor/practice access must be added via explicit scoped policies.
- Main-member medical aid updates synchronise scheme, plan and membership number to every same-scheme dependant in the database; preserve dependant code, consent and independent schemes so booking never submits a stale copy.
- The doctor role is granted only by the doctors.is_verified trigger; pending applicants are recognised by their doctors row (hasDoctorAccount) so onboarding works without doctor privileges.
- Doctor reminder processing uses shared checklist rules and service-role-only cron repair; never authorize scheduled email sends with the public anon key.
- Cross-doctor consultation history must use an audited appointment-scoped RPC that verifies the treating doctor and consultation time window; never widen direct clinical-table reads or mix a guardian's history with a dependent's records.
- Do not mount the floating support assistant on consultation routes or the doctor dashboard because it obscures clinical records and competes with consultation chat.
- Solo-owner registration uses the existing practice setup/settings and owner-scoped policies; keep the assigned-administrator dashboard separate so medical aid setup does not change payout authorization.
- All patient-facing available times use list_available_doctor_slots; resolve weekly hours in the doctor's country timezone and remove appointments, live reservations and blocks server-side so RLS never changes the slot list.
- Appointment display names and avatars use an appointment-scoped allowlisted RPC, including dependants; never widen full-profile access to fix missing names. Blocked-time notes remain staff-private; public consumers get only busy ranges.
- Monetary displays use src/lib/currency formatCurrency with the doctor's country for consultations and explicit stored/report currency for non-consultation reports; formatting never converts values. Doctors Onlining Paystack initialization explicitly sends ZAR in test and live modes with no fallback.

- Fee explanations read the effective active plan via get_my_fee_settings (founding priority); Paystack previews use calculateDirectSettlement because the main account bears gateway charges, while historical transaction snapshots remain authoritative.
- Display every stored UTC instant through src/lib/datetime (Africa/Johannesburg, labelled SAST); slots are generated server-side every 30 minutes aligned to :00/:30 so booking, directory, calendar, emails and prescriptions agree.

- Doctor-name normalization and formatDoctorName live in supabase/functions/_shared/doctorName.ts, re-exported by src/lib/doctorName.ts; use this pure implementation in web and email code so titles appear once. Database triggers normalize future doctor registrations and approved name changes without changing patient names.
- src/lib/doctorTitles.ts resolves saved titles with the existing authorized client for admin presentation; never widen profile or doctor permissions for name formatting.
- Practice registration derives read-only owner identity from the verified doctor; preserve legacy practice number/BHF columns and use the BHF value for both unless a separate number is supplied.
- South African bank controls share src/lib/southAfricanBanks.ts and BankSelect; universal EFT branch codes are not Paystack provider codes, which remain server-resolved.
- Admin owner/practice comparisons use existing authorized doctor/practice reads, mask account numbers and flag deliberate bank differences without automatically changing saved data.

- Weekly availability saves use the owner-scoped transactional save RPC and database exclusion constraint; frontend day validation shares availabilityValidation.ts so failed saves preserve schedules and concurrent writes cannot overlap. Visit duration stays independent of booking start spacing.
- Doctor overview completion is capped below 90% without active weekly availability, and missing availability remains visible among next actions.
- Patient booking choices (people, bookable specialties, fee summary) come from src/lib/bookingFlow.ts and render through BookingSummaryCard in both the dashboard booking form and QuickBookDrawer, so the two entry points cannot disagree on totals or duplicates.
- Navigation buttons use <Button asChild><Link/></Button>; never nest a button inside a link because the click is unreliable.
- Appointment status wording comes only from supabase/functions/_shared/appointmentStatus.ts (re-exported by src/lib/appointmentStatus.ts); every patient, doctor, admin and assistant surface labels through it so raw stored values never reach the screen.
- Patient appointment limits (refund notice, join window, no-show window, incomplete bookings) live in src/lib/appointmentRules.ts and are re-enforced by the reschedule_appointment and report_doctor_no_show RPCs; change both together.
- appointments.cancelled_by, cancelled_at and call_connected_at are stamped by guard_appointment_update and the appointment RPCs (transaction-local app.appointment_action); clients never write them, so "who cancelled" cannot be spoofed.

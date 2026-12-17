-- Run through the migration tool. Everything, including the cleared demo transactions, is rolled back.
DO $tests$
DECLARE
  admin_id uuid;
  demo_doctor uuid;
  real_doctor uuid;
  real_patient uuid;
  demo_practice uuid;
  before_real_appts int;
  before_real_payments int;
  before_users int;
  result jsonb;
  listed jsonb;
  n int;
  old_claims text := current_setting('request.jwt.claims', true);
BEGIN
  SELECT user_id INTO admin_id FROM public.user_roles WHERE role = 'platform_admin' LIMIT 1;
  SELECT d.profile_id INTO demo_doctor FROM public.doctors d JOIN public.profiles p ON p.id = d.profile_id WHERE p.demo_user OR p.test_user LIMIT 1;
  SELECT d.profile_id INTO real_doctor FROM public.doctors d WHERE NOT private.is_demo_doctor(d.profile_id) AND d.is_verified LIMIT 1;
  SELECT r.user_id INTO real_patient FROM public.user_roles r WHERE r.role = 'patient' AND NOT public.is_test_or_demo_user(r.user_id) LIMIT 1;
  SELECT id INTO demo_practice FROM public.practices WHERE is_demo LIMIT 1;
  IF admin_id IS NULL OR demo_doctor IS NULL OR real_doctor IS NULL OR real_patient IS NULL OR demo_practice IS NULL THEN
    RAISE EXCEPTION 'Demo fixtures unavailable';
  END IF;
  BEGIN
    -- A real booking and payment that must survive the clear.
    INSERT INTO public.appointments (id, patient_id, doctor_id, scheduled_at, status)
    VALUES ('00000000-0000-4000-8000-00000000d001', real_patient, real_doctor, now() + interval '3 days', 'confirmed');
    INSERT INTO public.payments (id, appointment_id, patient_id, doctor_id, amount, currency, status)
    VALUES ('00000000-0000-4000-8000-00000000d002', '00000000-0000-4000-8000-00000000d001', real_patient, real_doctor, 400, 'ZAR', 'success');
    -- A real patient's payment that was routed to a demo practice counts as demo.
    INSERT INTO public.payments (id, patient_id, doctor_id, amount, currency, status, payout_target_type, payout_practice_id, payout_practice_name)
    VALUES ('00000000-0000-4000-8000-00000000d003', real_patient, real_doctor, 400, 'ZAR', 'success', 'practice', demo_practice, 'Demo');

    SELECT count(*) INTO before_real_appts FROM public.appointments a WHERE NOT private.is_demo_transaction(a.patient_id, a.doctor_id, NULL);
    SELECT count(*) INTO before_real_payments FROM public.payments p WHERE NOT private.is_demo_transaction(p.patient_id, p.doctor_id, p.payout_practice_id);
    SELECT count(*) INTO before_users FROM public.profiles;

    -- Demo doctors are hidden from the public directory.
    IF EXISTS (SELECT 1 FROM public.list_public_doctors() d WHERE private.is_demo_doctor(d.profile_id)) THEN
      RAISE EXCEPTION 'Demo doctors must not appear in the public directory';
    END IF;

    -- Demo doctors cannot request payouts.
    BEGIN
      INSERT INTO public.payout_requests (doctor_id, amount, currency, status, payment_ids) VALUES (demo_doctor, 100, 'ZAR', 'pending', '{}');
      RAISE EXCEPTION 'A demo doctor payout request must be refused';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'Demo and test accounts cannot request payouts%' THEN RAISE; END IF;
    END;
    -- Demo payments cannot enter a real doctor's payout.
    BEGIN
      INSERT INTO public.payout_requests (doctor_id, amount, currency, status, payment_ids)
      VALUES (real_doctor, 100, 'ZAR', 'pending', ARRAY['00000000-0000-4000-8000-00000000d003'::uuid]);
      RAISE EXCEPTION 'A demo payment must be refused in a payout';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE '%cannot be included%' THEN RAISE; END IF;
    END;

    -- A practice owner cannot change the demo flag.
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', (SELECT owner_id FROM public.practices WHERE id = demo_practice), 'role', 'authenticated')::text, true);
    UPDATE public.practices SET is_demo = false WHERE id = demo_practice;
    IF NOT (SELECT is_demo FROM public.practices WHERE id = demo_practice) THEN RAISE EXCEPTION 'Only admins may change the demo flag'; END IF;

    -- A patient cannot list or clear demo data.
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', real_patient, 'role', 'authenticated')::text, true);
    BEGIN
      PERFORM public.admin_clear_demo_transactions();
      RAISE EXCEPTION 'Non-admins must not clear demo transactions';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- The admin sees the list and clears only demo transactions.
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
    listed := public.admin_demo_records();
    IF (listed->'counts'->>'appointments')::int = 0 OR jsonb_array_length(listed->'practices') = 0 THEN RAISE EXCEPTION 'Demo records must be listed: %', listed; END IF;
    result := public.admin_clear_demo_transactions();
    IF (result->>'appointments')::int <> (listed->'counts'->>'appointments')::int
       OR (result->>'payments')::int <> (listed->'counts'->>'payments')::int
       OR (result->>'notifications')::int <> (listed->'counts'->>'notifications')::int THEN
      RAISE EXCEPTION 'Cleared % but the list promised %', result, listed->'counts';
    END IF;

    SELECT count(*) INTO n FROM public.appointments; IF n <> before_real_appts THEN RAISE EXCEPTION 'Real appointments changed: % vs %', n, before_real_appts; END IF;
    SELECT count(*) INTO n FROM public.payments; IF n <> before_real_payments THEN RAISE EXCEPTION 'Real payments changed: % vs %', n, before_real_payments; END IF;
    SELECT count(*) INTO n FROM public.profiles; IF n <> before_users THEN RAISE EXCEPTION 'Users must not be deleted'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.payments WHERE id = '00000000-0000-4000-8000-00000000d002') THEN RAISE EXCEPTION 'The real payment must survive'; END IF;
    IF EXISTS (SELECT 1 FROM public.payments WHERE id = '00000000-0000-4000-8000-00000000d003') THEN RAISE EXCEPTION 'The demo-practice payment must be cleared'; END IF;
    IF EXISTS (SELECT 1 FROM public.notifications nt WHERE public.is_test_or_demo_user(nt.user_id)) THEN RAISE EXCEPTION 'Demo notifications must be cleared'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.practices WHERE id = demo_practice) THEN RAISE EXCEPTION 'Demo practices must be kept'; END IF;

    RAISE EXCEPTION USING ERRCODE = 'ZX001', MESSAGE = 'Demo record tests passed; rolling back';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN
    RAISE NOTICE 'Demo record tests passed; everything rolled back';
  END;
  PERFORM set_config('request.jwt.claims', coalesce(old_claims, ''), true);
END;
$tests$;

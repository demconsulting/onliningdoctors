ALTER TABLE public.practices ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS practices_is_demo_idx ON public.practices (id) WHERE is_demo;

-- ---------- helpers ----------
CREATE OR REPLACE FUNCTION private.is_demo_practice(_practice uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.practices WHERE id = _practice AND is_demo);
$$;

CREATE OR REPLACE FUNCTION private.is_demo_doctor(_profile uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.is_test_or_demo_user(_profile)
      OR EXISTS (SELECT 1 FROM public.doctors d JOIN public.practices pr ON pr.id = d.practice_id
                 WHERE d.profile_id = _profile AND pr.is_demo);
$$;

CREATE OR REPLACE FUNCTION private.is_demo_transaction(_patient uuid, _doctor uuid, _practice uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.is_test_or_demo_user(_patient) OR private.is_demo_doctor(_doctor) OR private.is_demo_practice(_practice);
$$;

CREATE OR REPLACE FUNCTION private.is_demo_referral(_referrer uuid, _referred uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.is_test_or_demo_user(_referrer) OR public.is_test_or_demo_user(_referred);
$$;

CREATE OR REPLACE FUNCTION private.can_see_demo()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.is_test_or_demo_user(auth.uid()) OR public.is_platform_admin(auth.uid()));
$$;

-- Server-only check used before any Paystack call.
CREATE OR REPLACE FUNCTION public.is_demo_payment_party(_patient uuid, _doctor uuid, _practice uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT private.is_demo_transaction(_patient, _doctor, _practice);
$$;
REVOKE ALL ON FUNCTION public.is_demo_payment_party(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_demo_payment_party(uuid, uuid, uuid) TO service_role;

-- ---------- only admins set the flag ----------
CREATE OR REPLACE FUNCTION private.guard_practice_demo_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_platform_admin(auth.uid()) THEN NEW.is_demo := false; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_practice_demo_insert ON public.practices;
CREATE TRIGGER guard_practice_demo_insert BEFORE INSERT ON public.practices
FOR EACH ROW EXECUTE FUNCTION private.guard_practice_demo_insert();

-- ---------- patch existing functions in place ----------
DO $patch$
DECLARE
  step record;
  def text;
  patched text;
BEGIN
  FOR step IN
    SELECT * FROM (VALUES
      (1, 'public.guard_practice_privileged_fields()', 'NEW.status := OLD.status;', E'NEW.status := OLD.status;\n  NEW.is_demo := OLD.is_demo;'),
      (2, 'public.list_public_doctors()', 'WHERE d.is_verified IS TRUE AND d.is_suspended IS FALSE', 'WHERE d.is_verified IS TRUE AND d.is_suspended IS FALSE AND (NOT private.is_demo_doctor(d.profile_id) OR private.can_see_demo())'),
      (3, 'public.group_practice_directory()', 'FROM public.practices WHERE is_active)', 'FROM public.practices WHERE is_active AND (NOT is_demo OR private.can_see_demo()))'),
      (4, 'public.admin_doctor_success_list()', 'FROM appointments a GROUP BY a.doctor_id', 'FROM appointments a WHERE NOT private.is_demo_transaction(a.patient_id, a.doctor_id, NULL) GROUP BY a.doctor_id'),
      (5, 'public.admin_doctor_success_list()', 'LEFT JOIN consult c ON c.pid = d.profile_id', E'LEFT JOIN consult c ON c.pid = d.profile_id\n  WHERE NOT private.is_demo_doctor(d.profile_id)'),
      (6, 'public.admin_first_consultation_pending()', 'WHERE d.is_verified=true AND d.is_suspended=false AND NOT EXISTS', 'WHERE d.is_verified=true AND d.is_suspended=false AND NOT private.is_demo_doctor(d.profile_id) AND NOT EXISTS'),
      (7, 'public.admin_recruitment_funnel()', 'WHERE d.is_suspended = false', 'WHERE d.is_suspended = false AND NOT private.is_demo_doctor(d.profile_id)'),
      (8, 'public.admin_recruitment_funnel()', $$a.doctor_id = d.profile_id AND a.status = 'completed'$$, $$a.doctor_id = d.profile_id AND a.status = 'completed' AND NOT private.is_demo_transaction(a.patient_id, a.doctor_id, NULL)$$),
      (9, 'public.admin_top_referrers(integer)', 'GROUP BY r.referrer_id, p.full_name, p.email, r.referrer_type', 'WHERE NOT private.is_demo_referral(r.referrer_id, r.referred_id) GROUP BY r.referrer_id, p.full_name, p.email, r.referrer_type'),
      (10, 'public.admin_top_referrers_by_type(referral_user_type, integer)', 'WHERE r.referrer_type=_role', 'WHERE r.referrer_type=_role AND NOT private.is_demo_referral(r.referrer_id, r.referred_id)'),
      (11, 'public.admin_top_referrers_by_type(referral_user_type, integer)', $$py.status='paid'$$, $$py.status='paid' AND NOT private.is_demo_transaction(py.patient_id, py.doctor_id, py.payout_practice_id)$$),
      (12, 'public.admin_referrer_lifetime_value(uuid)', $$py.status='paid'$$, $$py.status='paid' AND NOT private.is_demo_transaction(py.patient_id, py.doctor_id, py.payout_practice_id)$$),
      (13, 'public.admin_referrer_lifetime_value(uuid)', $$a.status='completed'$$, $$a.status='completed' AND NOT private.is_demo_transaction(a.patient_id, a.doctor_id, NULL)$$),
      (14, 'public.admin_mark_payout_paid(uuid, text)', $$IF NOT FOUND THEN RAISE EXCEPTION 'Ledger entry not found'; END IF;$$, $$IF NOT FOUND THEN RAISE EXCEPTION 'Ledger entry not found'; END IF;
  IF public.is_test_or_demo_user(v_l.user_id) THEN RAISE EXCEPTION 'Demo and test accounts cannot be paid'; END IF;$$)
    ) AS t(ord, fn, old_text, new_text) ORDER BY ord
  LOOP
    def := pg_get_functiondef(step.fn::regprocedure);
    IF position(step.new_text IN def) > 0 THEN CONTINUE; END IF;
    IF position(step.old_text IN def) = 0 THEN
      RAISE EXCEPTION 'Patch % for % did not match', step.ord, step.fn;
    END IF;
    patched := replace(def, step.old_text, step.new_text);
    EXECUTE patched;
  END LOOP;
END $patch$;

CREATE OR REPLACE FUNCTION public.admin_referral_overview()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.has_role(auth.uid(),'admin'::app_role) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN (
    WITH r AS (SELECT * FROM public.referrals x WHERE NOT private.is_demo_referral(x.referrer_id, x.referred_id)),
         l AS (SELECT * FROM public.referral_rewards_ledger x WHERE NOT public.is_test_or_demo_user(x.user_id))
    SELECT jsonb_build_object(
      'total_referrals',(SELECT count(*) FROM r),
      'doctor_referrals',(SELECT count(*) FROM r WHERE referrer_type='doctor'),
      'patient_referrals',(SELECT count(*) FROM r WHERE referrer_type='patient'),
      'conversion_pct',(SELECT CASE WHEN count(*)=0 THEN 0 ELSE round(100.0*count(*) FILTER (WHERE status IN ('eligible','approved','paid'))::numeric/count(*)::numeric,1) END FROM r),
      'pending_rewards',COALESCE((SELECT sum(amount) FROM l WHERE status IN ('pending','approved')),0),
      'paid_rewards',COALESCE((SELECT sum(amount) FROM l WHERE status='paid'),0),
      'fraud_flags',(SELECT count(*) FROM public.referral_fraud_flags WHERE resolved=false),
      'eligible_pending_approval',(SELECT count(*) FROM r WHERE status='eligible')
    )
  );
END $function$;

CREATE OR REPLACE FUNCTION public.guard_direct_settlement_payout()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' AND private.is_demo_doctor(NEW.doctor_id) THEN
    RAISE EXCEPTION 'Demo and test accounts cannot request payouts';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.id = ANY(NEW.payment_ids)
      AND (p.metadata->>'settlement_mode' = 'paystack_split'
           OR p.metadata->'metadata'->>'settlement_mode' = 'paystack_split')
  ) THEN
    RAISE EXCEPTION 'Payments split directly by Paystack cannot be included in a manual payout';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payments p WHERE p.id = ANY(NEW.payment_ids) AND p.payout_target_type = 'practice') THEN
    RAISE EXCEPTION 'Consultations paid to a practice cannot be included in a doctor''s payout';
  END IF;
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.payments p WHERE p.id = ANY(NEW.payment_ids)
       AND private.is_demo_transaction(p.patient_id, p.doctor_id, p.payout_practice_id)) THEN
    RAISE EXCEPTION 'Demo payments cannot be included in a payout';
  END IF;
  RETURN NEW;
END $function$;

-- ---------- admin: list demo records ----------
CREATE OR REPLACE FUNCTION private.admin_demo_records()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'users', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'full_name', p.full_name, 'email', p.email,
        'is_doctor', EXISTS (SELECT 1 FROM public.doctors d WHERE d.profile_id = p.id),
        'flag', CASE WHEN p.demo_user THEN 'demo' ELSE 'test' END) ORDER BY p.full_name), '[]'::jsonb)
      FROM public.profiles p WHERE public.is_test_or_demo_user(p.id)),
    'practices', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', pr.id, 'name', coalesce(pr.practice_name, pr.name), 'status', pr.status) ORDER BY pr.practice_name), '[]'::jsonb)
      FROM public.practices pr WHERE pr.is_demo),
    'doctor_ids', (SELECT coalesce(jsonb_agg(d.profile_id), '[]'::jsonb) FROM public.doctors d WHERE private.is_demo_doctor(d.profile_id)),
    'counts', jsonb_build_object(
      'appointments', (SELECT count(*) FROM public.appointments a WHERE private.is_demo_transaction(a.patient_id, a.doctor_id, NULL)),
      'payments', (SELECT count(*) FROM public.payments p WHERE private.is_demo_transaction(p.patient_id, p.doctor_id, p.payout_practice_id)
                     OR p.appointment_id IN (SELECT a.id FROM public.appointments a WHERE private.is_demo_transaction(a.patient_id, a.doctor_id, NULL))),
      'notifications', (SELECT count(*) FROM public.notifications n WHERE public.is_test_or_demo_user(n.user_id))
    )
  );
END $$;

CREATE OR REPLACE FUNCTION public.admin_demo_records()
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT private.admin_demo_records(); $$;
REVOKE ALL ON FUNCTION public.admin_demo_records() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_demo_records() TO authenticated;

-- ---------- admin: clear demo transactions ----------
CREATE OR REPLACE FUNCTION private.admin_clear_demo_transactions()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_appts uuid[];
  v_payments int;
  v_appointments int;
  v_notifications int;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(array_agg(a.id), '{}') INTO v_appts
  FROM public.appointments a WHERE private.is_demo_transaction(a.patient_id, a.doctor_id, NULL);

  DELETE FROM public.payments p
  WHERE private.is_demo_transaction(p.patient_id, p.doctor_id, p.payout_practice_id) OR p.appointment_id = ANY(v_appts);
  GET DIAGNOSTICS v_payments = ROW_COUNT;

  -- Records that only exist because of those appointments.
  DELETE FROM public.document_sharing WHERE appointment_id = ANY(v_appts);
  DELETE FROM public.reviews WHERE appointment_id = ANY(v_appts);
  DELETE FROM public.webrtc_signaling_messages WHERE appointment_id = ANY(v_appts);
  DELETE FROM public.slot_reservations WHERE appointment_id = ANY(v_appts);
  DELETE FROM public.referral_reward_calculations WHERE appointment_id = ANY(v_appts);

  DELETE FROM public.appointments WHERE id = ANY(v_appts);
  GET DIAGNOSTICS v_appointments = ROW_COUNT;
  DELETE FROM public.medical_aid_requests WHERE appointment_id = ANY(v_appts);

  DELETE FROM public.notifications n WHERE public.is_test_or_demo_user(n.user_id);
  GET DIAGNOSTICS v_notifications = ROW_COUNT;

  v_result := jsonb_build_object('appointments', v_appointments, 'payments', v_payments, 'notifications', v_notifications);
  INSERT INTO public.audit_logs (user_id, action, table_name, record_id, details)
  VALUES (auth.uid(), 'clear_demo_transactions', 'appointments', auth.uid()::text, v_result);
  RETURN v_result;
END $$;

CREATE OR REPLACE FUNCTION public.admin_clear_demo_transactions()
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT private.admin_clear_demo_transactions(); $$;
REVOKE ALL ON FUNCTION public.admin_clear_demo_transactions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_clear_demo_transactions() TO authenticated;
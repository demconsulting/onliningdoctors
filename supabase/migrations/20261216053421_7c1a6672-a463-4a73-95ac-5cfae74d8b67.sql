-- 1. Payout target snapshot on each payment -------------------------------------------------
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS payout_target_type text,
  ADD COLUMN IF NOT EXISTS payout_practice_id uuid,
  ADD COLUMN IF NOT EXISTS payout_practice_name text,
  ADD COLUMN IF NOT EXISTS payout_subaccount_code text;

ALTER TABLE public.payments ADD CONSTRAINT payments_payout_target_check CHECK (
  payout_target_type IS NULL
  OR (payout_target_type = 'doctor' AND payout_practice_id IS NULL)
  OR (payout_target_type = 'practice' AND payout_practice_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS payments_payout_practice_idx
  ON public.payments (payout_practice_id, paid_at) WHERE payout_practice_id IS NOT NULL;

ALTER TABLE public.payments DISABLE TRIGGER update_payments_updated_at;
UPDATE public.payments pay
SET payout_target_type = 'practice',
    payout_practice_id = pr.id,
    payout_practice_name = pr.practice_name,
    payout_subaccount_code = CASE WHEN left(pay.metadata->>'subaccount', 5) = 'ACCT_' THEN pay.metadata->>'subaccount' END
FROM public.doctors d
JOIN public.practices pr ON pr.id = d.practice_id AND pr.status = 'approved'
WHERE pay.doctor_id = d.profile_id
  AND d.practice_approval_status = 'approved'
  AND pay.business_unit = 'doctorsonlining'
  AND pay.payout_target_type IS NULL;
UPDATE public.payments pay
SET payout_target_type = 'doctor',
    payout_subaccount_code = CASE WHEN left(pay.metadata->>'subaccount', 5) = 'ACCT_' THEN pay.metadata->>'subaccount' END
WHERE pay.business_unit = 'doctorsonlining' AND pay.doctor_id IS NOT NULL AND pay.payout_target_type IS NULL;
ALTER TABLE public.payments ENABLE TRIGGER update_payments_updated_at;

CREATE OR REPLACE FUNCTION private.freeze_payment_payout_target()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF OLD.payout_target_type IS NOT NULL THEN
    NEW.payout_target_type := OLD.payout_target_type;
    NEW.payout_practice_id := OLD.payout_practice_id;
    NEW.payout_practice_name := OLD.payout_practice_name;
    NEW.payout_subaccount_code := OLD.payout_subaccount_code;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER freeze_payment_payout_target BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION private.freeze_payment_payout_target();

ALTER TABLE public.practice_members ADD COLUMN IF NOT EXISTS invited_at timestamptz;

-- 2. Where a doctor's new payments settle ---------------------------------------------------
DROP FUNCTION public.get_doctor_payout_target(uuid);
CREATE FUNCTION public.get_doctor_payout_target(_doctor_id uuid)
RETURNS TABLE(practice_type text, subaccount_code text, hpcsa_number text, bhf_number text, practice_number text, practice_name text, doctor_name text, is_ready boolean, target_type text, practice_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT
    CASE WHEN m.is_member THEN 'group_member' ELSE 'independent' END,
    CASE WHEN m.is_member THEN pr.paystack_subaccount_code ELSE d.paystack_subaccount_code END,
    d.license_number,
    COALESCE(NULLIF(btrim(d.bhf_number), ''), CASE WHEN m.is_member THEN NULLIF(btrim(pr.bhf_number), '') END),
    CASE WHEN m.is_member THEN pr.practice_number END,
    CASE WHEN m.is_member THEN pr.practice_name END,
    p.full_name,
    COALESCE(CASE WHEN m.is_member
      THEN COALESCE(pr.is_payout_verified, false) AND left(pr.paystack_subaccount_code, 5) = 'ACCT_'
      ELSE d.is_verified AND COALESCE(d.is_payout_verified, false) AND left(d.paystack_subaccount_code, 5) = 'ACCT_' END, false),
    CASE WHEN m.is_member THEN 'practice' ELSE 'doctor' END,
    CASE WHEN m.is_member THEN pr.id END
  FROM public.doctors d
  LEFT JOIN public.practices pr ON pr.id = d.practice_id
  LEFT JOIN public.profiles p ON p.id = d.profile_id
  CROSS JOIN LATERAL (
    SELECT COALESCE(d.practice_id IS NOT NULL AND d.practice_approval_status = 'approved' AND pr.status = 'approved', false) AS is_member
  ) m
  WHERE d.profile_id = _doctor_id;
$$;
REVOKE ALL ON FUNCTION public.get_doctor_payout_target(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_doctor_payout_target(uuid) TO service_role;

-- 3. practice_type is derived from the approved link ----------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_doctor_practice_structure()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.practice_id IS NULL AND NEW.practice_approval_status IS DISTINCT FROM 'rejected' THEN
    NEW.practice_approval_status := NULL;
  END IF;
  NEW.practice_type := CASE
    WHEN NEW.practice_id IS NOT NULL AND NEW.practice_approval_status = 'approved' THEN 'group_member'
    ELSE 'independent' END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_enforce_doctor_practice_structure ON public.doctors;
CREATE TRIGGER trg_enforce_doctor_practice_structure BEFORE INSERT OR UPDATE ON public.doctors
  FOR EACH ROW EXECUTE FUNCTION public.enforce_doctor_practice_structure();

CREATE OR REPLACE FUNCTION public.guard_doctor_privileged_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR has_role(uid, 'admin'::app_role) OR has_role(uid, 'super_admin'::app_role) OR has_role(uid, 'platform_admin'::app_role) THEN RETURN NEW; END IF;
  NEW.profile_id := OLD.profile_id;
  NEW.is_verified := OLD.is_verified;
  NEW.is_suspended := OLD.is_suspended;
  NEW.suspension_reason := OLD.suspension_reason;
  NEW.rating := OLD.rating;
  NEW.total_reviews := OLD.total_reviews;
  NEW.is_founding_doctor := OLD.is_founding_doctor;
  NEW.founding_status := OLD.founding_status;
  NEW.founding_doctor_since := OLD.founding_doctor_since;
  NEW.founding_expiry := OLD.founding_expiry;
  NEW.founding_pricing_plan_id := OLD.founding_pricing_plan_id;
  NEW.founding_locked := OLD.founding_locked;
  NEW.founding_tier := OLD.founding_tier;
  NEW.founding_sequence := OLD.founding_sequence;
  NEW.fee_settings_id := OLD.fee_settings_id;
  NEW.assigned_business_developer := OLD.assigned_business_developer;
  NEW.recruitment_source := OLD.recruitment_source;
  -- Practice links change only through the practice functions, which set this transaction-local flag.
  IF COALESCE(current_setting('app.practice_link', true), '') <> 'on' THEN
    NEW.practice_id := OLD.practice_id;
    NEW.practice_approval_status := OLD.practice_approval_status;
  END IF;
  NEW.is_practice_owner := OLD.is_practice_owner;
  NEW.paystack_subaccount_code := OLD.paystack_subaccount_code;
  NEW.is_payout_verified := OLD.is_payout_verified;
  IF OLD.license_number IS NOT NULL THEN NEW.license_number := OLD.license_number; END IF;
  IF OLD.paystack_subaccount_code IS NOT NULL OR OLD.bank_name IS NOT NULL OR OLD.account_name IS NOT NULL OR OLD.account_number IS NOT NULL THEN
    NEW.bank_name := OLD.bank_name;
    NEW.account_name := OLD.account_name;
    NEW.account_number := OLD.account_number;
    NEW.payout_bank_code := OLD.payout_bank_code;
    NEW.payout_validated_account_name := OLD.payout_validated_account_name;
    NEW.payout_bank_validated_at := OLD.payout_bank_validated_at;
    NEW.payout_last_error := OLD.payout_last_error;
  END IF;
  RETURN NEW;
END $$;

-- 4. Shared helpers -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.link_doctor_practice(_profile uuid, _practice uuid, _status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM set_config('app.practice_link', 'on', true);
  UPDATE public.doctors SET practice_id = _practice, practice_approval_status = _status, updated_at = now()
  WHERE profile_id = _profile;
  PERFORM set_config('app.practice_link', '', true);
END $$;

CREATE OR REPLACE FUNCTION private.detach_doctor_from_practice(_profile uuid, _practice uuid, _status text, _notify boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.doctors%ROWTYPE; pname text; own_ready boolean;
BEGIN
  SELECT * INTO d FROM public.doctors WHERE profile_id = _profile AND practice_id = _practice FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.practices WHERE id = _practice AND owner_id = _profile) THEN RETURN false; END IF;
  SELECT practice_name INTO pname FROM public.practices WHERE id = _practice;
  PERFORM private.link_doctor_practice(_profile, NULL, _status);
  own_ready := COALESCE(d.is_payout_verified, false) AND left(COALESCE(d.paystack_subaccount_code, ''), 5) = 'ACCT_';
  IF _notify AND d.practice_approval_status = 'approved' THEN
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (_profile, 'You are no longer paid by ' || COALESCE(pname, 'the practice'),
      CASE WHEN own_ready
        THEN 'New bookings are paid into your own payout account. Earlier consultations stay with the practice.'
        ELSE 'Add your own bank details so patients can pay you by card again. Earlier consultations stay with the practice.' END,
      'info', '/doctor-dashboard?tab=earnings&view=payouts');
  END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION private.upsert_practice_doctor_member(_practice uuid, _profile uuid, _invite boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.doctors%ROWTYPE; p public.profiles%ROWTYPE; mid uuid; v_hpcsa text;
BEGIN
  SELECT * INTO d FROM public.doctors WHERE profile_id = _profile;
  SELECT * INTO p FROM public.profiles WHERE id = _profile;
  v_hpcsa := CASE WHEN COALESCE(private.is_valid_hpcsa_number(d.license_number), false) THEN d.license_number END;
  SELECT m.id INTO mid FROM public.practice_members m
  WHERE m.practice_id = _practice AND m.role <> 'owner'
    AND (m.user_id = _profile OR m.doctor_id = d.id OR lower(m.email) = lower(p.email))
  ORDER BY (m.user_id = _profile) DESC NULLS LAST LIMIT 1;
  IF mid IS NOT NULL THEN
    UPDATE public.practice_members SET
      user_id = _profile, doctor_id = d.id, role = 'doctor',
      hpcsa_number = COALESCE(v_hpcsa, hpcsa_number),
      status = CASE WHEN _invite THEN CASE WHEN status = 'active' THEN status ELSE 'invited'::public.practice_member_status END ELSE 'active'::public.practice_member_status END,
      invited_at = CASE WHEN _invite THEN now() ELSE NULL END,
      joined_at = CASE WHEN _invite THEN joined_at ELSE now() END
    WHERE id = mid;
  ELSE
    INSERT INTO public.practice_members (practice_id, user_id, doctor_id, full_name, email, role, hpcsa_number, status, invited_at)
    VALUES (_practice, _profile, d.id, COALESCE(NULLIF(btrim(p.full_name), ''), 'Doctor'), COALESCE(NULLIF(btrim(p.email), ''), _profile::text || '@unknown.invalid'),
      'doctor', v_hpcsa, CASE WHEN _invite THEN 'invited'::public.practice_member_status ELSE 'active'::public.practice_member_status END,
      CASE WHEN _invite THEN now() END)
    RETURNING id INTO mid;
  END IF;
  RETURN mid;
END $$;

CREATE OR REPLACE FUNCTION private.detach_removed_practice_doctor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF OLD.role = 'doctor' AND OLD.user_id IS NOT NULL
     AND (TG_OP = 'DELETE' OR (NEW.status = 'suspended' AND OLD.status <> 'suspended')) THEN
    PERFORM private.detach_doctor_from_practice(OLD.user_id, OLD.practice_id, NULL, true);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER detach_removed_practice_doctor AFTER DELETE OR UPDATE OF status ON public.practice_members
  FOR EACH ROW EXECUTE FUNCTION private.detach_removed_practice_doctor();

-- 5. Joining, approving, leaving ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_join_practice(_practice_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); d public.doctors%ROWTYPE; pr public.practices%ROWTYPE; dname text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO d FROM public.doctors WHERE profile_id = uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Doctor profile not found'; END IF;
  SELECT * INTO pr FROM public.practices WHERE id = _practice_id AND status = 'approved' AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Practice not available'; END IF;
  IF d.is_practice_owner THEN RAISE EXCEPTION 'Practice owners cannot join another practice'; END IF;
  IF d.practice_id IS NOT NULL AND d.practice_approval_status = 'approved' THEN
    RAISE EXCEPTION 'Leave your current practice before joining another';
  END IF;
  PERFORM private.link_doctor_practice(uid, _practice_id, 'pending_practice_approval');
  SELECT concat_ws(' ', NULLIF(btrim(d.title), ''), full_name) INTO dname FROM public.profiles WHERE id = uid;
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (pr.owner_id, 'Doctor asked to join ' || pr.practice_name,
    COALESCE(dname, 'A doctor') || ' asked to join your practice. Approve or decline the request.', 'info', '/practice/dashboard');
END $$;

CREATE OR REPLACE FUNCTION public.practice_review_doctor(_doctor_id uuid, _approve boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); d public.doctors%ROWTYPE; pid uuid; pname text; was_approved boolean;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO d FROM public.doctors WHERE id = _doctor_id OR profile_id = _doctor_id ORDER BY (profile_id = _doctor_id) DESC LIMIT 1 FOR UPDATE;
  pid := d.practice_id;
  IF pid IS NULL THEN RAISE EXCEPTION 'Doctor has no practice request'; END IF;
  IF NOT (public.is_practice_manager(pid, uid)
          OR EXISTS (SELECT 1 FROM public.practices WHERE id = pid AND owner_id = uid)
          OR has_role(uid,'admin'::app_role) OR has_role(uid,'platform_admin'::app_role) OR has_role(uid,'super_admin'::app_role)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.practices WHERE id = pid AND owner_id = d.profile_id) THEN
    RAISE EXCEPTION 'The practice owner cannot be changed here';
  END IF;
  SELECT practice_name INTO pname FROM public.practices WHERE id = pid;
  was_approved := d.practice_approval_status = 'approved';

  IF _approve THEN
    PERFORM private.link_doctor_practice(d.profile_id, pid, 'approved');
    PERFORM private.upsert_practice_doctor_member(pid, d.profile_id, false);
    IF NOT was_approved THEN
      INSERT INTO public.notifications (user_id, title, message, type, link)
      VALUES (d.profile_id, 'You are now paid by ' || pname,
        pname || ' approved you. New card bookings are paid to the practice, which pays you. Earlier payments are not affected.',
        'info', '/doctor-dashboard?tab=earnings');
    END IF;
  ELSE
    PERFORM private.detach_doctor_from_practice(d.profile_id, pid, CASE WHEN was_approved THEN NULL ELSE 'rejected' END, true);
    IF NOT was_approved THEN
      INSERT INTO public.notifications (user_id, title, message, type, link)
      VALUES (d.profile_id, 'Practice request declined', pname || ' declined your request to join. You are still paid as an independent doctor.',
        'info', '/doctor-dashboard?tab=earnings&view=payouts');
    END IF;
    DELETE FROM public.practice_members WHERE practice_id = pid AND user_id = d.profile_id AND role = 'doctor';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION private.leave_practice()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); d public.doctors%ROWTYPE; pr public.practices%ROWTYPE; dname text; was_approved boolean;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO d FROM public.doctors WHERE profile_id = uid FOR UPDATE;
  IF NOT FOUND OR d.practice_id IS NULL THEN RAISE EXCEPTION 'You are not part of a practice'; END IF;
  SELECT * INTO pr FROM public.practices WHERE id = d.practice_id;
  IF pr.owner_id = uid THEN RAISE EXCEPTION 'Practice owners cannot leave their own practice'; END IF;
  was_approved := d.practice_approval_status = 'approved';
  PERFORM private.detach_doctor_from_practice(uid, d.practice_id, NULL, false);
  DELETE FROM public.practice_members WHERE practice_id = d.practice_id AND user_id = uid AND role = 'doctor';
  SELECT concat_ws(' ', NULLIF(btrim(d.title), ''), full_name) INTO dname FROM public.profiles WHERE id = uid;
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (pr.owner_id, CASE WHEN was_approved THEN 'A doctor left ' ELSE 'Join request withdrawn — ' END || pr.practice_name,
    COALESCE(dname, 'A doctor') || CASE WHEN was_approved
      THEN ' left your practice. Their earlier consultations stay in your earnings report.'
      ELSE ' withdrew their request to join your practice.' END, 'info', '/practice/dashboard');
  RETURN jsonb_build_object('own_payout_ready',
    COALESCE(d.is_payout_verified, false) AND left(COALESCE(d.paystack_subaccount_code, ''), 5) = 'ACCT_');
END $$;
CREATE OR REPLACE FUNCTION public.leave_practice() RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT private.leave_practice(); $$;

-- 6. Owner invitations ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.invite_doctor_to_practice(_practice_id uuid, _identifier text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); pr public.practices%ROWTYPE; d public.doctors%ROWTYPE; ident text := btrim(COALESCE(_identifier, ''));
  dname text; mid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO pr FROM public.practices WHERE id = _practice_id;
  IF NOT FOUND OR NOT (pr.owner_id = uid OR public.is_practice_manager(_practice_id, uid) OR public.is_platform_admin(uid)) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF pr.status <> 'approved' OR NOT pr.is_active THEN RAISE EXCEPTION 'Your practice must be approved before you can invite doctors'; END IF;
  IF length(ident) < 3 OR length(ident) > 255 THEN RAISE EXCEPTION 'Enter the doctor''s email address or HPCSA number'; END IF;
  IF position('@' in ident) > 0 THEN
    SELECT doc.* INTO d FROM public.doctors doc JOIN public.profiles p ON p.id = doc.profile_id
    WHERE lower(p.email) = lower(ident) AND doc.is_verified LIMIT 1;
  ELSE
    SELECT doc.* INTO d FROM public.doctors doc
    WHERE doc.is_verified AND NULLIF(private.normalize_hpcsa_number(ident), '') IS NOT NULL
      AND private.normalize_hpcsa_number(doc.license_number) = private.normalize_hpcsa_number(ident) LIMIT 1;
  END IF;
  IF d.profile_id IS NULL THEN RAISE EXCEPTION 'No verified doctor was found with that email address or HPCSA number'; END IF;
  IF d.profile_id = pr.owner_id THEN RAISE EXCEPTION 'You already own this practice'; END IF;
  IF d.is_practice_owner THEN RAISE EXCEPTION 'This doctor owns a practice and cannot join another'; END IF;
  IF d.practice_id IS NOT NULL AND d.practice_approval_status = 'approved' THEN
    IF d.practice_id = _practice_id THEN RAISE EXCEPTION 'This doctor is already in your practice'; END IF;
    RAISE EXCEPTION 'This doctor belongs to another practice and must leave it first';
  END IF;
  mid := private.upsert_practice_doctor_member(_practice_id, d.profile_id, true);
  SELECT concat_ws(' ', NULLIF(btrim(d.title), ''), full_name) INTO dname FROM public.profiles WHERE id = d.profile_id;
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (d.profile_id, 'Invitation to join ' || pr.practice_name,
    pr.practice_name || ' invited you to join. If you accept, your new card bookings are paid to the practice, which pays you.',
    'info', '/doctor-dashboard?tab=earnings&view=payouts');
  RETURN jsonb_build_object('member_id', mid, 'doctor_name', dname);
END $$;
CREATE OR REPLACE FUNCTION public.invite_doctor_to_practice(_practice_id uuid, _identifier text) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT private.invite_doctor_to_practice(_practice_id, _identifier); $$;

CREATE OR REPLACE FUNCTION private.respond_practice_invite(_member_id uuid, _accept boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); m public.practice_members%ROWTYPE; pr public.practices%ROWTYPE; d public.doctors%ROWTYPE; dname text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO m FROM public.practice_members
  WHERE id = _member_id AND user_id = uid AND role = 'doctor' AND invited_at IS NOT NULL AND status <> 'suspended' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation not found'; END IF;
  SELECT * INTO pr FROM public.practices WHERE id = m.practice_id;
  SELECT * INTO d FROM public.doctors WHERE profile_id = uid FOR UPDATE;
  SELECT concat_ws(' ', NULLIF(btrim(d.title), ''), full_name) INTO dname FROM public.profiles WHERE id = uid;
  IF _accept THEN
    IF d.profile_id IS NULL OR NOT d.is_verified THEN RAISE EXCEPTION 'Only verified doctors can join a practice'; END IF;
    IF d.is_practice_owner THEN RAISE EXCEPTION 'Practice owners cannot join another practice'; END IF;
    IF d.practice_id IS NOT NULL AND d.practice_id <> m.practice_id AND d.practice_approval_status = 'approved' THEN
      RAISE EXCEPTION 'Leave your current practice before joining another';
    END IF;
    IF pr.status <> 'approved' OR NOT pr.is_active THEN RAISE EXCEPTION 'This practice is not available'; END IF;
    PERFORM private.link_doctor_practice(uid, m.practice_id, 'approved');
    UPDATE public.practice_members SET status = 'active', invited_at = NULL, joined_at = now() WHERE id = m.id;
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (pr.owner_id, 'Invitation accepted', COALESCE(dname, 'A doctor') || ' joined ' || pr.practice_name || '. Their new card bookings are paid to the practice.', 'info', '/practice/team');
  ELSE
    IF m.status = 'invited' THEN DELETE FROM public.practice_members WHERE id = m.id;
    ELSE UPDATE public.practice_members SET invited_at = NULL WHERE id = m.id; END IF;
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (pr.owner_id, 'Invitation declined', COALESCE(dname, 'A doctor') || ' declined the invitation to join ' || pr.practice_name || '.', 'info', '/practice/team');
  END IF;
  RETURN jsonb_build_object('accepted', _accept, 'practice_name', pr.practice_name);
END $$;
CREATE OR REPLACE FUNCTION public.respond_practice_invite(_member_id uuid, _accept boolean) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT private.respond_practice_invite(_member_id, _accept); $$;

-- 7. What the doctor sees about their own payouts -------------------------------------------
CREATE OR REPLACE FUNCTION private.get_my_practice_payout()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); d public.doctors%ROWTYPE; pr public.practices%ROWTYPE; t record; pending boolean;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO d FROM public.doctors WHERE profile_id = uid;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO t FROM public.get_doctor_payout_target(uid);
  SELECT * INTO pr FROM public.practices WHERE id = d.practice_id;
  pending := d.practice_id IS NOT NULL AND t.target_type = 'doctor';
  RETURN jsonb_build_object(
    'target_type', t.target_type,
    'practice_id', t.practice_id,
    'practice_name', t.practice_name,
    'is_ready', t.is_ready,
    'is_owner', COALESCE(pr.owner_id = uid, false),
    'pending_practice_id', CASE WHEN pending THEN d.practice_id END,
    'pending_practice_name', CASE WHEN pending THEN pr.practice_name END,
    'pending_reason', CASE WHEN NOT pending THEN NULL WHEN pr.status <> 'approved' THEN 'practice_review' ELSE 'owner_approval' END,
    'own_payout_ready', COALESCE(d.is_payout_verified, false) AND left(COALESCE(d.paystack_subaccount_code, ''), 5) = 'ACCT_',
    'invites', (SELECT COALESCE(jsonb_agg(jsonb_build_object('member_id', m.id, 'practice_id', p.id, 'practice_name', p.practice_name, 'invited_at', m.invited_at) ORDER BY m.invited_at DESC), '[]'::jsonb)
      FROM public.practice_members m JOIN public.practices p ON p.id = m.practice_id
      WHERE m.user_id = uid AND m.role = 'doctor' AND m.invited_at IS NOT NULL AND m.status <> 'suspended' AND p.status = 'approved'
        AND NOT (d.practice_id IS NOT DISTINCT FROM p.id AND d.practice_approval_status = 'approved'))
  );
END $$;
CREATE OR REPLACE FUNCTION public.get_my_practice_payout() RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $$ SELECT private.get_my_practice_payout(); $$;

-- 8. Practice earnings follow the payout recorded on each payment ---------------------------
CREATE OR REPLACE FUNCTION private.practice_monthly_doctor_earnings(_practice_id uuid)
RETURNS TABLE(month date, doctor_id uuid, doctor_name text, doctor_title text, hpcsa_number text, consultations bigint, gross numeric, platform_fee numeric, net numeric, currency text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (EXISTS (SELECT 1 FROM public.practices WHERE id = _practice_id AND owner_id = uid)
          OR public.is_practice_manager(_practice_id, uid) OR public.is_platform_admin(uid)) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT date_trunc('month', COALESCE(pay.paid_at, pay.created_at) AT TIME ZONE 'Africa/Johannesburg')::date,
         pay.doctor_id, COALESCE(pr.full_name, 'Doctor'), d.title, d.license_number,
         COUNT(*), COALESCE(SUM(pay.amount), 0), COALESCE(SUM(pay.platform_fee_amount), 0), COALESCE(SUM(pay.doctor_net_amount), 0), pay.currency
  FROM public.payments pay
  LEFT JOIN public.profiles pr ON pr.id = pay.doctor_id
  LEFT JOIN public.doctors d ON d.profile_id = pay.doctor_id
  WHERE pay.payout_target_type = 'practice' AND pay.payout_practice_id = _practice_id AND pay.status = 'success'
  GROUP BY 1, 2, 3, 4, 5, 10
  ORDER BY 1 DESC, 3;
END $$;
CREATE OR REPLACE FUNCTION public.practice_monthly_doctor_earnings(_practice_id uuid)
RETURNS TABLE(month date, doctor_id uuid, doctor_name text, doctor_title text, hpcsa_number text, consultations bigint, gross numeric, platform_fee numeric, net numeric, currency text)
LANGUAGE sql STABLE SET search_path TO 'public'
AS $$ SELECT * FROM private.practice_monthly_doctor_earnings(_practice_id); $$;

CREATE OR REPLACE FUNCTION public.practice_doctor_earnings(_practice_id uuid)
RETURNS TABLE(doctor_id uuid, doctor_name text, consultations bigint, gross numeric, platform_fee numeric, processing_fee numeric, net numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (EXISTS (SELECT 1 FROM public.practices WHERE id = _practice_id AND owner_id = uid)
          OR public.is_practice_manager(_practice_id, uid)
          OR has_role(uid,'admin'::app_role) OR has_role(uid,'platform_admin'::app_role) OR has_role(uid,'super_admin'::app_role)) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN QUERY
  SELECT pay.doctor_id, COALESCE(pr.full_name, 'Doctor'), COUNT(pay.id),
         COALESCE(SUM(pay.amount), 0), COALESCE(SUM(pay.platform_fee_amount), 0),
         COALESCE(SUM(pay.processing_fee_amount), 0), COALESCE(SUM(pay.doctor_net_amount), 0)
  FROM public.payments pay
  LEFT JOIN public.profiles pr ON pr.id = pay.doctor_id
  WHERE pay.payout_target_type = 'practice' AND pay.payout_practice_id = _practice_id AND pay.status = 'success'
  GROUP BY pay.doctor_id, pr.full_name
  ORDER BY 4 DESC;
END $$;

-- 9. Practice-paid consultations can never enter a doctor's manual payout -------------------
CREATE OR REPLACE FUNCTION public.guard_direct_settlement_payout()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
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
  RETURN NEW;
END $$;

-- 10. Who may call what ---------------------------------------------------------------------
REVOKE ALL ON FUNCTION private.link_doctor_practice(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.detach_doctor_from_practice(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.upsert_practice_doctor_member(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.detach_removed_practice_doctor() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.freeze_payment_payout_target() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION private.leave_practice() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.invite_doctor_to_practice(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.respond_practice_invite(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.get_my_practice_payout() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.practice_monthly_doctor_earnings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.leave_practice() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.invite_doctor_to_practice(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.respond_practice_invite(uuid, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.get_my_practice_payout() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.practice_monthly_doctor_earnings(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.leave_practice() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.invite_doctor_to_practice(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_practice_invite(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_practice_payout() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.practice_monthly_doctor_earnings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_practice() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.invite_doctor_to_practice(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.respond_practice_invite(uuid, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_practice_payout() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.practice_monthly_doctor_earnings(uuid) TO authenticated, service_role;
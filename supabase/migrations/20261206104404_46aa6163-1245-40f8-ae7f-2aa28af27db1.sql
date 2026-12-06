ALTER TABLE public.doctors
  ADD COLUMN IF NOT EXISTS payout_bank_code text,
  ADD COLUMN IF NOT EXISTS payout_validated_account_name text,
  ADD COLUMN IF NOT EXISTS payout_bank_validated_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS payout_last_error text;

ALTER TABLE public.practices
  ADD COLUMN IF NOT EXISTS payout_bank_code text,
  ADD COLUMN IF NOT EXISTS payout_validated_account_name text,
  ADD COLUMN IF NOT EXISTS payout_bank_validated_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS payout_last_error text;

CREATE OR REPLACE FUNCTION public.get_doctor_payout_target(_doctor_id uuid)
RETURNS TABLE(practice_type text, subaccount_code text, hpcsa_number text, bhf_number text, practice_number text, practice_name text, doctor_name text, is_ready boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT
    d.practice_type,
    CASE WHEN d.practice_type = 'group_member' THEN pr.paystack_subaccount_code ELSE d.paystack_subaccount_code END,
    d.license_number,
    COALESCE(NULLIF(btrim(d.bhf_number), ''), NULLIF(btrim(pr.bhf_number), '')),
    pr.practice_number,
    pr.practice_name,
    p.full_name,
    CASE WHEN d.practice_type = 'group_member'
      THEN COALESCE(pr.status = 'approved', false)
           AND COALESCE(d.practice_approval_status = 'approved', false)
           AND COALESCE(pr.is_payout_verified, false)
           AND left(pr.paystack_subaccount_code, 5) = 'ACCT_'
      ELSE d.is_verified
           AND COALESCE(d.is_payout_verified, false)
           AND left(d.paystack_subaccount_code, 5) = 'ACCT_' END
  FROM public.doctors d
  LEFT JOIN public.practices pr ON pr.id = d.practice_id
  LEFT JOIN public.profiles p ON p.id = d.profile_id
  WHERE d.profile_id = _doctor_id;
$$;

CREATE OR REPLACE FUNCTION private.get_doctor_booking_options(_doctor_id uuid)
RETURNS TABLE(card boolean, medical_aid boolean, bookable boolean, status text, reasons text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_doctor public.doctors%ROWTYPE;
  v_practice public.practices%ROWTYPE;
  v_profile_status public.user_status;
  v_payout record;
  v_base boolean;
  v_availability boolean;
  v_card boolean;
  v_medical_aid boolean;
  v_accepts_card boolean;
  v_accepts_medical_aid boolean;
  v_has_bhf boolean;
  v_has_schemes boolean;
  v_bank_complete boolean;
  v_reasons text[] := ARRAY[]::text[];
BEGIN
  SELECT * INTO v_doctor FROM public.doctors WHERE profile_id = _doctor_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, false, false, 'not_bookable', ARRAY['Doctor not found'];
    RETURN;
  END IF;

  SELECT status INTO v_profile_status FROM public.profiles WHERE id = _doctor_id;
  IF v_doctor.practice_id IS NOT NULL THEN
    SELECT * INTO v_practice FROM public.practices WHERE id = v_doctor.practice_id;
  END IF;
  SELECT * INTO v_payout FROM public.get_doctor_payout_target(_doctor_id) LIMIT 1;

  v_base := v_doctor.is_verified IS TRUE AND v_doctor.is_suspended IS FALSE AND v_profile_status = 'active';
  v_availability := EXISTS (
    SELECT 1 FROM public.doctor_availability da
    WHERE da.doctor_id = _doctor_id AND da.is_available IS TRUE AND da.start_time < da.end_time
  );
  v_accepts_card := COALESCE(v_doctor.accepted_payment_method, 'both'::public.accepted_payment_method_enum) IN ('both'::public.accepted_payment_method_enum, 'card_only'::public.accepted_payment_method_enum);
  v_accepts_medical_aid := COALESCE(v_doctor.accepted_payment_method, 'both'::public.accepted_payment_method_enum) IN ('both'::public.accepted_payment_method_enum, 'medical_aid_only'::public.accepted_payment_method_enum);
  v_has_bhf := NULLIF(btrim(COALESCE(v_doctor.bhf_number, v_practice.bhf_number)), '') IS NOT NULL;
  v_has_schemes := EXISTS (
    SELECT 1
    FROM public.doctor_medical_aids dma
    JOIN public.medical_schemes ms ON lower(btrim(ms.name)) = lower(btrim(dma.scheme_name)) AND ms.is_active IS TRUE
    WHERE dma.doctor_id = _doctor_id AND dma.is_active IS TRUE
  );
  v_card := v_base AND v_availability AND v_accepts_card AND COALESCE(v_payout.is_ready, false) AND left(v_payout.subaccount_code, 5) = 'ACCT_';
  v_medical_aid := v_base AND v_availability AND v_accepts_medical_aid AND v_has_bhf AND v_has_schemes;

  IF v_doctor.is_verified IS NOT TRUE THEN v_reasons := array_append(v_reasons, 'not verified'); END IF;
  IF v_doctor.is_suspended IS TRUE OR v_profile_status IS DISTINCT FROM 'active' THEN v_reasons := array_append(v_reasons, 'doctor suspended or account inactive'); END IF;
  IF NOT v_availability THEN v_reasons := array_append(v_reasons, 'no availability'); END IF;

  IF v_accepts_card AND NOT v_card THEN
    IF v_doctor.practice_type = 'group_member' THEN
      v_bank_complete := NULLIF(btrim(v_practice.bank_name), '') IS NOT NULL AND NULLIF(btrim(v_practice.account_name), '') IS NOT NULL AND NULLIF(btrim(v_practice.account_number), '') IS NOT NULL;
      IF NOT v_bank_complete THEN v_reasons := array_append(v_reasons, 'practice bank details missing'); END IF;
      IF v_bank_complete AND v_practice.payout_bank_validated_at IS NULL AND v_practice.paystack_subaccount_code IS NULL THEN v_reasons := array_append(v_reasons, 'bank account not validated'); END IF;
      IF NULLIF(btrim(v_practice.payout_last_error), '') IS NOT NULL AND v_practice.paystack_subaccount_code IS NULL THEN v_reasons := array_append(v_reasons, 'subaccount failed: ' || v_practice.payout_last_error); END IF;
    ELSE
      v_bank_complete := NULLIF(btrim(v_doctor.bank_name), '') IS NOT NULL AND NULLIF(btrim(v_doctor.account_name), '') IS NOT NULL AND NULLIF(btrim(v_doctor.account_number), '') IS NOT NULL;
      IF NOT v_bank_complete THEN v_reasons := array_append(v_reasons, 'no bank details'); END IF;
      IF v_bank_complete AND v_doctor.payout_bank_validated_at IS NULL AND v_doctor.paystack_subaccount_code IS NULL THEN v_reasons := array_append(v_reasons, 'bank account not validated'); END IF;
      IF NULLIF(btrim(v_doctor.payout_last_error), '') IS NOT NULL AND v_doctor.paystack_subaccount_code IS NULL THEN v_reasons := array_append(v_reasons, 'subaccount failed: ' || v_doctor.payout_last_error); END IF;
    END IF;
    IF v_bank_complete AND NOT COALESCE(v_payout.is_ready, false) AND COALESCE(v_payout.subaccount_code, '') = '' AND NOT v_reasons::text LIKE '%subaccount failed%' THEN
      v_reasons := array_append(v_reasons, 'payout account not created');
    ELSIF COALESCE(v_payout.subaccount_code, '') <> '' AND NOT COALESCE(v_payout.is_ready, false) THEN
      v_reasons := array_append(v_reasons, 'payout account not active or practice not approved');
    END IF;
  ELSIF NOT v_accepts_card THEN
    v_reasons := array_append(v_reasons, 'card payments not accepted');
  END IF;

  IF NOT v_accepts_medical_aid THEN
    v_reasons := array_append(v_reasons, 'medical aid not accepted');
  ELSE
    IF NOT v_has_bhf THEN v_reasons := array_append(v_reasons, 'no BHF practice number'); END IF;
    IF NOT v_has_schemes THEN v_reasons := array_append(v_reasons, 'no supported schemes configured'); END IF;
  END IF;

  RETURN QUERY SELECT
    v_card,
    v_medical_aid,
    v_card OR v_medical_aid,
    CASE WHEN v_card AND v_medical_aid THEN 'card_and_medical_aid' WHEN v_card THEN 'card_only' WHEN v_medical_aid THEN 'medical_aid_only' ELSE 'not_bookable' END,
    v_reasons;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_doctor_booking_options(_doctor_id uuid)
RETURNS TABLE(card boolean, medical_aid boolean, bookable boolean, status text, reasons text[])
LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT * FROM private.get_doctor_booking_options(_doctor_id); $$;

REVOKE ALL ON FUNCTION public.get_doctor_booking_options(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.get_doctor_booking_options(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_doctor_booking_options(uuid) TO anon, authenticated, service_role;

DROP FUNCTION public.list_public_doctors();
CREATE FUNCTION public.list_public_doctors()
RETURNS TABLE(
  id uuid, profile_id uuid, specialty_id uuid, title text, bio text, experience_years integer,
  consultation_fee numeric, rating numeric, total_reviews integer, is_available boolean,
  languages text[], education text, hospital_affiliation text, is_verified boolean,
  practice_name text, practice_logo_url text, consultation_category_id uuid,
  full_name text, avatar_url text, city text, suburb text, country text,
  specialty jsonb, consultation_category jsonb, hpcsa_number text, slug text,
  card_payment boolean, medical_aid boolean, bookable boolean, booking_status text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
WITH base AS (
  SELECT d.id,d.profile_id,d.specialty_id,d.title,d.bio,d.experience_years,d.consultation_fee,d.rating,d.total_reviews,d.is_available,d.languages,d.education,d.hospital_affiliation,d.is_verified,d.practice_name,d.practice_logo_url,d.consultation_category_id,p.full_name,p.avatar_url,p.city,p.suburb,p.country,
  CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('name',s.name,'icon',s.icon) END AS specialty,
  CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object('id',c.id,'name',c.name,'description',c.description,'min_price',c.min_price,'max_price',c.max_price) END AS consultation_category,
  NULLIF(btrim(d.hpcsa_number::text),'') AS hpcsa_number,
  'dr-' || COALESCE(NULLIF(trim(both '-' from regexp_replace(lower(regexp_replace(coalesce(p.full_name,''),'^\s*dr\.?\s+','','i')),'[^a-z0-9]+','-','g')),''), left(d.profile_id::text,8)) AS base_slug
  FROM public.doctors d
  LEFT JOIN public.profiles p ON p.id=d.profile_id
  LEFT JOIN public.specialties s ON s.id=d.specialty_id
  LEFT JOIN public.consultation_categories c ON c.id=d.consultation_category_id
  WHERE d.is_verified IS TRUE AND d.is_suspended IS FALSE
), enriched AS (
  SELECT base.*, o.card AS card_payment, o.medical_aid, o.bookable, o.status AS booking_status
  FROM base CROSS JOIN LATERAL private.get_doctor_booking_options(base.profile_id) o
)
SELECT id,profile_id,specialty_id,title,bio,experience_years,consultation_fee,rating,total_reviews,is_available,languages,education,hospital_affiliation,is_verified,practice_name,practice_logo_url,consultation_category_id,full_name,avatar_url,city,suburb,country,specialty,consultation_category,hpcsa_number,
CASE WHEN count(*) OVER (PARTITION BY base_slug) > 1 THEN base_slug || '-' || left(profile_id::text,6) ELSE base_slug END,
card_payment,medical_aid,bookable,booking_status
FROM enriched;
$$;
REVOKE ALL ON FUNCTION public.list_public_doctors() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_doctors() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.approve_profile_change(_change_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_change public.doctor_profile_changes%ROWTYPE;
  v_text text;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'platform_admin') OR public.has_role(auth.uid(),'super_admin')) THEN
    RAISE EXCEPTION 'Only admins can approve profile changes';
  END IF;
  SELECT * INTO v_change FROM public.doctor_profile_changes WHERE id = _change_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Change not found'; END IF;
  IF v_change.status <> 'pending' THEN RAISE EXCEPTION 'Change already reviewed'; END IF;
  v_text := NULLIF(v_change.new_value #>> '{}', '');

  IF v_change.field_name = 'full_name' THEN
    UPDATE public.profiles SET full_name = v_text WHERE id = v_change.doctor_id;
  ELSIF v_change.field_name = 'license_number' THEN
    UPDATE public.doctors SET license_number = v_text WHERE profile_id = v_change.doctor_id;
  ELSIF v_change.field_name = 'specialty_id' THEN
    UPDATE public.doctors SET specialty_id = NULLIF(v_text,'')::uuid WHERE profile_id = v_change.doctor_id;
  ELSIF v_change.field_name = 'education' THEN
    UPDATE public.doctors SET education = v_text WHERE profile_id = v_change.doctor_id;
  ELSIF v_change.field_name = 'practice_name' THEN
    UPDATE public.doctors SET practice_name = v_text WHERE profile_id = v_change.doctor_id;
  ELSIF v_change.field_name = 'license_document_path' THEN
    UPDATE public.doctors SET license_document_path = v_text WHERE profile_id = v_change.doctor_id;
  ELSIF v_change.field_name = 'id_document_path' THEN
    UPDATE public.doctors SET id_document_path = v_text WHERE profile_id = v_change.doctor_id;
  ELSIF v_change.field_name = 'payout_bank_details' THEN
    IF NULLIF(btrim(v_change.new_value->>'bank_name'), '') IS NULL
       OR NULLIF(btrim(v_change.new_value->>'account_number'), '') IS NULL
       OR NULLIF(btrim(v_change.new_value->>'validated_account_name'), '') IS NULL
       OR NULLIF(btrim(v_change.new_value->>'validated_at'), '') IS NULL THEN
      RAISE EXCEPTION 'Validated bank details are required';
    END IF;
    UPDATE public.doctors SET
      bank_name = v_change.new_value->>'bank_name',
      account_name = v_change.new_value->>'validated_account_name',
      account_number = v_change.new_value->>'account_number',
      payout_bank_code = v_change.new_value->>'bank_code',
      payout_validated_account_name = v_change.new_value->>'validated_account_name',
      payout_bank_validated_at = (v_change.new_value->>'validated_at')::timestamptz,
      payout_last_error = NULL,
      updated_at = now()
    WHERE profile_id = v_change.doctor_id;
  ELSE
    RAISE EXCEPTION 'Unsupported field: %', v_change.field_name;
  END IF;

  UPDATE public.doctor_profile_changes SET status = 'approved', reviewed_by = auth.uid(), reviewed_at = now() WHERE id = _change_id;
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (v_change.doctor_id, 'Profile Change Approved', 'Your update to "' || v_change.field_name || '" was approved.', 'success', '/doctor');
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_doctor_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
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
  NEW.practice_id := OLD.practice_id;
  NEW.practice_approval_status := OLD.practice_approval_status;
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
END;
$$;

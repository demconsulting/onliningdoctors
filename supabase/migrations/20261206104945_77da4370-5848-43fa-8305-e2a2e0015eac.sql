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

  SELECT p.status INTO v_profile_status FROM public.profiles p WHERE p.id = _doctor_id;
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

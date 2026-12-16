-- Run through the migration tool. Every fixture, link change and notification is rolled back.
DO $tests$
DECLARE
  pr public.practices%ROWTYPE;
  doc public.doctors%ROWTYPE;
  doc_email text;
  t record;
  pay uuid := gen_random_uuid();
  mid uuid;
  summary jsonb;
  n int;
  old_claims text := current_setting('request.jwt.claims', true);
BEGIN
  SELECT * INTO pr FROM public.practices WHERE status='approved' AND is_active ORDER BY created_at LIMIT 1;
  SELECT d.* INTO doc FROM public.doctors d
  WHERE d.is_verified AND d.practice_id IS NULL AND NOT d.is_practice_owner AND d.profile_id<>pr.owner_id
    AND NOT EXISTS (SELECT 1 FROM public.practices x WHERE x.owner_id=d.profile_id)
    AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=d.profile_id AND r.role IN ('admin','platform_admin','super_admin'))
    AND NOT EXISTS (SELECT 1 FROM public.practice_members m WHERE m.practice_id=pr.id AND m.user_id=d.profile_id)
  ORDER BY d.created_at LIMIT 1;
  IF pr.id IS NULL OR doc.profile_id IS NULL THEN RAISE EXCEPTION 'Safe practice payout fixtures unavailable'; END IF;
  SELECT email INTO doc_email FROM public.profiles WHERE id=doc.profile_id;
  BEGIN
    -- A doctor cannot link themselves to a practice directly.
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',doc.profile_id,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    UPDATE public.doctors SET practice_id=pr.id, practice_approval_status='approved', practice_type='group_member' WHERE profile_id=doc.profile_id;
    RESET ROLE;
    SELECT * INTO t FROM public.get_doctor_payout_target(doc.profile_id);
    IF t.target_type<>'doctor' OR EXISTS(SELECT 1 FROM public.doctors WHERE profile_id=doc.profile_id AND practice_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Doctors must not approve themselves into a practice';
    END IF;

    -- Pending request: still paid as an independent doctor.
    SET LOCAL ROLE authenticated;
    PERFORM public.request_join_practice(pr.id);
    RESET ROLE;
    SELECT * INTO t FROM public.get_doctor_payout_target(doc.profile_id);
    IF t.target_type<>'doctor' OR t.practice_id IS NOT NULL OR t.practice_name IS NOT NULL THEN RAISE EXCEPTION 'A pending request must keep the doctor as the payout target'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.doctors WHERE profile_id=doc.profile_id AND practice_id=pr.id AND practice_approval_status='pending_practice_approval' AND practice_type='independent') THEN
      RAISE EXCEPTION 'The join request was not saved as pending';
    END IF;

    -- Owner approval switches the target to the practice.
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',pr.owner_id,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    PERFORM public.practice_review_doctor(doc.profile_id, true);
    RESET ROLE;
    SELECT * INTO t FROM public.get_doctor_payout_target(doc.profile_id);
    IF t.target_type<>'practice' OR t.practice_id<>pr.id OR t.subaccount_code IS DISTINCT FROM pr.paystack_subaccount_code THEN RAISE EXCEPTION 'Owner approval must make the practice the payout target'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.practice_members WHERE practice_id=pr.id AND user_id=doc.profile_id AND role='doctor' AND status='active') THEN
      RAISE EXCEPTION 'Approved doctors must appear in the practice team';
    END IF;

    -- The payout recorded on a payment never changes.
    INSERT INTO public.payments(id,doctor_id,amount,currency,status,paid_at,platform_fee_amount,doctor_net_amount,payout_target_type,payout_practice_id,payout_practice_name,payout_subaccount_code)
    VALUES(pay,doc.profile_id,500,'ZAR','success',now(),75,425,'practice',pr.id,pr.practice_name,'ACCT_snapshot');
    UPDATE public.payments SET payout_target_type='doctor', payout_practice_id=NULL, payout_subaccount_code='ACCT_other' WHERE id=pay;
    IF NOT EXISTS(SELECT 1 FROM public.payments WHERE id=pay AND payout_target_type='practice' AND payout_practice_id=pr.id AND payout_subaccount_code='ACCT_snapshot') THEN
      RAISE EXCEPTION 'A recorded payout target must not change';
    END IF;
    BEGIN
      INSERT INTO public.payout_requests(doctor_id,amount,payment_ids) VALUES(doc.profile_id,425,ARRAY[pay]);
      RAISE EXCEPTION 'Practice-paid consultations must not enter a doctor payout';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'Consultations paid to a practice%' THEN RAISE; END IF;
    END;

    -- Leaving: future bookings go to the doctor, past money stays with the practice.
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',doc.profile_id,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    PERFORM public.leave_practice();
    BEGIN
      PERFORM * FROM public.practice_monthly_doctor_earnings(pr.id);
      RAISE EXCEPTION 'Only practice managers may read practice earnings';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;
    SELECT * INTO t FROM public.get_doctor_payout_target(doc.profile_id);
    IF t.target_type<>'doctor' OR t.subaccount_code IS DISTINCT FROM doc.paystack_subaccount_code THEN RAISE EXCEPTION 'After leaving, the doctor must be the payout target'; END IF;
    IF EXISTS(SELECT 1 FROM public.practice_members WHERE practice_id=pr.id AND user_id=doc.profile_id) THEN RAISE EXCEPTION 'Leaving must remove the team entry'; END IF;
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',pr.owner_id,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n FROM public.practice_monthly_doctor_earnings(pr.id) e
    WHERE e.doctor_id=doc.profile_id AND e.month=date_trunc('month', now() AT TIME ZONE 'Africa/Johannesburg')::date AND e.net>=425;
    IF n<>1 THEN RAISE EXCEPTION 'Past earnings must stay with the practice after the doctor leaves'; END IF;

    -- Owner invitation needs the doctor's acceptance.
    summary := public.invite_doctor_to_practice(pr.id, doc_email);
    mid := (summary->>'member_id')::uuid;
    BEGIN
      PERFORM public.invite_doctor_to_practice(pr.id, 'nobody-'||gen_random_uuid()||'@example.invalid');
      RAISE EXCEPTION 'Unknown doctors must be refused';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'No verified doctor%' THEN RAISE; END IF;
    END;
    RESET ROLE;
    SELECT * INTO t FROM public.get_doctor_payout_target(doc.profile_id);
    IF t.target_type<>'doctor' THEN RAISE EXCEPTION 'An invitation alone must not move payouts'; END IF;
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',doc.profile_id,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    summary := public.get_my_practice_payout();
    IF jsonb_array_length(summary->'invites')<>1 OR summary->>'target_type'<>'doctor' THEN RAISE EXCEPTION 'The doctor must see the invitation: %', summary; END IF;
    PERFORM public.respond_practice_invite(mid, true);
    summary := public.get_my_practice_payout();
    IF summary->>'target_type'<>'practice' OR summary->>'practice_name'<>pr.practice_name OR jsonb_array_length(summary->'invites')<>0 THEN
      RAISE EXCEPTION 'Accepting must make the practice the payer: %', summary;
    END IF;

    -- Removing the doctor from the team stops practice payouts.
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',pr.owner_id,'role','authenticated')::text,true);
    DELETE FROM public.practice_members WHERE id=mid;
    RESET ROLE;
    SELECT * INTO t FROM public.get_doctor_payout_target(doc.profile_id);
    IF t.target_type<>'doctor' THEN RAISE EXCEPTION 'Removal from the team must return payouts to the doctor'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.payments WHERE id=pay AND payout_practice_id=pr.id) THEN RAISE EXCEPTION 'Past payments must stay with the practice'; END IF;

    -- HPCSA invitations find the same doctor, and a decline removes the invitation.
    IF COALESCE(private.is_valid_hpcsa_number(doc.license_number), false) THEN
      PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',pr.owner_id,'role','authenticated')::text,true);
      SET LOCAL ROLE authenticated;
      mid := (public.invite_doctor_to_practice(pr.id, lower(doc.license_number))->>'member_id')::uuid;
      PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',doc.profile_id,'role','authenticated')::text,true);
      PERFORM public.respond_practice_invite(mid, false);
      RESET ROLE;
      IF EXISTS(SELECT 1 FROM public.practice_members WHERE id=mid) THEN RAISE EXCEPTION 'Declined invitations must be removed'; END IF;
    END IF;

    RAISE EXCEPTION USING ERRCODE='ZX001',MESSAGE='Practice payout tests passed; rolling back fixtures';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN
    RAISE NOTICE 'Practice payout tests passed; fixtures rolled back';
  END;
  PERFORM set_config('request.jwt.claims',coalesce(old_claims,''),true);
END;
$tests$;

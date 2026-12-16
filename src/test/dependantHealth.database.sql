-- All temporary family and medical-aid records are rolled back, including audit entries.
DO $tests$
DECLARE
  guardian uuid;
  outsider uuid;
  child uuid := gen_random_uuid();
  aid public.patient_medical_aid%ROWTYPE;
  medical public.patient_medical_info%ROWTYPE;
  old_claims text := current_setting('request.jwt.claims', true);
BEGIN
  SELECT p.id INTO guardian FROM public.profiles p
  WHERE NOT EXISTS (SELECT 1 FROM public.patient_medical_aid m WHERE m.patient_id=p.id)
    AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role IN ('admin','platform_admin','super_admin'))
  ORDER BY p.id LIMIT 1;
  SELECT p.id INTO outsider FROM public.profiles p WHERE p.id<>guardian
    AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role IN ('admin','platform_admin','super_admin'))
  ORDER BY p.id LIMIT 1;
  IF guardian IS NULL OR outsider IS NULL THEN RAISE EXCEPTION 'Safe family test fixtures unavailable'; END IF;
  IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dependents' AND column_name='is_minor') THEN
    RAISE EXCEPTION 'Minor status must not be stored';
  END IF;
  BEGIN
    INSERT INTO public.dependents(id,guardian_id,full_name,date_of_birth,relationship)
    VALUES(child,guardian,'Temporary dependant health test','2015-01-01','Child');
    INSERT INTO public.patient_medical_aid(patient_id,scheme_name,plan,membership_number,is_main_member)
    VALUES(guardian,'Test Scheme','Test Plan','TEST123',true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',guardian,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    PERFORM public.save_dependent_medical_info(child,'O+','Penicillin','Asthma','Inhaler',140,35,'Guardian','+27820000000');
    SELECT * INTO medical FROM public.patient_medical_info WHERE dependent_id=child;
    IF medical.patient_id<>guardian OR medical.allergies<>'Penicillin' OR medical.current_medications<>'Inhaler' OR medical.height_cm<>140 THEN
      RAISE EXCEPTION 'Dependant medical fields did not save';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.dependents WHERE id=child AND allergies='Penicillin') THEN
      RAISE EXCEPTION 'Legacy dependant summary must remain in sync';
    END IF;
    PERFORM public.save_dependent_medical_info(child,'A+','Latex',NULL,NULL,150,40,'Aunt','123');
    IF (SELECT count(*) FROM public.patient_medical_info WHERE dependent_id=child)<>1 THEN
      RAISE EXCEPTION 'Medical edits must update one dependant row';
    END IF;
    INSERT INTO public.patient_medical_aid(patient_id,dependent_id,scheme_name,plan,membership_number,dependent_code,same_as_main_member,consent_to_share_with_scheme)
    VALUES(guardian,child,'Wrong Scheme','Wrong Plan','WRONG','02',true,true) RETURNING * INTO aid;
    IF aid.scheme_name<>'Test Scheme' OR aid.plan<>'Test Plan' OR aid.membership_number<>'TEST123' OR aid.dependent_code<>'02' OR aid.is_main_member THEN
      RAISE EXCEPTION 'Main scheme copy failed';
    END IF;
    UPDATE public.patient_medical_aid SET scheme_name='Updated Scheme',plan='Updated Plan',membership_number='NEW456' WHERE patient_id=guardian AND dependent_id IS NULL;
    SELECT * INTO aid FROM public.patient_medical_aid WHERE dependent_id=child;
    IF aid.scheme_name<>'Updated Scheme' OR aid.plan<>'Updated Plan' OR aid.membership_number<>'NEW456' THEN
      RAISE EXCEPTION 'Main scheme changes must synchronize to linked dependants';
    END IF;
    IF aid.dependent_code<>'02' OR NOT aid.consent_to_share_with_scheme THEN
      RAISE EXCEPTION 'Scheme synchronization must preserve dependant code and consent';
    END IF;
    UPDATE public.patient_medical_aid SET same_as_main_member=false,scheme_name='Independent Scheme',membership_number='OWN123' WHERE id=aid.id RETURNING * INTO aid;
    IF aid.scheme_name<>'Independent Scheme' OR aid.membership_number<>'OWN123' THEN RAISE EXCEPTION 'Independent schemes must remain editable'; END IF;
    UPDATE public.patient_medical_aid SET scheme_name='Third Scheme',plan=NULL,membership_number='THIRD789' WHERE patient_id=guardian AND dependent_id IS NULL;
    SELECT * INTO aid FROM public.patient_medical_aid WHERE dependent_id=child;
    IF aid.scheme_name<>'Independent Scheme' OR aid.membership_number<>'OWN123' THEN RAISE EXCEPTION 'Independent schemes must not follow later main-member changes'; END IF;
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
    IF EXISTS(SELECT 1 FROM public.patient_medical_info WHERE dependent_id=child) THEN RAISE EXCEPTION 'Another patient must not see dependant medical information'; END IF;
    BEGIN
      PERFORM public.save_dependent_medical_info(child,'AB+',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
      RAISE EXCEPTION 'Another patient must not edit dependant medical information';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;
    RAISE EXCEPTION USING ERRCODE='ZX001',MESSAGE='Dependant health permission tests passed; rolling back fixtures';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN
    RAISE NOTICE 'Dependant health permission tests passed; fixtures rolled back';
  END;
  PERFORM set_config('request.jwt.claims',coalesce(old_claims,''),true);
END;
$tests$;

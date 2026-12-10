DO $$
DECLARE owner_record record; actual record;
BEGIN
  SELECT d.profile_id,d.license_number,d.title,p.full_name INTO owner_record
  FROM public.doctors d JOIN public.profiles p ON p.id=d.profile_id
  WHERE d.is_verified AND NOT public.has_role(d.profile_id,'admin'::public.app_role) AND NOT public.has_role(d.profile_id,'super_admin'::public.app_role) AND NOT public.has_role(d.profile_id,'platform_admin'::public.app_role)
  ORDER BY d.profile_id LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registration rule test requires an existing verified non-admin doctor'; END IF;
  CREATE TEMP TABLE practice_registration_rule_test (LIKE public.practices INCLUDING DEFAULTS) ON COMMIT DROP;
  CREATE TRIGGER guard_test BEFORE UPDATE ON practice_registration_rule_test FOR EACH ROW EXECUTE FUNCTION public.guard_practice_privileged_fields();
  CREATE TRIGGER prepare_test BEFORE INSERT OR UPDATE ON practice_registration_rule_test FOR EACH ROW EXECUTE FUNCTION private.prepare_practice_registration();
  INSERT INTO practice_registration_rule_test(practice_name,practice_number,bhf_number,owner_id,owner_doctor_name,owner_hpcsa_number,email,phone,address)
  VALUES('Registration rule test','','0988642',owner_record.profile_id,'Incorrect owner','MED-3423','fixture@example.com','0810000000','Test address');
  SELECT * INTO actual FROM practice_registration_rule_test;
  IF actual.owner_hpcsa_number IS DISTINCT FROM owner_record.license_number THEN RAISE EXCEPTION 'Verified owner HPCSA was not derived'; END IF;
  IF actual.owner_doctor_name IS DISTINCT FROM trim(concat_ws(' ',coalesce(nullif(trim(owner_record.title),''),'Dr.'),owner_record.full_name)) THEN RAISE EXCEPTION 'Verified owner name was not derived'; END IF;
  IF actual.practice_number <> '0988642' OR actual.bhf_number <> '0988642' THEN RAISE EXCEPTION 'BHF did not fill the shared practice number'; END IF;
  BEGIN
    INSERT INTO practice_registration_rule_test(practice_name,practice_number,bhf_number,owner_id,owner_doctor_name,owner_hpcsa_number,email,phone,address)
    VALUES('Invalid BHF test','','123456',owner_record.profile_id,'Incorrect owner','MED-3423','fixture@example.com','0810000000','Test address');
    RAISE EXCEPTION 'Malformed BHF was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'BHF practice number must contain exactly 7 digits' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claim.sub',owner_record.profile_id::text,true);
  UPDATE practice_registration_rule_test SET owner_doctor_name='Changed owner',owner_hpcsa_number='PS0123456' WHERE id=actual.id;
  IF EXISTS(SELECT 1 FROM practice_registration_rule_test WHERE owner_hpcsa_number IS DISTINCT FROM actual.owner_hpcsa_number OR owner_doctor_name IS DISTINCT FROM actual.owner_doctor_name) THEN RAISE EXCEPTION 'Owner identity is not read-only for the doctor'; END IF;
  RAISE NOTICE 'Practice registration tests passed: verified owner identity, shared BHF number, malformed BHF rejection, read-only owner updates';
END;
$$;
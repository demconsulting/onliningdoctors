-- All changes are rolled back by the caught test-only exception.
DO $tests$
DECLARE actor uuid; ordinary uuid; target uuid; empty_user uuid; result jsonb; before_data jsonb; after_data jsonb; n int; saved_super jsonb;
BEGIN
 SELECT user_id INTO actor FROM public.user_roles WHERE role='super_admin' LIMIT 1;
 SELECT user_id INTO ordinary FROM public.user_roles WHERE role='platform_admin' LIMIT 1;
 SELECT id INTO target FROM public.profiles WHERE demo_user AND id<>actor AND EXISTS(SELECT 1 FROM public.appointments WHERE patient_id=profiles.id) LIMIT 1;
 IF actor IS NULL OR ordinary IS NULL OR target IS NULL THEN RAISE EXCEPTION 'Retention test fixtures missing'; END IF;
 BEGIN
  SELECT count(*) INTO n FROM pg_constraint WHERE contype='f' AND confdeltype='c' AND conrelid IN ('public.appointments'::regclass,'public.consultation_notes'::regclass,'public.consultation_messages'::regclass,'public.consultation_outcomes'::regclass,'public.prescriptions'::regclass,'public.patient_medical_info'::regclass,'public.patient_documents'::regclass,'public.profiles'::regclass,'public.doctors'::regclass);
  IF n<>0 THEN RAISE EXCEPTION 'Protected cascade still exists'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  SELECT to_jsonb(r) INTO saved_super FROM public.user_roles r WHERE user_id=actor AND role='super_admin';
  DELETE FROM public.user_roles WHERE user_id=actor AND role='super_admin';
  BEGIN
   PERFORM public.admin_prepare_hard_delete(ordinary,target,'Test retention rule');
   RAISE EXCEPTION 'Platform admin hard delete allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO public.user_roles SELECT (jsonb_populate_record(NULL::public.user_roles,saved_super)).*;
  BEGIN
   PERFORM public.admin_prepare_hard_delete(actor,target,'Test retention rule');
   RAISE EXCEPTION 'User with appointments was deleted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
   DELETE FROM public.profiles WHERE id=target;
   RAISE EXCEPTION 'Direct deletion was allowed';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  SELECT jsonb_build_object('appointments',(SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM public.appointments a),'payments',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.payments p),'prescriptions',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.prescriptions p),'documents',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.patient_documents p),'medical',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.patient_medical_info p),'dependents',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.dependents p)) INTO before_data;
  result:=public.admin_anonymise_user(actor,target,'Rollback-only retention test');
  IF result->>'new_status'<>'deactivated' OR EXISTS(SELECT 1 FROM public.profiles WHERE id=target AND (full_name IS NOT NULL OR email IS NOT NULL OR phone IS NOT NULL OR address IS NOT NULL OR id_number IS NOT NULL OR id_number_hash IS NOT NULL OR status<>'deactivated' OR account_status<>'deactivated' OR NOT is_suspended)) THEN RAISE EXCEPTION 'Profile was not anonymised'; END IF;
  SELECT jsonb_build_object('appointments',(SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM public.appointments a),'payments',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.payments p),'prescriptions',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.prescriptions p),'documents',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.patient_documents p),'medical',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.patient_medical_info p),'dependents',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.dependents p)) INTO after_data;
  IF before_data IS DISTINCT FROM after_data THEN RAISE EXCEPTION 'Retained records changed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.admin_user_action_logs WHERE target_user_id=target AND action_type='anonymise' AND admin_user_id=actor) OR NOT EXISTS(SELECT 1 FROM public.audit_logs WHERE record_id=target::text AND action='anonymise_and_deactivate') THEN RAISE EXCEPTION 'Audit entry missing'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',target)::text,true);
  BEGIN
   PERFORM public.admin_anonymise_user(actor,target,'Client spoofed admin');
   RAISE EXCEPTION 'Client spoofing allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  SELECT p.id INTO empty_user FROM public.profiles p WHERE p.id NOT IN(actor,ordinary,target) AND NOT EXISTS(SELECT 1 FROM jsonb_each_text(private.user_retention_dependencies(p.id)) WHERE value::bigint>0) AND NOT EXISTS(SELECT 1 FROM public.doctors WHERE profile_id=p.id) LIMIT 1;
  IF empty_user IS NOT NULL THEN
   PERFORM public.admin_prepare_hard_delete(actor,empty_user,'Empty account rollback test');
   IF EXISTS(SELECT 1 FROM public.profiles WHERE id=empty_user) THEN RAISE EXCEPTION 'Empty account hard deletion failed'; END IF;
  ELSE RAISE NOTICE 'No empty fixture; success case cannot be tested'; END IF;
  RAISE EXCEPTION 'retention_test_rollback';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'retention_test_rollback' THEN RAISE; END IF;
 END;
 RAISE NOTICE 'Retention rules passed; all profile and record changes rolled back';
END $tests$;

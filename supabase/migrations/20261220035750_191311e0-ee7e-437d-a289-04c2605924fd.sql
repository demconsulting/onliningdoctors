DO $migration$
DECLARE r record;
BEGIN
 FOR r IN SELECT conrelid::regclass AS tbl, conname, replace(pg_get_constraintdef(oid),'ON DELETE CASCADE','ON DELETE RESTRICT') AS def FROM pg_constraint WHERE contype='f' AND confdeltype='c' AND conrelid IN ('public.appointments'::regclass,'public.consultation_notes'::regclass,'public.consultation_messages'::regclass,'public.consultation_outcomes'::regclass,'public.prescriptions'::regclass,'public.patient_medical_info'::regclass,'public.patient_documents'::regclass,'public.profiles'::regclass,'public.doctors'::regclass)
 LOOP EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I %s',r.tbl,r.conname,r.conname,r.def); END LOOP;
END $migration$;
CREATE OR REPLACE FUNCTION private.user_retention_dependencies(_user_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
DECLARE t text; predicates text; n bigint; result jsonb := '{}'::jsonb;
BEGIN
 FOR t IN SELECT unnest(ARRAY['appointments','consultation_notes','consultation_messages','consultation_outcomes','prescriptions','patient_medical_info','patient_documents','dependents','payments','payout_requests','reviews','medical_aid_requests','medical_audit_logs']) LOOP
 SELECT string_agg(format('%I = $1',column_name),' OR ') INTO predicates FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name IN ('patient_id','doctor_id','sender_id','guardian_id','linked_user_id','payer_id','created_by','actor_id','target_patient_id');
 IF predicates IS NOT NULL THEN
 EXECUTE format('SELECT count(*) FROM public.%I WHERE %s',t,predicates) INTO n USING _user_id;
 result := result || jsonb_build_object(t,n);
 END IF;
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION private.user_retention_dependencies(uuid) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.user_delete_dependencies(_user_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' AND NOT coalesce(has_role(auth.uid(),'admin') OR has_role(auth.uid(),'platform_admin') OR has_role(auth.uid(),'super_admin'),false) THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
 RETURN private.user_retention_dependencies(_user_id);
END $fn$;
REVOKE ALL ON FUNCTION public.user_delete_dependencies(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.user_delete_dependencies(uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION private.guard_retained_profile_delete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
DECLARE n bigint;
BEGIN
 SELECT coalesce(sum(value::bigint),0) INTO n FROM jsonb_each_text(private.user_retention_dependencies(OLD.id));
 IF n>0 THEN RAISE EXCEPTION 'User has retained healthcare or financial records; anonymise and deactivate instead' USING ERRCODE='23503'; END IF;
 IF current_setting('app.hard_delete_actor',true) IS NULL OR NOT coalesce(has_role(nullif(current_setting('app.hard_delete_actor',true),'')::uuid,'super_admin'),false) THEN RAISE EXCEPTION 'Hard deletion is restricted to the super administrator action' USING ERRCODE='42501'; END IF;
 RETURN OLD;
END $fn$;
CREATE TRIGGER guard_retained_profile_delete BEFORE DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.guard_retained_profile_delete();
CREATE OR REPLACE FUNCTION public.admin_anonymise_user(_actor uuid,_target uuid,_reason text,_notes text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
DECLARE old_status text;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' OR _actor IS NULL OR NOT coalesce(has_role(_actor,'platform_admin') OR has_role(_actor,'super_admin'),false) THEN RAISE EXCEPTION 'Elevated admin access required' USING ERRCODE='42501'; END IF;
 IF _target=_actor THEN RAISE EXCEPTION 'Cannot anonymise your own account'; END IF;
 IF length(btrim(coalesce(_reason,'')))<5 THEN RAISE EXCEPTION 'Reason required'; END IF;
 IF EXISTS(SELECT 1 FROM user_roles WHERE user_id=_target AND role IN ('platform_admin','super_admin')) AND NOT has_role(_actor,'super_admin') THEN RAISE EXCEPTION 'Only super_admin can modify another elevated admin' USING ERRCODE='42501'; END IF;
 SELECT account_status INTO old_status FROM profiles WHERE id=_target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;
 UPDATE profiles SET full_name=NULL,email=NULL,phone=NULL,address=NULL,city=NULL,state=NULL,suburb=NULL,country=NULL,date_of_birth=NULL,gender=NULL,avatar_url=NULL,id_number=NULL,id_type=NULL,id_country_code=NULL,id_number_hash=NULL,phone_verified=false,account_status='deactivated',status='deactivated',is_suspended=true,suspension_reason='Account anonymised and deactivated' WHERE id=_target;
 UPDATE doctors SET is_suspended=true,is_available=false,suspension_reason='Account anonymised and deactivated' WHERE profile_id=_target;
 INSERT INTO admin_user_action_logs(admin_user_id,target_user_id,action_type,reason,notes,previous_status,new_status) VALUES(_actor,_target,'anonymise',btrim(_reason),_notes,old_status,'deactivated');
 INSERT INTO audit_logs(user_id,action,table_name,record_id,details) VALUES(_actor,'anonymise_and_deactivate','profiles',_target::text,jsonb_build_object('target_user_id',_target,'reason',btrim(_reason),'clinical_and_financial_records_preserved',true));
 RETURN jsonb_build_object('success',true,'new_status','deactivated');
END $fn$;
REVOKE ALL ON FUNCTION public.admin_anonymise_user(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_anonymise_user(uuid,uuid,text,text) TO service_role;
CREATE OR REPLACE FUNCTION public.admin_prepare_hard_delete(_actor uuid,_target uuid,_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
DECLARE deps jsonb; n bigint;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' OR _actor IS NULL OR NOT coalesce(has_role(_actor,'super_admin'),false) THEN RAISE EXCEPTION 'Only super_admin can hard delete users' USING ERRCODE='42501'; END IF;
 IF _actor=_target THEN RAISE EXCEPTION 'Cannot delete your own account'; END IF;
 IF length(btrim(coalesce(_reason,'')))<5 THEN RAISE EXCEPTION 'Reason required'; END IF;
 PERFORM 1 FROM profiles WHERE id=_target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;
 deps := private.user_retention_dependencies(_target);
 SELECT coalesce(sum(value::bigint),0) INTO n FROM jsonb_each_text(deps);
 IF n>0 THEN RAISE EXCEPTION 'User has retained healthcare or financial records; anonymise and deactivate instead' USING ERRCODE='23503'; END IF;
 PERFORM set_config('app.hard_delete_actor',_actor::text,true);
 DELETE FROM doctors WHERE profile_id=_target;
 DELETE FROM user_roles WHERE user_id=_target;
 DELETE FROM profiles WHERE id=_target;
 INSERT INTO admin_user_action_logs(admin_user_id,target_user_id,action_type,reason,new_status) VALUES(_actor,_target,'hard_delete_prepared',btrim(_reason),'pending_auth_deletion');
 INSERT INTO audit_logs(user_id,action,table_name,record_id,details) VALUES(_actor,'hard_delete_prepared','profiles',_target::text,jsonb_build_object('target_user_id',_target,'reason',btrim(_reason),'dependencies',deps));
 RETURN jsonb_build_object('success',true);
END $fn$;
REVOKE ALL ON FUNCTION public.admin_prepare_hard_delete(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_prepare_hard_delete(uuid,uuid,text) TO service_role;
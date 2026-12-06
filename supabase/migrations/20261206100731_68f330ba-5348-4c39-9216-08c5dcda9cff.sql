DROP POLICY IF EXISTS "Public schedules for verified active doctors" ON public.doctor_availability;
DROP POLICY IF EXISTS "Doctors can manage own availability" ON public.doctor_availability;
CREATE POLICY "Public verified schedules" ON public.doctor_availability FOR SELECT TO anon USING ((select public.is_bookable_doctor(doctor_id)));
CREATE POLICY "Verified schedules or own administrative access" ON public.doctor_availability FOR SELECT TO authenticated USING (doctor_id=(select auth.uid()) OR (select public.is_platform_admin((select auth.uid()))) OR (select public.is_bookable_doctor(doctor_id)));
CREATE POLICY "Doctors update own availability" ON public.doctor_availability FOR UPDATE TO authenticated USING (doctor_id=(select auth.uid())) WITH CHECK(doctor_id=(select auth.uid()));
DROP POLICY IF EXISTS "Admins can view all prescriptions" ON public.prescriptions;
DROP POLICY IF EXISTS "Doctors can view own prescriptions" ON public.prescriptions;
DROP POLICY IF EXISTS "Patients and guardians read appointment prescriptions" ON public.prescriptions;
CREATE POLICY "Appointment prescriptions for patient guardian doctor or admin" ON public.prescriptions FOR SELECT TO authenticated USING (doctor_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'admin')) OR (select public.can_read_appointment_prescription(appointment_id)));

DO $tests$
DECLARE
 doctor uuid; patient uuid; outsider uuid; dep uuid:=gen_random_uuid(); own_appt uuid:=gen_random_uuid(); other_appt uuid:=gen_random_uuid(); child_appt uuid:=gen_random_uuid(); rx uuid:=gen_random_uuid(); child_rx uuid:=gen_random_uuid(); held uuid:=gen_random_uuid(); day date; slot timestamptz; names jsonb; old_claims text:=current_setting('request.jwt.claims',true);
BEGIN
 SELECT d.profile_id INTO doctor FROM public.doctors d JOIN public.profiles p ON p.id=d.profile_id WHERE d.is_verified IS TRUE AND d.is_suspended IS FALSE AND p.status='active' AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=d.profile_id AND r.role IN('admin','super_admin','platform_admin')) LIMIT 1;
 SELECT p.id INTO patient FROM public.profiles p WHERE EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role='patient') AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role<>'patient') LIMIT 1;
 SELECT p.id INTO outsider FROM public.profiles p WHERE p.id NOT IN(doctor,patient) AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role IN('admin','super_admin','platform_admin')) LIMIT 1;
 IF doctor IS NULL OR patient IS NULL OR outsider IS NULL THEN RAISE EXCEPTION 'Non-admin patient test fixtures unavailable'; END IF;
 day:=(now() AT TIME ZONE 'Africa/Johannesburg')::date+10; slot:=(day+time '09:00') AT TIME ZONE 'Africa/Johannesburg';
 BEGIN
 INSERT INTO public.doctor_availability(doctor_id,day_of_week,start_time,end_time,is_available,slot_duration_minutes) VALUES(doctor,extract(dow FROM day)::int,'09:00','12:00',true,30);
 INSERT INTO public.dependents(id,guardian_id,full_name,date_of_birth,relationship) VALUES(dep,patient,'Booking regression dependent','2015-01-01','child');
 INSERT INTO public.appointments(id,patient_id,doctor_id,scheduled_at,duration_minutes,status,dependent_id) VALUES(own_appt,patient,doctor,now()-interval '200 days',30,'completed',null),(other_appt,outsider,doctor,slot,30,'confirmed',null),(child_appt,outsider,doctor,now()-interval '201 days',30,'completed',dep);
 INSERT INTO public.slot_reservations(id,doctor_id,patient_id,start_at,end_at,expires_at) VALUES(held,doctor,outsider,slot+interval '30 minutes',slot+interval '60 minutes',now()+interval '10 minutes');
 INSERT INTO public.doctor_blocked_times(doctor_id,start_time,end_time,block_type,reason) VALUES(doctor,slot+interval '60 minutes',slot+interval '90 minutes','other','Private blocked-time note');
 INSERT INTO public.prescriptions(id,appointment_id,doctor_id,patient_id,dependent_id,diagnosis,medications) VALUES(rx,own_appt,doctor,patient,null,'Regression self','[]'),(child_rx,child_appt,doctor,outsider,dep,'Regression dependent','[]');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',patient,'role','authenticated')::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF NOT EXISTS(SELECT 1 FROM public.doctor_availability WHERE doctor_id=doctor) THEN RAISE EXCEPTION 'Non-admin patient cannot read verified doctor availability'; END IF;
 IF EXISTS(SELECT 1 FROM public.appointments WHERE id=other_appt) OR EXISTS(SELECT 1 FROM public.slot_reservations WHERE id=held) THEN RAISE EXCEPTION 'Patient can read another patient booking or reservation'; END IF;
 IF EXISTS(SELECT 1 FROM public.doctor_blocked_times WHERE doctor_id=doctor AND reason='Private blocked-time note') THEN RAISE EXCEPTION 'Patient can read blocked-time notes'; END IF;
 IF EXISTS(SELECT 1 FROM public.list_available_doctor_slots(doctor,slot,slot+interval '3 hours') WHERE start_at<slot+interval '90 minutes') THEN RAISE EXCEPTION 'Booked, reserved or blocked times were returned as available'; END IF;
 IF (SELECT count(*) FROM public.get_doctor_busy_ranges(doctor,slot,slot+interval '3 hours'))<3 THEN RAISE EXCEPTION 'Safe busy ranges omit bookings, reservations or blocks'; END IF;
 SELECT jsonb_agg(to_jsonb(n)) INTO names FROM public.get_appointment_display_names(ARRAY[own_appt,other_appt,child_appt]) n;
 IF jsonb_array_length(names)<>2 OR NOT EXISTS(SELECT 1 FROM public.get_appointment_display_names(ARRAY[child_appt]) WHERE patient_name='Booking regression dependent') THEN RAISE EXCEPTION 'Patient names are not appointment-scoped or dependent name is incorrect'; END IF;
 IF (SELECT count(*) FROM public.prescriptions WHERE id IN(rx,child_rx))<>2 THEN RAISE EXCEPTION 'Patient or guardian cannot read own appointment prescriptions'; END IF;
 IF public.get_doctor_next_available_slot(doctor) IS DISTINCT FROM (SELECT min(start_at) FROM public.list_available_doctor_slots(doctor)) THEN RAISE EXCEPTION 'Directory next time disagrees with booking slots'; END IF;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',doctor,'role','authenticated')::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (SELECT count(*) FROM public.get_appointment_display_names(ARRAY[own_appt,child_appt]))<>2 THEN RAISE EXCEPTION 'Treating doctor cannot read old appointment names'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.get_appointment_display_names(ARRAY[child_appt]) WHERE patient_name='Booking regression dependent') THEN RAISE EXCEPTION 'Treating doctor sees guardian instead of dependent'; END IF;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF EXISTS(SELECT 1 FROM public.get_appointment_display_names(ARRAY[own_appt])) OR EXISTS(SELECT 1 FROM public.prescriptions WHERE id=rx) THEN RAISE EXCEPTION 'Unrelated account can read names or prescriptions'; END IF;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('request.jwt.claims','{}',true);
 EXECUTE 'SET LOCAL ROLE anon';
 IF NOT EXISTS(SELECT 1 FROM public.doctor_availability WHERE doctor_id=doctor) THEN RAISE EXCEPTION 'Public directory cannot read verified availability'; END IF;
 PERFORM public.list_available_doctor_slots(doctor);
 IF has_function_privilege('anon','public.get_appointment_display_names(uuid[])','EXECUTE') THEN RAISE EXCEPTION 'Anon can call appointment names'; END IF;
 EXECUTE 'RESET ROLE';
 RAISE EXCEPTION USING ERRCODE='PT001',MESSAGE='Rollback booking regression fixtures';
 EXCEPTION WHEN SQLSTATE 'PT001' THEN NULL;
 END;
 PERFORM set_config('request.jwt.claims',coalesce(old_claims,''),true);
END;
$tests$;
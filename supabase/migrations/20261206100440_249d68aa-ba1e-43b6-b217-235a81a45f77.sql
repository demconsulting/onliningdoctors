CREATE OR REPLACE FUNCTION private.is_bookable_doctor(_doctor uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS(SELECT 1 FROM public.doctors d JOIN public.profiles p ON p.id=d.profile_id WHERE d.profile_id=_doctor AND d.is_verified IS TRUE AND d.is_suspended IS FALSE AND p.status='active'); $$;
REVOKE ALL ON FUNCTION private.is_bookable_doctor(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_bookable_doctor(uuid) TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.is_bookable_doctor(_doctor uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT private.is_bookable_doctor(_doctor); $$;
REVOKE ALL ON FUNCTION public.is_bookable_doctor(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_bookable_doctor(uuid) TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA private TO anon, authenticated, service_role;
GRANT SELECT ON public.doctor_availability TO anon, authenticated;
DROP POLICY IF EXISTS "Anyone can view doctor availability" ON public.doctor_availability;
CREATE POLICY "Public schedules for verified active doctors" ON public.doctor_availability FOR SELECT TO anon, authenticated USING ((select public.is_bookable_doctor(doctor_id)));

CREATE OR REPLACE FUNCTION private.get_doctor_busy_ranges(_doctor_id uuid, _from timestamptz, _to timestamptz) RETURNS TABLE(start_time timestamptz,end_time timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
WITH eligible AS (SELECT d.profile_id,d.id FROM public.doctors d WHERE d.profile_id=_doctor_id AND private.is_bookable_doctor(d.profile_id) AND _to>_from AND _to<=_from+interval '32 days'), ranges AS (
 SELECT b.start_time,b.end_time FROM public.doctor_blocked_times b JOIN eligible d ON b.doctor_id IN(d.profile_id,d.id)
 UNION ALL SELECT a.scheduled_at,coalesce(a.end_time,a.scheduled_at+make_interval(mins=>coalesce(a.duration_minutes,30))) FROM public.appointments a JOIN eligible d ON a.doctor_id IN(d.profile_id,d.id) WHERE a.status IN('pending','confirmed','awaiting_payment')
 UNION ALL SELECT r.start_at,r.end_at FROM public.slot_reservations r JOIN eligible d ON r.doctor_id IN(d.profile_id,d.id) WHERE r.released_at IS NULL AND r.expires_at>now()
) SELECT greatest(r.start_time,_from),least(r.end_time,_to) FROM ranges r WHERE r.start_time<_to AND r.end_time>_from; $$;
REVOKE ALL ON FUNCTION private.get_doctor_busy_ranges(uuid,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.get_doctor_busy_ranges(uuid,timestamptz,timestamptz) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.get_doctor_busy_ranges(_doctor_id uuid,_from timestamptz,_to timestamptz) RETURNS TABLE(start_time timestamptz,end_time timestamptz) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT * FROM private.get_doctor_busy_ranges(_doctor_id,_from,_to); $$;
REVOKE ALL ON FUNCTION public.get_doctor_busy_ranges(uuid,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_doctor_busy_ranges(uuid,timestamptz,timestamptz) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.get_doctor_blocked_slots(_doctor_id uuid) RETURNS TABLE(start_time timestamptz,end_time timestamptz) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT * FROM private.get_doctor_busy_ranges(_doctor_id,now(),now()+interval '31 days'); $$;
REVOKE ALL ON FUNCTION public.get_doctor_blocked_slots(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_doctor_blocked_slots(uuid) TO anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.list_available_doctor_slots(_doctor_id uuid,_from timestamptz,_to timestamptz) RETURNS TABLE(doctor_id uuid,start_at timestamptz,end_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
WITH eligible AS (
 SELECT d.profile_id, CASE upper(coalesce(p.country,'')) WHEN 'ZA' THEN 'Africa/Johannesburg' WHEN 'SOUTH AFRICA' THEN 'Africa/Johannesburg' WHEN 'NG' THEN 'Africa/Lagos' WHEN 'NIGERIA' THEN 'Africa/Lagos' WHEN 'GH' THEN 'Africa/Accra' WHEN 'GHANA' THEN 'Africa/Accra' WHEN 'KE' THEN 'Africa/Nairobi' WHEN 'KENYA' THEN 'Africa/Nairobi' WHEN 'UG' THEN 'Africa/Kampala' WHEN 'UGANDA' THEN 'Africa/Kampala' WHEN 'TZ' THEN 'Africa/Dar_es_Salaam' WHEN 'TANZANIA' THEN 'Africa/Dar_es_Salaam' WHEN 'RW' THEN 'Africa/Kigali' WHEN 'RWANDA' THEN 'Africa/Kigali' WHEN 'ET' THEN 'Africa/Addis_Ababa' WHEN 'ETHIOPIA' THEN 'Africa/Addis_Ababa' ELSE 'UTC' END AS tz
 FROM public.doctors d JOIN public.profiles p ON p.id=d.profile_id WHERE (_doctor_id IS NULL OR d.profile_id=_doctor_id) AND private.is_bookable_doctor(d.profile_id) AND _to>_from AND _to<=_from+interval '32 days'
), candidates AS (
 SELECT DISTINCT d.profile_id,s.slot AS start_at,s.slot+make_interval(mins=>a.slot_duration_minutes) AS end_at
 FROM eligible d CROSS JOIN LATERAL generate_series((_from AT TIME ZONE d.tz)::date::timestamp,(_to AT TIME ZONE d.tz)::date::timestamp,interval '1 day') days(day)
 JOIN public.doctor_availability a ON a.doctor_id=d.profile_id AND a.is_available IS TRUE AND a.day_of_week=extract(dow FROM days.day)::int
 CROSS JOIN LATERAL generate_series((days.day::date+a.start_time) AT TIME ZONE d.tz,((days.day::date+a.end_time) AT TIME ZONE d.tz)-make_interval(mins=>a.slot_duration_minutes),make_interval(mins=>a.slot_duration_minutes)) s(slot)
 WHERE a.slot_duration_minutes>0 AND a.end_time>a.start_time
) SELECT c.profile_id,c.start_at,c.end_at FROM candidates c WHERE c.start_at>=greatest(_from,now()) AND c.end_at<=_to AND NOT EXISTS(SELECT 1 FROM private.get_doctor_busy_ranges(c.profile_id,_from,_to) b WHERE b.start_time<c.end_at AND b.end_time>c.start_at) ORDER BY c.start_at,c.profile_id; $$;
REVOKE ALL ON FUNCTION private.list_available_doctor_slots(uuid,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.list_available_doctor_slots(uuid,timestamptz,timestamptz) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.list_available_doctor_slots(_doctor_id uuid DEFAULT NULL,_from timestamptz DEFAULT now(),_to timestamptz DEFAULT now()+interval '15 days') RETURNS TABLE(doctor_id uuid,start_at timestamptz,end_at timestamptz) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT * FROM private.list_available_doctor_slots(_doctor_id,_from,_to); $$;
REVOKE ALL ON FUNCTION public.list_available_doctor_slots(uuid,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_available_doctor_slots(uuid,timestamptz,timestamptz) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.get_doctor_next_available_slot(_doctor uuid) RETURNS timestamptz LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT min(start_at) FROM public.list_available_doctor_slots(_doctor); $$;
CREATE OR REPLACE FUNCTION public.list_public_doctor_availability() RETURNS TABLE(doctor_id uuid,is_available_now boolean,next_available_at timestamptz) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT d.profile_id, coalesce(min(s.start_at)<=now()+interval '30 minutes',false), min(s.start_at) FROM public.list_public_doctors() d LEFT JOIN public.list_available_doctor_slots() s ON s.doctor_id=d.profile_id GROUP BY d.profile_id; $$;
REVOKE ALL ON FUNCTION public.get_doctor_next_available_slot(uuid),public.list_public_doctor_availability() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_doctor_next_available_slot(uuid),public.list_public_doctor_availability() TO anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.get_appointment_display_names(_appointment_ids uuid[]) RETURNS TABLE(appointment_id uuid,doctor_name text,doctor_avatar text,patient_name text,patient_avatar text,dependent_name text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
SELECT a.id,dp.full_name,dp.avatar_url,coalesce(dep.full_name,pp.full_name,a.patient_name),CASE WHEN dep.id IS NULL THEN pp.avatar_url ELSE NULL END,dep.full_name
FROM public.appointments a LEFT JOIN public.doctors d ON a.doctor_id IN(d.profile_id,d.id) LEFT JOIN public.profiles dp ON dp.id=coalesce(d.profile_id,a.doctor_id) LEFT JOIN public.profiles pp ON pp.id=a.patient_id LEFT JOIN public.dependents dep ON dep.id=a.dependent_id
WHERE cardinality(_appointment_ids)<=1000 AND a.id=ANY(_appointment_ids) AND auth.uid() IS NOT NULL AND (a.patient_id=auth.uid() OR coalesce(d.profile_id,a.doctor_id)=auth.uid() OR dep.guardian_id=auth.uid() OR (dep.linked_user_id=auth.uid() AND dep.consent_accepted_at IS NOT NULL)); $$;
REVOKE ALL ON FUNCTION private.get_appointment_display_names(uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.get_appointment_display_names(uuid[]) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.get_appointment_display_names(_appointment_ids uuid[]) RETURNS TABLE(appointment_id uuid,doctor_name text,doctor_avatar text,patient_name text,patient_avatar text,dependent_name text) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT * FROM private.get_appointment_display_names(_appointment_ids); $$;
REVOKE ALL ON FUNCTION public.get_appointment_display_names(uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_appointment_display_names(uuid[]) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION private.can_read_appointment_prescription(_appointment uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.appointments a LEFT JOIN public.dependents dep ON dep.id=a.dependent_id WHERE a.id=_appointment AND (a.patient_id=auth.uid() OR dep.guardian_id=auth.uid() OR (dep.linked_user_id=auth.uid() AND dep.consent_accepted_at IS NOT NULL))); $$;
REVOKE ALL ON FUNCTION private.can_read_appointment_prescription(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.can_read_appointment_prescription(uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.can_read_appointment_prescription(_appointment uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$ SELECT private.can_read_appointment_prescription(_appointment); $$;
REVOKE ALL ON FUNCTION public.can_read_appointment_prescription(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.can_read_appointment_prescription(uuid) TO authenticated,service_role;
GRANT SELECT ON public.prescriptions TO authenticated;
DROP POLICY IF EXISTS "Patients can view own prescriptions" ON public.prescriptions;
DROP POLICY IF EXISTS "Linked dependent can view own prescriptions" ON public.prescriptions;
CREATE POLICY "Patients and guardians read appointment prescriptions" ON public.prescriptions FOR SELECT TO authenticated USING ((select public.can_read_appointment_prescription(appointment_id)));
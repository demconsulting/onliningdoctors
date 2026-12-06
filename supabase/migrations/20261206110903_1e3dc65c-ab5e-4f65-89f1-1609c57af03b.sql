CREATE OR REPLACE FUNCTION private.list_available_doctor_slots(_doctor_id uuid, _from timestamp with time zone, _to timestamp with time zone)
 RETURNS TABLE(doctor_id uuid, start_at timestamp with time zone, end_at timestamp with time zone)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
WITH eligible AS (
 SELECT d.profile_id, CASE upper(coalesce(p.country,'')) WHEN 'NG' THEN 'Africa/Lagos' WHEN 'NIGERIA' THEN 'Africa/Lagos' WHEN 'GH' THEN 'Africa/Accra' WHEN 'GHANA' THEN 'Africa/Accra' WHEN 'KE' THEN 'Africa/Nairobi' WHEN 'KENYA' THEN 'Africa/Nairobi' WHEN 'UG' THEN 'Africa/Kampala' WHEN 'UGANDA' THEN 'Africa/Kampala' WHEN 'TZ' THEN 'Africa/Dar_es_Salaam' WHEN 'TANZANIA' THEN 'Africa/Dar_es_Salaam' WHEN 'RW' THEN 'Africa/Kigali' WHEN 'RWANDA' THEN 'Africa/Kigali' WHEN 'ET' THEN 'Africa/Addis_Ababa' WHEN 'ETHIOPIA' THEN 'Africa/Addis_Ababa' ELSE 'Africa/Johannesburg' END AS tz
 FROM public.doctors d JOIN public.profiles p ON p.id=d.profile_id WHERE (_doctor_id IS NULL OR d.profile_id=_doctor_id) AND private.is_bookable_doctor(d.profile_id) AND _to>_from AND _to<=_from+interval '32 days'
), candidates AS (
 SELECT DISTINCT d.profile_id,s.slot AS start_at,s.slot+make_interval(mins=>a.slot_duration_minutes) AS end_at
 FROM eligible d CROSS JOIN LATERAL generate_series((_from AT TIME ZONE d.tz)::date::timestamp,(_to AT TIME ZONE d.tz)::date::timestamp,interval '1 day') days(day)
 JOIN public.doctor_availability a ON a.doctor_id=d.profile_id AND a.is_available IS TRUE AND a.day_of_week=extract(dow FROM days.day)::int
 CROSS JOIN LATERAL generate_series(
   (days.day::date + (time '00:00' + make_interval(mins => (ceil(extract(epoch FROM a.start_time)/1800.0)*30)::int))) AT TIME ZONE d.tz,
   ((days.day::date+a.end_time) AT TIME ZONE d.tz)-make_interval(mins=>a.slot_duration_minutes),
   interval '30 minutes') s(slot)
 WHERE a.slot_duration_minutes>0 AND a.end_time>a.start_time
) SELECT c.profile_id,c.start_at,c.end_at FROM candidates c WHERE c.start_at>=greatest(_from,now()) AND c.end_at<=_to AND NOT EXISTS(SELECT 1 FROM private.get_doctor_busy_ranges(c.profile_id,_from,_to) b WHERE b.start_time<c.end_at AND b.end_time>c.start_at) ORDER BY c.start_at,c.profile_id; $function$;
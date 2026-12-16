CREATE OR REPLACE FUNCTION public.get_founding_slots()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'program_label', NULLIF(btrim(p.program_label), ''),
    'max_slots', COALESCE(p.pioneer_limit,20) + COALESCE(p.founding_limit,80),
    'pioneer_limit', COALESCE(p.pioneer_limit,20),
    'founding_limit', COALESCE(p.founding_limit,80),
    'pioneer_filled', (SELECT count(*) FROM public.doctors WHERE is_founding_doctor AND founding_tier='pioneer'),
    'founding_filled', (SELECT count(*) FROM public.doctors WHERE is_founding_doctor AND founding_tier='founding'),
    'approved_count', (SELECT count(*) FROM public.doctors WHERE is_founding_doctor),
    'remaining', GREATEST(COALESCE(p.pioneer_limit,20) + COALESCE(p.founding_limit,80) - (SELECT count(*) FROM public.doctors WHERE is_founding_doctor), 0),
    'applications_open', COALESCE(p.applications_open,false) AND COALESCE(p.programme_enabled,true)
  )
  FROM public.founding_doctor_program p LIMIT 1;
$function$;
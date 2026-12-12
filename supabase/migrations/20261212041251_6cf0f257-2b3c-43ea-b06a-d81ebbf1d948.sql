CREATE OR REPLACE FUNCTION public.admin_first_consultation_pending()
 RETURNS TABLE(profile_id uuid, full_name text, email text, verified_at timestamp with time zone, days_since_verified integer, has_availability boolean, profile_completion_pct integer, last_activity_at timestamp with time zone)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public
AS $$ BEGIN
 IF NOT has_role(auth.uid(), 'admin'::app_role) THEN RAISE EXCEPTION 'forbidden'; END IF;
 RETURN QUERY SELECT d.profile_id,coalesce(pr.full_name,pr.email,''),pr.email,d.updated_at,GREATEST(0,EXTRACT(day FROM(now()-d.updated_at))::int),
 EXISTS(SELECT 1 FROM doctor_availability da WHERE da.doctor_id=d.profile_id AND da.is_available IS TRUE),
 ((CASE WHEN coalesce(d.bio,'')<>'' THEN 15 ELSE 0 END)+(CASE WHEN coalesce(d.specialty_id::text,'')<>'' THEN 15 ELSE 0 END)+(CASE WHEN coalesce(d.license_number,'')<>'' THEN 10 ELSE 0 END)+(CASE WHEN coalesce(d.consultation_fee,0)>0 THEN 10 ELSE 0 END)+(CASE WHEN coalesce(pr.avatar_url,'')<>'' THEN 15 ELSE 0 END)+(CASE WHEN EXISTS(SELECT 1 FROM doctor_availability da WHERE da.doctor_id=d.profile_id AND da.is_available IS TRUE) THEN 20 ELSE 0 END)+(CASE WHEN d.is_verified THEN 15 ELSE 0 END))::int,pr.updated_at
 FROM doctors d LEFT JOIN profiles pr ON pr.id=d.profile_id WHERE d.is_verified=true AND d.is_suspended=false AND NOT EXISTS(SELECT 1 FROM appointments a WHERE a.doctor_id=d.profile_id AND a.status='completed') ORDER BY d.updated_at ASC;
END $$;
DROP FUNCTION IF EXISTS public.list_public_doctors();
CREATE FUNCTION public.list_public_doctors()
 RETURNS TABLE(id uuid, profile_id uuid, specialty_id uuid, title text, bio text, experience_years integer, consultation_fee numeric, rating numeric, total_reviews integer, is_available boolean, languages text[], education text, hospital_affiliation text, is_verified boolean, practice_name text, practice_logo_url text, consultation_category_id uuid, full_name text, avatar_url text, city text, suburb text, country text, specialty jsonb, consultation_category jsonb, hpcsa_number text, slug text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
WITH base AS (
SELECT d.id,d.profile_id,d.specialty_id,d.title,d.bio,d.experience_years,d.consultation_fee,d.rating,d.total_reviews,d.is_available,d.languages,d.education,d.hospital_affiliation,d.is_verified,d.practice_name,d.practice_logo_url,d.consultation_category_id,p.full_name,p.avatar_url,p.city,p.suburb,p.country,
CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('name',s.name,'icon',s.icon) END AS specialty,
CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object('id',c.id,'name',c.name,'description',c.description,'min_price',c.min_price,'max_price',c.max_price) END AS consultation_category,
NULLIF(btrim(d.hpcsa_number::text),'') AS hpcsa_number,
'dr-' || COALESCE(NULLIF(trim(both '-' from regexp_replace(lower(regexp_replace(coalesce(p.full_name,''),'^\s*dr\.?\s+','','i')),'[^a-z0-9]+','-','g')),''), left(d.profile_id::text,8)) AS base_slug
FROM public.doctors d LEFT JOIN public.profiles p ON p.id=d.profile_id LEFT JOIN public.specialties s ON s.id=d.specialty_id LEFT JOIN public.consultation_categories c ON c.id=d.consultation_category_id
WHERE d.is_verified IS TRUE AND d.is_suspended IS FALSE)
SELECT id,profile_id,specialty_id,title,bio,experience_years,consultation_fee,rating,total_reviews,is_available,languages,education,hospital_affiliation,is_verified,practice_name,practice_logo_url,consultation_category_id,full_name,avatar_url,city,suburb,country,specialty,consultation_category,hpcsa_number,
CASE WHEN count(*) OVER (PARTITION BY base_slug) > 1 THEN base_slug || '-' || left(profile_id::text,6) ELSE base_slug END
FROM base;
$function$;
REVOKE ALL ON FUNCTION public.list_public_doctors() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_public_doctors() TO anon, authenticated, service_role;
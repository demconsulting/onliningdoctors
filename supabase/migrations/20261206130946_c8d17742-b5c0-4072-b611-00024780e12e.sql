CREATE OR REPLACE FUNCTION private.normalize_hpcsa_number(value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
  SELECT pg_catalog.upper(
    pg_catalog.regexp_replace(pg_catalog.btrim(value), '[[:space:]-]+', '', 'g')
  );
$$;

CREATE OR REPLACE FUNCTION private.is_valid_hpcsa_number(value text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
  SELECT private.normalize_hpcsa_number(value) ~ '^[A-Z]{2,3}[0-9]{6,7}$';
$$;

CREATE OR REPLACE FUNCTION private.validate_doctor_hpcsa()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  normalized text;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.license_number IS DISTINCT FROM OLD.license_number THEN
    normalized := private.normalize_hpcsa_number(NEW.license_number);
    IF normalized IS NULL OR NOT private.is_valid_hpcsa_number(normalized) THEN
      RAISE EXCEPTION 'Invalid HPCSA format: use 2-3 letters followed by 6-7 digits, for example MP0877751.';
    END IF;
    NEW.license_number := normalized;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.is_verified IS TRUE
     AND OLD.is_verified IS NOT TRUE
     AND NOT COALESCE(private.is_valid_hpcsa_number(NEW.license_number), false) THEN
    RAISE EXCEPTION 'Invalid HPCSA format must be corrected before doctor approval.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_doctor_hpcsa ON public.doctors;
CREATE TRIGGER validate_doctor_hpcsa
BEFORE INSERT OR UPDATE ON public.doctors
FOR EACH ROW EXECUTE FUNCTION private.validate_doctor_hpcsa();

CREATE OR REPLACE FUNCTION private.validate_practice_hpcsa()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  normalized text;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.owner_hpcsa_number IS DISTINCT FROM OLD.owner_hpcsa_number THEN
    normalized := private.normalize_hpcsa_number(NEW.owner_hpcsa_number);
    IF normalized IS NULL OR NOT private.is_valid_hpcsa_number(normalized) THEN
      RAISE EXCEPTION 'Invalid HPCSA format: use 2-3 letters followed by 6-7 digits, for example MP0877751.';
    END IF;
    NEW.owner_hpcsa_number := normalized;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.status = 'approved'
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NOT COALESCE(private.is_valid_hpcsa_number(NEW.owner_hpcsa_number), false) THEN
    RAISE EXCEPTION 'Invalid HPCSA format must be corrected before practice approval.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_practice_hpcsa ON public.practices;
CREATE TRIGGER validate_practice_hpcsa
BEFORE INSERT OR UPDATE ON public.practices
FOR EACH ROW EXECUTE FUNCTION private.validate_practice_hpcsa();

CREATE OR REPLACE FUNCTION public.check_doctor_identity_available(_email text DEFAULT NULL::text, _hpcsa text DEFAULT NULL::text, _exclude_user uuid DEFAULT NULL::uuid)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'email_taken', COALESCE((
      SELECT true FROM public.profiles p
      WHERE _email IS NOT NULL AND btrim(_email) <> ''
        AND lower(btrim(p.email)) = lower(btrim(_email))
        AND (_exclude_user IS NULL OR p.id <> _exclude_user)
      LIMIT 1
    ), false),
    'hpcsa_taken', COALESCE((
      SELECT true FROM public.doctors d
      WHERE _hpcsa IS NOT NULL AND btrim(_hpcsa) <> ''
        AND private.normalize_hpcsa_number(d.license_number) = private.normalize_hpcsa_number(_hpcsa)
        AND (_exclude_user IS NULL OR d.profile_id <> _exclude_user)
      LIMIT 1
    ), false)
  );
$function$;
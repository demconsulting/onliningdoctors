CREATE OR REPLACE FUNCTION public.validate_practice_member_credentials()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.role = 'doctor'
     AND NEW.doctor_id IS NULL
     AND (NEW.hpcsa_number IS NULL OR btrim(NEW.hpcsa_number) = '') THEN
    RAISE EXCEPTION 'Doctor team members require an HPCSA number';
  END IF;

  IF (TG_OP = 'INSERT' OR NEW.hpcsa_number IS DISTINCT FROM OLD.hpcsa_number)
     AND NULLIF(btrim(NEW.hpcsa_number), '') IS NOT NULL THEN
    IF NOT COALESCE(private.is_valid_hpcsa_number(NEW.hpcsa_number), false) THEN
      RAISE EXCEPTION 'Invalid HPCSA format: use 2-3 letters followed by 6-7 digits, for example MP0877751.';
    END IF;
    NEW.hpcsa_number := private.normalize_hpcsa_number(NEW.hpcsa_number);
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.validate_recruitment_prospect_hpcsa()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (TG_OP = 'INSERT' OR NEW.hpcsa_number IS DISTINCT FROM OLD.hpcsa_number)
     AND NULLIF(pg_catalog.btrim(NEW.hpcsa_number), '') IS NOT NULL THEN
    IF NOT COALESCE(private.is_valid_hpcsa_number(NEW.hpcsa_number), false) THEN
      RAISE EXCEPTION 'Invalid HPCSA format: use 2-3 letters followed by 6-7 digits, for example MP0877751.';
    END IF;
    NEW.hpcsa_number := private.normalize_hpcsa_number(NEW.hpcsa_number);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_recruitment_prospect_hpcsa ON public.recruitment_prospects;
CREATE TRIGGER validate_recruitment_prospect_hpcsa
BEFORE INSERT OR UPDATE ON public.recruitment_prospects
FOR EACH ROW EXECUTE FUNCTION private.validate_recruitment_prospect_hpcsa();
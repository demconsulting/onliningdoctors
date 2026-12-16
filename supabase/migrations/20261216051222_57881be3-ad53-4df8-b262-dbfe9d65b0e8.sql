CREATE OR REPLACE FUNCTION public.copy_main_member_scheme() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE main public.patient_medical_aid%ROWTYPE; member_name text; member_dob date; member_id text;
BEGIN
  IF NEW.same_as_main_member THEN
    IF NEW.dependent_id IS NULL THEN RAISE EXCEPTION 'Only a dependant can use the main member scheme'; END IF;
    SELECT * INTO main FROM public.patient_medical_aid WHERE patient_id=NEW.patient_id AND dependent_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Save the main member medical aid first'; END IF;
    IF nullif(btrim(NEW.dependent_code),'') IS NULL THEN RAISE EXCEPTION 'Enter the dependant code'; END IF;
    SELECT full_name,date_of_birth INTO member_name,member_dob FROM public.profiles WHERE id=NEW.patient_id;
    IF auth.uid() = NEW.patient_id THEN
      SELECT id_number INTO member_id FROM public.get_my_identity();
    ELSIF TG_OP = 'UPDATE' THEN
      -- Automatic synchronization and service-role writes must not erase the saved identity.
      member_id := OLD.main_member_id_number;
    END IF;
    NEW.scheme_name := main.scheme_name; NEW.plan := main.plan; NEW.membership_number := main.membership_number;
    NEW.is_main_member := false;
    NEW.main_member_name := CASE WHEN main.is_main_member THEN member_name ELSE main.main_member_name END;
    NEW.main_member_id_number := CASE WHEN main.is_main_member THEN member_id ELSE main.main_member_id_number END;
    NEW.main_member_dob := CASE WHEN main.is_main_member THEN member_dob ELSE main.main_member_dob END;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.sync_main_member_scheme_to_dependants() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NEW.dependent_id IS NULL AND (
    NEW.scheme_name IS DISTINCT FROM OLD.scheme_name OR
    NEW.plan IS DISTINCT FROM OLD.plan OR
    NEW.membership_number IS DISTINCT FROM OLD.membership_number
  ) THEN
    UPDATE public.patient_medical_aid AS dependant
    SET scheme_name = NEW.scheme_name,
        plan = NEW.plan,
        membership_number = NEW.membership_number
    WHERE dependant.patient_id = NEW.patient_id
      AND dependant.dependent_id IS NOT NULL
      AND dependant.same_as_main_member = true;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER sync_main_member_scheme_to_dependants
AFTER UPDATE OF scheme_name, plan, membership_number ON public.patient_medical_aid
FOR EACH ROW EXECUTE FUNCTION public.sync_main_member_scheme_to_dependants();

UPDATE public.patient_medical_aid AS dependant
SET scheme_name = main.scheme_name,
    plan = main.plan,
    membership_number = main.membership_number
FROM public.patient_medical_aid AS main
WHERE main.patient_id = dependant.patient_id
  AND main.dependent_id IS NULL
  AND dependant.dependent_id IS NOT NULL
  AND dependant.same_as_main_member = true
  AND (dependant.scheme_name IS DISTINCT FROM main.scheme_name
    OR dependant.plan IS DISTINCT FROM main.plan
    OR dependant.membership_number IS DISTINCT FROM main.membership_number);
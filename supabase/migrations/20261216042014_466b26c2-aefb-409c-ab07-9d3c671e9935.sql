CREATE OR REPLACE FUNCTION public.copy_main_member_scheme() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE main public.patient_medical_aid%ROWTYPE; member_name text; member_dob date; member_id text;
BEGIN
  IF NEW.same_as_main_member THEN
    IF NEW.dependent_id IS NULL THEN RAISE EXCEPTION 'Only a dependant can use the main member scheme'; END IF;
    SELECT * INTO main FROM public.patient_medical_aid WHERE patient_id=NEW.patient_id AND dependent_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Save the main member medical aid first'; END IF;
    IF nullif(btrim(NEW.dependent_code),'') IS NULL THEN RAISE EXCEPTION 'Enter the dependant code'; END IF;
    SELECT full_name,date_of_birth INTO member_name,member_dob FROM public.profiles WHERE id=NEW.patient_id;
    SELECT id_number INTO member_id FROM public.get_my_identity();
    NEW.scheme_name := main.scheme_name; NEW.plan := main.plan; NEW.membership_number := main.membership_number;
    NEW.is_main_member := false;
    NEW.main_member_name := CASE WHEN main.is_main_member THEN member_name ELSE main.main_member_name END;
    NEW.main_member_id_number := CASE WHEN main.is_main_member THEN member_id ELSE main.main_member_id_number END;
    NEW.main_member_dob := CASE WHEN main.is_main_member THEN member_dob ELSE main.main_member_dob END;
  END IF;
  RETURN NEW;
END $$;
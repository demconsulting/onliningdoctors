ALTER TABLE public.patient_medical_aid ADD COLUMN same_as_main_member boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION public.copy_main_member_scheme() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE main public.patient_medical_aid%ROWTYPE; member public.profiles%ROWTYPE;
BEGIN
  IF NEW.same_as_main_member THEN
    IF NEW.dependent_id IS NULL THEN RAISE EXCEPTION 'Only a dependant can use the main member scheme'; END IF;
    SELECT * INTO main FROM public.patient_medical_aid WHERE patient_id=NEW.patient_id AND dependent_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Save the main member medical aid first'; END IF;
    IF nullif(btrim(NEW.dependent_code),'') IS NULL THEN RAISE EXCEPTION 'Enter the dependant code'; END IF;
    SELECT * INTO member FROM public.profiles WHERE id=NEW.patient_id;
    NEW.scheme_name := main.scheme_name; NEW.plan := main.plan; NEW.membership_number := main.membership_number;
    NEW.is_main_member := false;
    NEW.main_member_name := CASE WHEN main.is_main_member THEN member.full_name ELSE main.main_member_name END;
    NEW.main_member_id_number := CASE WHEN main.is_main_member THEN member.id_number ELSE main.main_member_id_number END;
    NEW.main_member_dob := CASE WHEN main.is_main_member THEN member.date_of_birth ELSE main.main_member_dob END;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER copy_main_member_scheme BEFORE INSERT OR UPDATE ON public.patient_medical_aid FOR EACH ROW EXECUTE FUNCTION public.copy_main_member_scheme();

CREATE OR REPLACE FUNCTION public.save_dependent_medical_info(_dependent_id uuid, _blood_type text, _allergies text, _chronic_conditions text, _current_medications text, _height_cm numeric, _weight_kg numeric, _emergency_contact_name text, _emergency_contact_phone text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.dependents WHERE id=_dependent_id AND guardian_id=uid) THEN
    RAISE EXCEPTION 'Only the guardian can save this dependant medical information' USING ERRCODE='42501';
  END IF;
  IF (_height_cm IS NOT NULL AND (_height_cm <= 0 OR _height_cm > 300)) OR (_weight_kg IS NOT NULL AND (_weight_kg <= 0 OR _weight_kg > 700)) THEN
    RAISE EXCEPTION 'Enter a valid height and weight';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(_dependent_id::text));
  INSERT INTO public.patient_medical_info(patient_id,dependent_id,blood_type,allergies,chronic_conditions,current_medications,height_cm,weight_kg,emergency_contact_name,emergency_contact_phone)
  VALUES(uid,_dependent_id,_blood_type,_allergies,_chronic_conditions,_current_medications,_height_cm,_weight_kg,_emergency_contact_name,_emergency_contact_phone)
  ON CONFLICT (dependent_id) WHERE dependent_id IS NOT NULL DO UPDATE SET
    blood_type=EXCLUDED.blood_type,allergies=EXCLUDED.allergies,chronic_conditions=EXCLUDED.chronic_conditions,current_medications=EXCLUDED.current_medications,
    height_cm=EXCLUDED.height_cm,weight_kg=EXCLUDED.weight_kg,emergency_contact_name=EXCLUDED.emergency_contact_name,emergency_contact_phone=EXCLUDED.emergency_contact_phone;
  UPDATE public.dependents SET allergies=_allergies,chronic_conditions=_chronic_conditions,emergency_contact_name=_emergency_contact_name,emergency_contact_phone=_emergency_contact_phone WHERE id=_dependent_id AND guardian_id=uid;
END $$;
REVOKE ALL ON FUNCTION public.save_dependent_medical_info(uuid,text,text,text,text,numeric,numeric,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_dependent_medical_info(uuid,text,text,text,text,numeric,numeric,text,text) TO authenticated;

DO $$ DECLARE definition text; BEGIN
  SELECT pg_get_functiondef('public.get_assigned_patient_detail(uuid)'::regprocedure) INTO definition;
  definition := replace(definition, 'm ON m.patient_id = p.id', 'm ON m.patient_id = p.id AND m.dependent_id IS NULL');
  EXECUTE definition;
  SELECT pg_get_functiondef('private.get_current_consultation_history(uuid)'::regprocedure) INTO definition;
  definition := replace(definition, 'm ON m.patient_id = p.id', 'm ON m.patient_id = p.id AND m.dependent_id IS NULL');
  definition := replace(definition, '''allergies'', d.allergies, ''chronic_conditions'', d.chronic_conditions, ''medical_notes'', d.medical_notes', '''allergies'', coalesce(m.allergies,d.allergies), ''chronic_conditions'', coalesce(m.chronic_conditions,d.chronic_conditions), ''medical_notes'', d.medical_notes, ''blood_type'', m.blood_type, ''current_medications'', m.current_medications, ''height_cm'', m.height_cm, ''weight_kg'', m.weight_kg');
  definition := replace(definition, 'FROM public.dependents d' || chr(10) || '    WHERE d.id', 'FROM public.dependents d LEFT JOIN public.patient_medical_info m ON m.dependent_id = d.id AND m.patient_id = d.guardian_id' || chr(10) || '    WHERE d.id');
  EXECUTE definition;
END $$;
ALTER TABLE public.patient_medical_info ADD COLUMN dependent_id uuid REFERENCES public.dependents(id) ON DELETE CASCADE;
ALTER TABLE public.patient_medical_info DROP CONSTRAINT IF EXISTS patient_medical_info_patient_id_key;
CREATE UNIQUE INDEX patient_medical_info_self_key ON public.patient_medical_info (patient_id) WHERE dependent_id IS NULL;
CREATE UNIQUE INDEX patient_medical_info_dependent_key ON public.patient_medical_info (dependent_id) WHERE dependent_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.owns_medical_info_row(_patient_id uuid, _dependent_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT _patient_id = auth.uid() AND (_dependent_id IS NULL OR EXISTS (
    SELECT 1 FROM public.dependents d WHERE d.id = _dependent_id AND d.guardian_id = auth.uid()));
$$;

DROP POLICY IF EXISTS "Patients can update own medical info" ON public.patient_medical_info;
DROP POLICY IF EXISTS "Patients can upsert own medical info" ON public.patient_medical_info;
DROP POLICY IF EXISTS "Patients can view own medical info" ON public.patient_medical_info;
DROP POLICY IF EXISTS "Doctors can view medical info for current patients" ON public.patient_medical_info;

CREATE POLICY "Patients can view own medical info" ON public.patient_medical_info FOR SELECT TO authenticated
  USING (public.owns_medical_info_row(patient_id, dependent_id));
CREATE POLICY "Patients can upsert own medical info" ON public.patient_medical_info FOR INSERT TO authenticated
  WITH CHECK (public.owns_medical_info_row(patient_id, dependent_id));
CREATE POLICY "Patients can update own medical info" ON public.patient_medical_info FOR UPDATE TO authenticated
  USING (public.owns_medical_info_row(patient_id, dependent_id))
  WITH CHECK (public.owns_medical_info_row(patient_id, dependent_id));
CREATE POLICY "Doctors can view medical info for current patients" ON public.patient_medical_info FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.appointments a
  WHERE a.patient_id = patient_medical_info.patient_id
    AND a.doctor_id = auth.uid()
    AND a.dependent_id IS NOT DISTINCT FROM patient_medical_info.dependent_id
    AND ((a.status = 'confirmed' AND a.scheduled_at >= now() - interval '1 day')
      OR (a.status = 'completed' AND a.scheduled_at >= now() - interval '90 days'))));

INSERT INTO public.patient_medical_info (patient_id, dependent_id, allergies, chronic_conditions, emergency_contact_name, emergency_contact_phone)
SELECT d.guardian_id, d.id, d.allergies, d.chronic_conditions, d.emergency_contact_name, d.emergency_contact_phone
FROM public.dependents d
WHERE EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = d.guardian_id)
  AND NOT EXISTS (SELECT 1 FROM public.patient_medical_info m WHERE m.dependent_id = d.id);

DROP TRIGGER IF EXISTS trg_dependents_set_is_minor ON public.dependents;
DROP FUNCTION IF EXISTS public.set_dependent_is_minor();
ALTER TABLE public.dependents DROP COLUMN is_minor;
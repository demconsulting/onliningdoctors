CREATE OR REPLACE FUNCTION public.submit_patient_identity(
  _id_type text,
  _id_country_code text,
  _id_number text,
  _file_name text,
  _file_path text,
  _mime_type text,
  _file_size bigint
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_document_id uuid;
  v_id_type text := lower(trim(_id_type));
  v_country text := upper(trim(_id_country_code));
  v_id_number text := upper(trim(_id_number));
  v_status text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_id_type NOT IN ('national_id', 'passport') THEN
    RAISE EXCEPTION 'Select a valid ID type';
  END IF;

  IF v_country !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'Select the issuing country';
  END IF;

  IF length(v_id_number) < 4 OR length(v_id_number) > 64 THEN
    RAISE EXCEPTION 'Enter a valid ID or passport number';
  END IF;

  IF _file_name IS NULL OR length(trim(_file_name)) = 0 OR length(_file_name) > 255
     OR _file_path IS NULL OR _file_path NOT LIKE v_user::text || '/%'
     OR _file_size IS NULL OR _file_size <= 0 THEN
    RAISE EXCEPTION 'Upload a valid identity document';
  END IF;

  PERFORM 1 FROM public.profiles WHERE id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient profile not found';
  END IF;

  SELECT pd.verification_status INTO v_status
  FROM public.patient_documents pd
  WHERE pd.patient_id = v_user
    AND pd.document_type IN ('id_document', 'passport', 'id_copy')
  ORDER BY CASE pd.verification_status
    WHEN 'verified' THEN 0
    WHEN 'pending' THEN 1
    WHEN 'rejected' THEN 2
    ELSE 3
  END, pd.created_at DESC
  LIMIT 1;

  IF v_status IN ('pending', 'verified') THEN
    RAISE EXCEPTION 'Your identity document has already been submitted';
  END IF;

  UPDATE public.profiles
  SET id_type = v_id_type,
      id_country_code = v_country,
      id_number = v_id_number,
      updated_at = now()
  WHERE id = v_user;

  INSERT INTO public.patient_documents (
    patient_id, file_name, file_path, mime_type, file_size,
    document_type, verification_status
  ) VALUES (
    v_user, trim(_file_name), _file_path, _mime_type, _file_size,
    CASE WHEN v_id_type = 'passport' THEN 'passport' ELSE 'id_document' END,
    'pending'
  )
  RETURNING id INTO v_document_id;

  RETURN v_document_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_patient_identity(text, text, text, text, text, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_patient_identity(text, text, text, text, text, text, bigint) TO authenticated;
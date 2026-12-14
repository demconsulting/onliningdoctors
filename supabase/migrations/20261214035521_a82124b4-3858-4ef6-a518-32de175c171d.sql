CREATE OR REPLACE FUNCTION public.get_patient_id_verification_status(_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _user IS DISTINCT FROM auth.uid() AND NOT public.is_platform_admin(auth.uid()) THEN NULL
    ELSE COALESCE(
      (SELECT pd.verification_status
       FROM public.patient_documents pd
       WHERE pd.patient_id = _user
         AND pd.document_type IN ('id_document', 'passport', 'id_copy')
       ORDER BY CASE pd.verification_status
         WHEN 'verified' THEN 0
         WHEN 'pending' THEN 1
         WHEN 'rejected' THEN 2
         ELSE 3
       END, pd.created_at DESC
       LIMIT 1),
      'not_uploaded'
    )
  END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_patient_id_verification_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_patient_id_verification_status(uuid) TO authenticated;
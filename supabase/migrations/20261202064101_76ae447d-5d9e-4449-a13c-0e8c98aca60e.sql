CREATE OR REPLACE FUNCTION public.can_impersonate(_user_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT _user_id = auth.uid() AND EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role::text IN ('platform_admin', 'super_admin'));
$$;

CREATE OR REPLACE FUNCTION public.get_patient_id_verification_status(_user uuid)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT CASE WHEN _user IS DISTINCT FROM auth.uid() AND NOT public.is_platform_admin(auth.uid()) THEN NULL ELSE
  COALESCE(
    (SELECT verification_status FROM public.patient_documents
      WHERE patient_id = _user AND document_type IN ('id_document','passport')
      ORDER BY CASE verification_status WHEN 'verified' THEN 0 WHEN 'pending' THEN 1 WHEN 'rejected' THEN 2 ELSE 3 END, created_at DESC
      LIMIT 1),
    'not_uploaded') END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_doctor_payout_target(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_doctor_payout_target(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.guard_practice_privileged_fields()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL
     OR has_role(uid, 'admin'::app_role)
     OR has_role(uid, 'super_admin'::app_role)
     OR has_role(uid, 'platform_admin'::app_role) THEN
    RETURN NEW;
  END IF;
  NEW.status := OLD.status;
  NEW.paystack_subaccount_code := OLD.paystack_subaccount_code;
  NEW.is_payout_verified := OLD.is_payout_verified;
  NEW.approved_at := OLD.approved_at;
  NEW.approved_by := OLD.approved_by;
  NEW.rejection_reason := OLD.rejection_reason;
  NEW.owner_id := OLD.owner_id;
  -- Owner-only settings
  IF OLD.owner_id IS DISTINCT FROM uid AND NOT EXISTS (
    SELECT 1 FROM public.practice_members
    WHERE practice_id = OLD.id AND user_id = uid AND status = 'active' AND role = 'owner') THEN
    NEW.nurses_can_support_consultations := OLD.nurses_can_support_consultations;
    NEW.is_active := OLD.is_active;
  END IF;
  RETURN NEW;
END;
$$;
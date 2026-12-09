CREATE OR REPLACE FUNCTION public.guard_practice_privileged_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR has_role(uid, 'admin'::app_role) OR has_role(uid, 'super_admin'::app_role) OR has_role(uid, 'platform_admin'::app_role) THEN RETURN NEW; END IF;
  NEW.status := OLD.status;
  NEW.paystack_subaccount_code := OLD.paystack_subaccount_code;
  NEW.is_payout_verified := OLD.is_payout_verified;
  NEW.approved_at := OLD.approved_at;
  NEW.approved_by := OLD.approved_by;
  NEW.rejection_reason := OLD.rejection_reason;
  NEW.owner_id := OLD.owner_id;
  NEW.owner_doctor_name := OLD.owner_doctor_name;
  NEW.owner_hpcsa_number := OLD.owner_hpcsa_number;
  IF OLD.owner_id IS DISTINCT FROM uid AND NOT EXISTS (SELECT 1 FROM public.practice_members WHERE practice_id = OLD.id AND user_id = uid AND status = 'active' AND role = 'owner') THEN
    NEW.nurses_can_support_consultations := OLD.nurses_can_support_consultations;
    NEW.is_active := OLD.is_active;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION private.prepare_practice_registration()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE owner_record record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT d.license_number, d.title, p.full_name INTO owner_record FROM public.doctors d JOIN public.profiles p ON p.id=d.profile_id WHERE d.profile_id=NEW.owner_id AND d.is_verified LIMIT 1;
    IF FOUND THEN
      NEW.owner_hpcsa_number := owner_record.license_number;
      NEW.owner_doctor_name := trim(concat_ws(' ', coalesce(nullif(trim(owner_record.title), ''), 'Dr.'), owner_record.full_name));
      IF NEW.bhf_number IS NULL OR trim(NEW.bhf_number) !~ '^[0-9]{7}$' THEN RAISE EXCEPTION 'BHF practice number must contain exactly 7 digits'; END IF;
      NEW.bhf_number := trim(NEW.bhf_number);
      IF nullif(trim(NEW.practice_number), '') IS NULL THEN NEW.practice_number := NEW.bhf_number; END IF;
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.bhf_number IS DISTINCT FROM OLD.bhf_number THEN
    IF nullif(trim(NEW.bhf_number), '') IS NOT NULL AND trim(NEW.bhf_number) !~ '^[0-9]{7}$' THEN RAISE EXCEPTION 'BHF practice number must contain exactly 7 digits'; END IF;
    NEW.bhf_number := nullif(trim(NEW.bhf_number), '');
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.prepare_practice_registration() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER prepare_practice_registration BEFORE INSERT OR UPDATE ON public.practices FOR EACH ROW EXECUTE FUNCTION private.prepare_practice_registration();
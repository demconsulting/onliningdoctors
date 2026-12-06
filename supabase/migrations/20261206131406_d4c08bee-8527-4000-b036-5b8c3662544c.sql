ALTER FUNCTION private.validate_doctor_hpcsa() SECURITY DEFINER;
ALTER FUNCTION private.validate_practice_hpcsa() SECURITY DEFINER;
ALTER FUNCTION private.validate_recruitment_prospect_hpcsa() SECURITY DEFINER;
ALTER FUNCTION public.validate_practice_member_credentials() SECURITY DEFINER;
ALTER FUNCTION public.validate_practice_member_credentials() SET search_path = '';
REVOKE EXECUTE ON FUNCTION public.validate_practice_member_credentials() FROM PUBLIC, anon, authenticated;
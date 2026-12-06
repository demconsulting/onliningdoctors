DROP POLICY IF EXISTS "Appointment parties can view each other profiles" ON public.profiles;
DO $$ DECLARE patient uuid; doctor uuid; claims text:=current_setting('request.jwt.claims',true); BEGIN
SELECT p.id INTO patient FROM public.profiles p WHERE EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role='patient') AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role<>'patient') LIMIT 1;
SELECT d.profile_id INTO doctor FROM public.doctors d WHERE d.is_verified AND NOT d.is_suspended AND d.profile_id<>patient LIMIT 1;
IF patient IS NULL OR doctor IS NULL THEN RAISE EXCEPTION 'Non-admin profile test fixtures missing'; END IF;
PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',patient,'role','authenticated')::text,true);
EXECUTE 'SET LOCAL ROLE authenticated';
IF EXISTS(SELECT 1 FROM public.profiles WHERE id=doctor) THEN RAISE EXCEPTION 'Patient can read full doctor profile'; END IF;
IF EXISTS(SELECT 1 FROM public.doctors WHERE profile_id=doctor) THEN RAISE EXCEPTION 'Patient can read full doctor banking record'; END IF;
EXECUTE 'RESET ROLE';
PERFORM set_config('request.jwt.claims',coalesce(claims,''),true);
END $$;
CREATE OR REPLACE FUNCTION public.normalize_doctor_name(_title text, _full_name text)
RETURNS TABLE(title text, full_name text) LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE n text := btrim(coalesce(_full_name,'')); t text := nullif(btrim(_title),''); prefix text; BEGIN
LOOP
prefix := substring(n from '(?i)^(assoc\.?\s+prof\.?|prof\.?|dr\.?)(?:\s+|$)');
EXIT WHEN prefix IS NULL;
IF n = btrim(coalesce(_full_name,'')) THEN t := CASE WHEN lower(prefix) LIKE 'assoc%' THEN 'Assoc. Prof.' WHEN lower(prefix) LIKE 'prof%' THEN 'Prof.' ELSE 'Dr.' END; END IF;
n := btrim(regexp_replace(n,'(?i)^(assoc\.?\s+prof\.?|prof\.?|dr\.?)(\s+|$)',''));
END LOOP;
IF lower(t) IN ('dr','dr.') THEN t := 'Dr.'; ELSIF lower(t) IN ('prof','prof.') THEN t := 'Prof.'; ELSIF lower(t) ~ '^assoc\.?\s+prof\.?$' THEN t := 'Assoc. Prof.'; END IF;
RETURN QUERY SELECT t,n; END $$;
REVOKE ALL ON FUNCTION public.normalize_doctor_name(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_doctor_name(text,text) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.normalize_doctor_profile_name() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE v_title text; v_name text; BEGIN
IF EXISTS (SELECT 1 FROM public.doctors WHERE profile_id=NEW.id) THEN
SELECT x.title,x.full_name INTO v_title,v_name FROM public.doctors d CROSS JOIN LATERAL public.normalize_doctor_name(d.title,NEW.full_name) x WHERE d.profile_id=NEW.id;
NEW.full_name := v_name;
UPDATE public.doctors SET title=v_title WHERE profile_id=NEW.id AND title IS DISTINCT FROM v_title;
END IF;
RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.normalize_doctor_profile_name() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER normalize_doctor_profile_name BEFORE INSERT OR UPDATE OF full_name ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.normalize_doctor_profile_name();

CREATE OR REPLACE FUNCTION public.normalize_doctor_registration_name() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE v_name text; v_title text; BEGIN
SELECT x.full_name,x.title INTO v_name,v_title FROM public.profiles p CROSS JOIN LATERAL public.normalize_doctor_name(NEW.title,p.full_name) x WHERE p.id=NEW.profile_id;
IF FOUND THEN
NEW.title := v_title;
UPDATE public.profiles SET full_name=v_name WHERE id=NEW.profile_id AND full_name IS DISTINCT FROM v_name;
END IF;
RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.normalize_doctor_registration_name() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER normalize_doctor_registration_name BEFORE INSERT ON public.doctors FOR EACH ROW EXECUTE FUNCTION public.normalize_doctor_registration_name();

UPDATE public.profiles p SET full_name = btrim(p.full_name) WHERE EXISTS (SELECT 1 FROM public.doctors d WHERE d.profile_id=p.id) AND p.full_name ~* '^\s*(assoc\.?\s+prof\.?|prof\.?|dr\.?)(\s+|$)';

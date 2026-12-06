DO $$ DECLARE definition text; BEGIN
SELECT pg_get_functiondef('public.group_practice_members(uuid)'::regprocedure) INTO definition;
IF position('''full_name'',p.full_name' in definition)=0 THEN RAISE EXCEPTION 'Unexpected practice member name definition'; END IF;
EXECUTE replace(definition,'''full_name'',p.full_name','''full_name'',concat_ws('' '',nullif(btrim(d.title),''''),p.full_name)');
END $$;
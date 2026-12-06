DO $$ DECLARE definition text; BEGIN
SELECT pg_get_functiondef('private.get_appointment_display_names(uuid[])'::regprocedure) INTO definition;
IF position('SELECT a.id,dp.full_name,dp.avatar_url' in definition)=0 THEN RAISE EXCEPTION 'Unexpected appointment name definition'; END IF;
EXECUTE replace(definition,'SELECT a.id,dp.full_name,dp.avatar_url','SELECT a.id,CASE WHEN dp.full_name IS NULL THEN NULL ELSE concat_ws('' '',nullif(btrim(d.title),''''),dp.full_name) END,dp.avatar_url');
SELECT pg_get_functiondef('private.get_current_consultation_history(uuid)'::regprocedure) INTO definition;
IF position('''doctor_name'', p.full_name' in definition)=0 THEN RAISE EXCEPTION 'Unexpected consultation history name definition'; END IF;
EXECUTE replace(definition,'''doctor_name'', p.full_name','''doctor_name'', CASE WHEN p.full_name IS NULL THEN NULL ELSE concat_ws('' '',nullif(btrim(d.title),''''),p.full_name) END');
END $$;
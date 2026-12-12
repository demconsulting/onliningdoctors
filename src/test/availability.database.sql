-- All fixture writes are rolled back by the sentinel exception.
DO $$
DECLARE owner uuid; before_count int;
BEGIN
  BEGIN
    SELECT profile_id INTO owner FROM public.doctors ORDER BY profile_id LIMIT 1;
    IF owner IS NULL THEN RAISE EXCEPTION 'Availability test needs an existing doctor'; END IF;
    DELETE FROM public.doctor_availability WHERE doctor_id=owner;
    INSERT INTO public.doctor_availability(doctor_id,day_of_week,start_time,end_time,slot_duration_minutes) VALUES(owner,0,'09:00','12:00',30);
    BEGIN
      INSERT INTO public.doctor_availability(doctor_id,day_of_week,start_time,end_time,slot_duration_minutes) VALUES(owner,0,'09:00','17:00',15);
      RAISE EXCEPTION 'Overlapping insert was accepted';
    EXCEPTION WHEN exclusion_violation THEN NULL; END;
    INSERT INTO public.doctor_availability(doctor_id,day_of_week,start_time,end_time,slot_duration_minutes) VALUES(owner,0,'12:00','17:00',30),(owner,1,'09:00','12:00',15);
    BEGIN
      UPDATE public.doctor_availability SET start_time='11:30' WHERE doctor_id=owner AND day_of_week=0 AND start_time='12:00';
      RAISE EXCEPTION 'Overlapping update was accepted';
    EXCEPTION WHEN exclusion_violation THEN NULL; END;
    BEGIN
      INSERT INTO public.doctor_availability(doctor_id,day_of_week,start_time,end_time,slot_duration_minutes) VALUES(owner,2,'09:15','12:00',30);
      RAISE EXCEPTION USING ERRCODE='ZX002', MESSAGE='Quarter-hour insert was accepted';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> 'Availability times must be on :00 or :30.' THEN RAISE; END IF;
    END;
    PERFORM set_config('request.jwt.claim.sub',owner::text,true);
    SELECT count(*) INTO before_count FROM public.doctor_availability WHERE doctor_id=owner;
    BEGIN
      PERFORM public.save_my_doctor_availability('[{"day_of_week":0,"start_time":"09:00","end_time":"12:00","slot_duration_minutes":30},{"day_of_week":0,"start_time":"11:30","end_time":"17:00","slot_duration_minutes":30}]'::jsonb);
      RAISE EXCEPTION 'Invalid replacement was accepted';
    EXCEPTION WHEN exclusion_violation THEN NULL; END;
    IF (SELECT count(*) FROM public.doctor_availability WHERE doctor_id=owner)<>before_count THEN RAISE EXCEPTION 'Failed replacement lost previous schedule'; END IF;
    PERFORM public.save_my_doctor_availability('[{"day_of_week":0,"start_time":"09:00","end_time":"17:00","slot_duration_minutes":30}]'::jsonb);
    IF (SELECT count(*) FROM public.doctor_availability WHERE doctor_id=owner)<>1 THEN RAISE EXCEPTION 'Valid replacement failed'; END IF;
    RAISE EXCEPTION USING ERRCODE='ZX001', MESSAGE='All availability database tests passed';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN RAISE NOTICE 'All availability database tests passed; fixtures rolled back'; END;
END $$;

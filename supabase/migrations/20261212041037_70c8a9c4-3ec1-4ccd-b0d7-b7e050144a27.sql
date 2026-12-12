CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
SET search_path TO public, extensions;
LOCK TABLE public.doctor_availability IN ACCESS EXCLUSIVE MODE;
CREATE TEMP TABLE availability_merge ON COMMIT DROP AS
WITH ordered AS (SELECT a.*, max(end_time) OVER (PARTITION BY doctor_id,day_of_week ORDER BY start_time,end_time,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) prev_end FROM public.doctor_availability a), islands AS (SELECT *,sum(CASE WHEN prev_end IS NULL OR start_time>=prev_end THEN 1 ELSE 0 END) OVER(PARTITION BY doctor_id,day_of_week ORDER BY start_time,end_time,id) grp FROM ordered)
SELECT doctor_id,day_of_week,grp,array_agg(id ORDER BY (end_time-start_time) DESC,slot_duration_minutes DESC,id) ids,min(start_time) start_time,max(end_time) end_time,bool_or(is_available) is_available,(array_agg(slot_duration_minutes ORDER BY (end_time-start_time) DESC,slot_duration_minutes DESC,id))[1] duration FROM islands GROUP BY doctor_id,day_of_week,grp HAVING count(*)>1;
DELETE FROM public.doctor_availability a USING availability_merge m WHERE a.id=ANY(m.ids) AND a.id<>m.ids[1];
UPDATE public.doctor_availability a SET start_time=m.start_time,end_time=m.end_time,is_available=m.is_available,slot_duration_minutes=m.duration FROM availability_merge m WHERE a.id=m.ids[1];
CREATE OR REPLACE FUNCTION public.validate_availability_range() RETURNS trigger LANGUAGE plpgsql SET search_path TO public AS $$ BEGIN
 IF NEW.day_of_week IS NULL OR NEW.day_of_week NOT BETWEEN 0 AND 6 OR NEW.start_time IS NULL OR NEW.end_time IS NULL OR NEW.start_time>=NEW.end_time THEN RAISE EXCEPTION 'Start must be before end on a valid day.'; END IF;
 IF mod(extract(epoch FROM NEW.start_time)::numeric,1800)<>0 OR mod(extract(epoch FROM NEW.end_time)::numeric,1800)<>0 THEN RAISE EXCEPTION 'Availability times must be on :00 or :30.'; END IF;
 IF NEW.slot_duration_minutes IS NULL OR NEW.slot_duration_minutes<=0 THEN RAISE EXCEPTION 'Visit duration must be positive.'; END IF;
 RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.validate_availability_range() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_availability_range BEFORE INSERT OR UPDATE ON public.doctor_availability FOR EACH ROW EXECUTE FUNCTION public.validate_availability_range();
ALTER TABLE public.doctor_availability ADD CONSTRAINT doctor_availability_no_overlap EXCLUDE USING gist (doctor_id WITH =,day_of_week WITH =,int4range(extract(epoch FROM start_time)::int,extract(epoch FROM end_time)::int,'[)') WITH &&);
CREATE OR REPLACE FUNCTION public.save_my_doctor_availability(_ranges jsonb) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path TO public AS $$ BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to save availability.'; END IF;
 IF _ranges IS NULL OR jsonb_typeof(_ranges)<>'array' THEN RAISE EXCEPTION 'Supply weekly availability ranges.'; END IF;
 DELETE FROM public.doctor_availability WHERE doctor_id=auth.uid();
 INSERT INTO public.doctor_availability(doctor_id,day_of_week,start_time,end_time,is_available,slot_duration_minutes) SELECT auth.uid(),r.day_of_week,r.start_time,r.end_time,true,r.slot_duration_minutes FROM jsonb_to_recordset(_ranges) AS r(day_of_week int,start_time time,end_time time,slot_duration_minutes int);
END $$;
REVOKE ALL ON FUNCTION public.save_my_doctor_availability(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_my_doctor_availability(jsonb) TO authenticated;
RESET search_path;
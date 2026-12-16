ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS cancelled_by text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS call_connected_at timestamptz;

ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS appointments_cancelled_by_check;
ALTER TABLE public.appointments ADD CONSTRAINT appointments_cancelled_by_check
  CHECK (cancelled_by IS NULL OR cancelled_by IN ('patient','doctor','practice','admin','system'));

CREATE OR REPLACE FUNCTION public.guard_appointment_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := auth.uid();
  rpc_action text := coalesce(current_setting('app.appointment_action', true), '');
  admin_actor boolean := false;
  doctor_actor boolean := false;
  staff_actor boolean := false;
  patient_actor boolean := false;
  actor text;
BEGIN
  IF uid IS NULL THEN
    actor := 'system';
  ELSE
    admin_actor := has_role(uid, 'admin'::app_role)
                OR has_role(uid, 'super_admin'::app_role)
                OR has_role(uid, 'platform_admin'::app_role);
    IF NOT admin_actor THEN
      doctor_actor := (OLD.doctor_id = uid) OR EXISTS (
        SELECT 1 FROM public.doctors d
        WHERE d.profile_id = uid AND (d.profile_id = OLD.doctor_id OR d.id = OLD.doctor_id)
      );
      staff_actor := EXISTS (
        SELECT 1 FROM public.doctors d
        JOIN public.practice_members pm ON pm.practice_id = d.practice_id
        WHERE (d.profile_id = OLD.doctor_id OR d.id = OLD.doctor_id)
          AND pm.user_id = uid AND pm.status = 'active'::practice_member_status
      );
      patient_actor := (OLD.patient_id = uid) OR EXISTS (
        SELECT 1 FROM public.dependents dp
        WHERE dp.id = OLD.dependent_id AND (dp.guardian_id = uid OR dp.linked_user_id = uid)
      );
    END IF;
    actor := CASE WHEN admin_actor THEN 'admin' WHEN doctor_actor THEN 'doctor'
                  WHEN staff_actor THEN 'practice' WHEN patient_actor THEN 'patient' END;
  END IF;

  -- Server-owned fields: who cancelled, when, and whether the call connected.
  IF rpc_action <> 'connect' AND uid IS NOT NULL THEN
    NEW.call_connected_at := OLD.call_connected_at;
  END IF;
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    NEW.cancelled_by := CASE WHEN uid IS NULL THEN coalesce(NEW.cancelled_by, 'system') ELSE actor END;
    NEW.cancelled_at := now();
  ELSIF NEW.status IS DISTINCT FROM 'cancelled' THEN
    NEW.cancelled_by := NULL;
    NEW.cancelled_at := NULL;
  ELSIF uid IS NOT NULL THEN
    NEW.cancelled_by := OLD.cancelled_by;
    NEW.cancelled_at := OLD.cancelled_at;
  END IF;

  IF uid IS NULL OR admin_actor THEN
    RETURN NEW;
  END IF;

  IF doctor_actor OR staff_actor THEN
    NEW.id := OLD.id;
    NEW.patient_id := OLD.patient_id;
    NEW.doctor_id := OLD.doctor_id;
    NEW.dependent_id := OLD.dependent_id;
    NEW.pricing_tier_id := OLD.pricing_tier_id;
    NEW.pricing_tier_type := OLD.pricing_tier_type;
    NEW.payment_method_type := OLD.payment_method_type;
    NEW.medical_aid_request_id := OLD.medical_aid_request_id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;

    IF OLD.patient_id IS NOT NULL THEN
      NEW.patient_name := OLD.patient_name;
      NEW.patient_phone := OLD.patient_phone;
      NEW.patient_email := OLD.patient_email;
      NEW.reason := OLD.reason;
    END IF;

    RETURN NEW;
  END IF;

  IF patient_actor THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled'
       AND NOT (rpc_action = 'doctor_no_show' AND NEW.status = 'doctor_no_show') THEN
      RAISE EXCEPTION 'Patients may only cancel their appointments';
    END IF;
    NEW.id := OLD.id;
    NEW.patient_id := OLD.patient_id;
    NEW.doctor_id := OLD.doctor_id;
    NEW.dependent_id := OLD.dependent_id;
    NEW.pricing_tier_id := OLD.pricing_tier_id;
    NEW.pricing_tier_type := OLD.pricing_tier_type;
    NEW.payment_method_type := OLD.payment_method_type;
    NEW.medical_aid_request_id := OLD.medical_aid_request_id;
    IF rpc_action <> 'reschedule' THEN
      NEW.scheduled_at := OLD.scheduled_at;
      NEW.end_time := OLD.end_time;
      NEW.duration_minutes := OLD.duration_minutes;
    END IF;
    NEW.appointment_type := OLD.appointment_type;
    NEW.notes := OLD.notes;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.expire_stale_payments()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE appointments
  SET status = 'cancelled',
      cancelled_by = 'system',
      cancellation_reason = coalesce(cancellation_reason, 'Payment was not completed in time'),
      updated_at = now()
  WHERE status = 'awaiting_payment'
    AND created_at < now() - interval '5 minutes';

  UPDATE payments
  SET status = 'expired', updated_at = now()
  WHERE status = 'pending'
    AND created_at < now() - interval '5 minutes';
END;
$function$;

-- Whether the caller is the patient, or the guardian / linked adult of the dependant.
CREATE OR REPLACE FUNCTION private.is_appointment_patient(_patient_id uuid, _dependent_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    _patient_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.dependents d WHERE d.id = _dependent_id
               AND (d.guardian_id = auth.uid() OR (d.linked_user_id = auth.uid() AND d.consent_accepted_at IS NOT NULL)))
  );
$function$;

CREATE OR REPLACE FUNCTION private.get_patient_appointment_evidence(_appointment_ids uuid[])
 RETURNS TABLE(appointment_id uuid, has_notes boolean, has_summary boolean, has_prescription boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT a.id,
    EXISTS (SELECT 1 FROM public.consultation_notes n WHERE n.appointment_id = a.id
            AND (btrim(coalesce(n.content, '')) <> '' OR btrim(coalesce(n.summary, '')) <> '')),
    EXISTS (SELECT 1 FROM public.consultation_notes n WHERE n.appointment_id = a.id AND btrim(coalesce(n.summary, '')) <> ''),
    EXISTS (SELECT 1 FROM public.prescriptions p WHERE p.appointment_id = a.id)
  FROM public.appointments a
  WHERE cardinality(_appointment_ids) <= 1000 AND a.id = ANY(_appointment_ids)
    AND private.is_appointment_patient(a.patient_id, a.dependent_id);
$function$;

CREATE OR REPLACE FUNCTION private.mark_consultation_connected(_appointment_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := auth.uid();
  a public.appointments;
  v_end timestamptz;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000'; END IF;
  SELECT * INTO a FROM public.appointments WHERE id = _appointment_id;
  IF NOT FOUND OR NOT (
    a.doctor_id = uid
    OR EXISTS (SELECT 1 FROM public.doctors d WHERE d.profile_id = uid AND d.id = a.doctor_id)
    OR private.is_appointment_patient(a.patient_id, a.dependent_id)
  ) THEN
    RAISE EXCEPTION 'Appointment not found';
  END IF;
  v_end := coalesce(a.end_time, a.scheduled_at + make_interval(mins => coalesce(a.duration_minutes, 30)));
  IF a.call_connected_at IS NOT NULL
     OR a.status NOT IN ('confirmed', 'in_progress', 'completed')
     OR now() < a.scheduled_at - interval '30 minutes'
     OR now() > v_end + interval '2 hours' THEN
    RETURN;
  END IF;
  PERFORM set_config('app.appointment_action', 'connect', true);
  UPDATE public.appointments SET call_connected_at = now() WHERE id = _appointment_id AND call_connected_at IS NULL;
  PERFORM set_config('app.appointment_action', '', true);
END;
$function$;

CREATE OR REPLACE FUNCTION private.report_doctor_no_show(_appointment_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  a public.appointments;
  v_end timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000'; END IF;
  SELECT * INTO a FROM public.appointments WHERE id = _appointment_id FOR UPDATE;
  IF NOT FOUND OR NOT private.is_appointment_patient(a.patient_id, a.dependent_id) THEN
    RAISE EXCEPTION 'Appointment not found';
  END IF;
  v_end := coalesce(a.end_time, a.scheduled_at + make_interval(mins => coalesce(a.duration_minutes, 30)));
  IF a.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Only a confirmed appointment can be reported as a doctor no-show';
  END IF;
  IF now() < v_end THEN
    RAISE EXCEPTION 'You can report a no-show once the appointment time has ended';
  END IF;
  IF now() > v_end + interval '24 hours' THEN
    RAISE EXCEPTION 'A no-show can only be reported within 24 hours after the appointment';
  END IF;
  IF a.call_connected_at IS NOT NULL THEN
    RAISE EXCEPTION 'The video call connected for this appointment, so it cannot be reported as a no-show';
  END IF;
  IF EXISTS (SELECT 1 FROM public.consultation_notes n WHERE n.appointment_id = a.id
             AND (btrim(coalesce(n.content, '')) <> '' OR btrim(coalesce(n.summary, '')) <> ''))
     OR EXISTS (SELECT 1 FROM public.prescriptions p WHERE p.appointment_id = a.id) THEN
    RAISE EXCEPTION 'This appointment has consultation notes or a prescription, so it cannot be reported as a no-show';
  END IF;
  PERFORM set_config('app.appointment_action', 'doctor_no_show', true);
  UPDATE public.appointments SET status = 'doctor_no_show' WHERE id = a.id;
  PERFORM set_config('app.appointment_action', '', true);
END;
$function$;

CREATE OR REPLACE FUNCTION private.reschedule_appointment(_appointment_id uuid, _new_start timestamptz)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  a public.appointments;
  v_doctor uuid;
  v_end timestamptz;
  v_patient text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000'; END IF;
  IF _new_start IS NULL THEN RAISE EXCEPTION 'Choose a new time'; END IF;
  SELECT * INTO a FROM public.appointments WHERE id = _appointment_id FOR UPDATE;
  IF NOT FOUND OR NOT private.is_appointment_patient(a.patient_id, a.dependent_id) THEN
    RAISE EXCEPTION 'Appointment not found';
  END IF;
  IF a.status NOT IN ('pending', 'confirmed') OR a.appointment_type <> 'online' THEN
    RAISE EXCEPTION 'Only an upcoming online appointment can be rescheduled';
  END IF;
  IF now() > a.scheduled_at - interval '24 hours' THEN
    RAISE EXCEPTION 'Rescheduling closes 24 hours before the appointment';
  END IF;
  IF _new_start = a.scheduled_at THEN
    RAISE EXCEPTION 'Choose a different time from the current one';
  END IF;

  v_doctor := coalesce((SELECT d.profile_id FROM public.doctors d WHERE a.doctor_id IN (d.profile_id, d.id) LIMIT 1), a.doctor_id);
  PERFORM pg_advisory_xact_lock(hashtext('appointment-slot:' || v_doctor::text));

  SELECT s.end_at INTO v_end
  FROM private.list_available_doctor_slots(v_doctor, now(), now() + interval '15 days') s
  WHERE s.start_at = _new_start
  LIMIT 1;
  IF v_end IS NULL OR public.check_appointment_conflict(a.doctor_id, _new_start, v_end, a.id) THEN
    RAISE EXCEPTION 'That time is no longer available. Please choose another.';
  END IF;

  PERFORM set_config('app.appointment_action', 'reschedule', true);
  UPDATE public.appointments
     SET scheduled_at = _new_start,
         end_time = v_end,
         duration_minutes = (extract(epoch FROM v_end - _new_start) / 60)::int
   WHERE id = a.id;
  PERFORM set_config('app.appointment_action', '', true);

  -- Reminders already sent for the old time must go out again for the new one.
  DELETE FROM public.booking_email_log WHERE appointment_id = a.id AND email_type LIKE 'reminder%';

  SELECT coalesce(dep.full_name, p.full_name, 'A patient') INTO v_patient
  FROM (SELECT 1) x
  LEFT JOIN public.profiles p ON p.id = a.patient_id
  LEFT JOIN public.dependents dep ON dep.id = a.dependent_id;

  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (
    v_doctor,
    'Appointment Rescheduled',
    v_patient || ' moved their appointment from '
      || to_char(a.scheduled_at AT TIME ZONE 'Africa/Johannesburg', 'Mon DD, YYYY at HH24:MI')
      || ' to ' || to_char(_new_start AT TIME ZONE 'Africa/Johannesburg', 'Mon DD, YYYY at HH24:MI') || ' (SAST).',
    'appointment',
    '/doctor'
  );
END;
$function$;

REVOKE ALL ON FUNCTION private.is_appointment_patient(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.get_patient_appointment_evidence(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.mark_consultation_connected(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.report_doctor_no_show(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.reschedule_appointment(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_appointment_patient(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.get_patient_appointment_evidence(uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.mark_consultation_connected(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.report_doctor_no_show(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.reschedule_appointment(uuid, timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_patient_appointment_evidence(_appointment_ids uuid[])
 RETURNS TABLE(appointment_id uuid, has_notes boolean, has_summary boolean, has_prescription boolean)
 LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT * FROM private.get_patient_appointment_evidence(_appointment_ids); $function$;

CREATE OR REPLACE FUNCTION public.mark_consultation_connected(_appointment_id uuid)
 RETURNS void LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT private.mark_consultation_connected(_appointment_id); $function$;

CREATE OR REPLACE FUNCTION public.report_doctor_no_show(_appointment_id uuid)
 RETURNS void LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT private.report_doctor_no_show(_appointment_id); $function$;

CREATE OR REPLACE FUNCTION public.reschedule_appointment(_appointment_id uuid, _new_start timestamptz)
 RETURNS void LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT private.reschedule_appointment(_appointment_id, _new_start); $function$;

REVOKE ALL ON FUNCTION public.get_patient_appointment_evidence(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_consultation_connected(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.report_doctor_no_show(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reschedule_appointment(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_patient_appointment_evidence(uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_consultation_connected(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.report_doctor_no_show(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reschedule_appointment(uuid, timestamptz) TO authenticated, service_role;

-- Admins are told when a paid appointment is cancelled so the refund can be reviewed.
CREATE OR REPLACE FUNCTION public.notify_admins_paid_cancellation()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_hours numeric;
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IN ('pending', 'confirmed')
     AND EXISTS (SELECT 1 FROM public.payments p WHERE p.appointment_id = NEW.id AND p.status = 'success') THEN
    v_hours := round((extract(epoch FROM NEW.scheduled_at - now()) / 3600)::numeric, 1);
    INSERT INTO public.notifications (user_id, title, message, type, link)
    SELECT DISTINCT ur.user_id,
      'Refund to review',
      'A paid appointment on ' || to_char(NEW.scheduled_at AT TIME ZONE 'Africa/Johannesburg', 'Mon DD, YYYY at HH24:MI')
        || ' (SAST) was cancelled by ' || CASE coalesce(NEW.cancelled_by, 'system')
             WHEN 'patient' THEN 'the patient' WHEN 'doctor' THEN 'the doctor' WHEN 'practice' THEN 'the practice'
             WHEN 'admin' THEN 'an administrator' ELSE 'the system' END
        || CASE WHEN v_hours >= 0 THEN ', ' || v_hours || ' hours before the start.' ELSE ' after the start time.' END
        || ' Please review the refund.',
      'alert',
      '/admin'
    FROM public.user_roles ur
    WHERE ur.role IN ('admin'::app_role, 'super_admin'::app_role, 'platform_admin'::app_role);
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_admins_paid_cancellation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_admins_paid_cancellation ON public.appointments;
CREATE TRIGGER trg_notify_admins_paid_cancellation
  AFTER UPDATE OF status ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.notify_admins_paid_cancellation();
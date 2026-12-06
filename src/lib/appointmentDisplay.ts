import { supabase } from "@/integrations/supabase/client";

export async function loadAppointmentDisplay<T extends { id: string }>(appointments: T[]) {
  if (!appointments.length) return [];
  const names = [];
  for (let offset = 0; offset < appointments.length; offset += 1000) {
    const { data, error } = await supabase.rpc("get_appointment_display_names", {
      _appointment_ids: appointments.slice(offset, offset + 1000).map(a => a.id),
    });
    if (error) throw error;
    names.push(...(data ?? []));
  }
  const byAppointment = new Map(names.map(name => [name.appointment_id, name]));
  return appointments.map(appointment => {
    const name = byAppointment.get(appointment.id);
    return {
      ...appointment,
      doctor: { full_name: name?.doctor_name, avatar_url: name?.doctor_avatar },
      patient: { full_name: name?.patient_name, avatar_url: name?.patient_avatar },
      displayDependentName: name?.dependent_name,
    };
  });
}
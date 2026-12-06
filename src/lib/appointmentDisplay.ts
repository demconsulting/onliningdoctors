import { formatDoctorName } from "@/lib/doctorName";
import { supabase } from "@/integrations/supabase/client";

export async function loadAppointmentDisplay<T extends { id: string }>(appointments: T[]) {
  if (!appointments.length) return [];
  const { data: doctors } = await supabase.rpc("list_public_doctors");
  const titles = new Map((doctors ?? []).map(doctor => [doctor.profile_id, doctor.title]));
  const countries = new Map((doctors ?? []).map(doctor => [doctor.profile_id, doctor.country]));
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
      doctor: { full_name: formatDoctorName(titles.get((appointment as T & { doctor_id?: string }).doctor_id), name?.doctor_name), avatar_url: name?.doctor_avatar, country: countries.get((appointment as T & { doctor_id?: string }).doctor_id) },
      patient: { full_name: name?.patient_name, avatar_url: name?.patient_avatar },
      displayDependentName: name?.dependent_name,
    };
  });
}
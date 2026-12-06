import { appDateKey, pickerDateKey } from "@/lib/datetime";
import { supabase } from "@/integrations/supabase/client";

export interface DoctorSlot {
  doctor_id: string;
  start_at: string;
  end_at: string;
}

// The server resolves the doctor's timezone and excludes all private busy ranges.
export async function fetchDoctorSlots(doctorId?: string): Promise<DoctorSlot[]> {
  const { data, error } = await supabase.rpc("list_available_doctor_slots", {
    _doctor_id: doctorId ?? undefined,
  });
  if (error) throw error;
  return data ?? [];
}

export function slotsOnDate(slots: DoctorSlot[], date: Date): DoctorSlot[] {
  return slots.filter(slot => appDateKey(slot.start_at) === pickerDateKey(date));
}

export function firstDoctorSlot(slots: DoctorSlot[], doctorId: string): DoctorSlot | undefined {
  return slots.filter(slot => slot.doctor_id === doctorId)
    .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))[0];
}
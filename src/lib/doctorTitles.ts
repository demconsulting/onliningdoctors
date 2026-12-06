import { supabase } from '@/integrations/supabase/client';
/** Resolve titles with the existing client's permissions, not broader profile access. */
export async function loadDoctorTitles(profileIds: string[]) {
  const titles = new Map<string, string | null>();
  for (let offset = 0; offset < profileIds.length; offset += 1000) {
    const { data, error } = await supabase.from('doctors').select('profile_id, title').in('profile_id', profileIds.slice(offset, offset + 1000));
    if (error) throw error;
    for (const doctor of data ?? []) titles.set(doctor.profile_id, doctor.title);
  }
  return titles;
}

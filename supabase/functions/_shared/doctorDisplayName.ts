import { formatDoctorName } from './doctorName.ts';
/** Uses the caller's existing authorised client; never widens access. */
export async function loadDoctorDisplayName(client: any, profileId: string, fullName?: string | null): Promise<string> {
  const { data } = await client.from('doctors').select('title').eq('profile_id', profileId).maybeSingle();
  return formatDoctorName(data?.title, fullName);
}
/** Existing editable templates sometimes include Dr before the name variable. */
export function substituteDoctorName(template: string, name: string): string {
  return template.replace(/(?:(?:Assoc\.?\s+Prof\.?|Prof\.?|Dr\.?)\s+)?\{\{doctor_name\}\}/gi, () => name);
}

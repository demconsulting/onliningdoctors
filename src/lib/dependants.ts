/** Dependant age rules: minor status is always derived from date of birth, never stored. */
export const ADULT_AGE = 18;

export function ageOn(dateOfBirth: string, today = new Date()): number {
  const [y, m, d] = dateOfBirth.split("-").map(Number);
  let age = today.getFullYear() - y;
  const month = today.getMonth() + 1;
  if (month < m || (month === m && today.getDate() < d)) age -= 1;
  return age;
}

export const isMinor = (dateOfBirth: string, today = new Date()) => ageOn(dateOfBirth, today) < ADULT_AGE;

/** A dependant who is now an adult and has no account of their own yet. */
export function needsAdultInvite(
  dep: { date_of_birth: string; linked_user_id: string | null; invitation_status: string },
  today = new Date(),
): boolean {
  return !isMinor(dep.date_of_birth, today) && !dep.linked_user_id && dep.invitation_status !== "accepted";
}

export interface GuardianContact { full_name: string | null; phone: string | null }

/** Emergency contact defaults to the guardian; any value the guardian typed wins. */
export function defaultEmergencyContact(
  current: { name: string | null | undefined; phone: string | null | undefined },
  guardian: GuardianContact | null,
) {
  return {
    name: current.name?.trim() ? current.name : guardian?.full_name || "",
    phone: current.phone?.trim() ? current.phone : guardian?.phone || "",
  };
}

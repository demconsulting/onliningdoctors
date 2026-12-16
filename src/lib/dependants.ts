import { isMinor } from "../../supabase/functions/_shared/dependantAge";
export { ADULT_AGE, ageOn, isMinor } from "../../supabase/functions/_shared/dependantAge";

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

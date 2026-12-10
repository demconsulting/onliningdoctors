import { normalizeHpcsaNumber } from "@/lib/hpcsa";
import { comparableBankName } from "@/lib/southAfricanBanks";

type Practice = { id: string; practice_name: string; owner_id: string; email: string; owner_hpcsa_number: string; bank_name: string | null; account_number: string | null };
type Doctor = { profile_id: string; license_number: string | null; bank_name: string | null; account_number: string | null };
const accountKey = (value: string | null) => (value || "").replace(/\s/g, "");
export const maskedAccount = (value: string | null) => value ? `•••• ${accountKey(value).slice(-4)}` : "Missing";

export function practiceFollowUp<T extends Practice>(practices: T[], doctors: Doctor[]) {
  return practices.map(practice => {
    const doctor = doctors.find(row => row.profile_id === practice.owner_id);
    const duplicateEmails = practices.filter(row => row.id !== practice.id && !!practice.email.trim() && row.email.trim().toLowerCase() === practice.email.trim().toLowerCase()).map(row => row.practice_name);
    const hpcsaMismatch = !!doctor && normalizeHpcsaNumber(practice.owner_hpcsa_number) !== normalizeHpcsaNumber(doctor.license_number || "");
    const bankMismatch = !!doctor && (comparableBankName(practice.bank_name) !== comparableBankName(doctor.bank_name) || accountKey(practice.account_number) !== accountKey(doctor.account_number));
    return { practice, doctor, duplicateEmails, hpcsaMismatch, bankMismatch };
  });
}
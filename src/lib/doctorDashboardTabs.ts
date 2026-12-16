// The doctor dashboard's nine tabs. Old tab names still open the right place.
export const DOCTOR_TABS = [
  { id: "today", label: "Today" },
  { id: "appointments", label: "Appointments" },
  { id: "patients", label: "Patients" },
  { id: "prescriptions", label: "Prescriptions" },
  { id: "schedule", label: "Schedule & Fees" },
  { id: "earnings", label: "Earnings & Payouts" },
  { id: "medical-aid", label: "Medical Aid" },
  { id: "profile", label: "Profile" },
  { id: "more", label: "More" },
] as const;

export type DoctorTabId = (typeof DOCTOR_TABS)[number]["id"];

const LEGACY: Record<string, { tab: DoctorTabId; view?: string }> = {
  dashboard: { tab: "today" },
  calendar: { tab: "appointments", view: "calendar" },
  "assigned-patients": { tab: "patients", view: "online" },
  "practice-patients": { tab: "patients", view: "in-person" },
  templates: { tab: "prescriptions", view: "templates" },
  availability: { tab: "schedule" },
  pricing: { tab: "schedule" },
  wallet: { tab: "earnings", view: "wallet" },
  payments: { tab: "earnings", view: "bank" },
  "practice-structure": { tab: "earnings", view: "payouts" },
  "profile-changes": { tab: "profile", view: "changes" },
  practice: { tab: "profile", view: "practice" },
  referrals: { tab: "more", view: "referrals" },
  "practice-services": { tab: "more", view: "services" },
  wellness: { tab: "more", view: "wellness" },
};

export function resolveDoctorTab(value?: string | null): { tab: DoctorTabId; view?: string } {
  const key = (value || "").trim().toLowerCase();
  if (DOCTOR_TABS.some(t => t.id === key)) return { tab: key as DoctorTabId };
  return LEGACY[key] ?? { tab: "today" };
}

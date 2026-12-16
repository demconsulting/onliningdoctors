import { bookingOptionsFromDoctor, type DoctorBookingFields } from "@/lib/bookingOptions";
import { medicalAidPaymentRoute } from "@/lib/medicalAidPayment";

/** Keeps the first row for each id so a repeated record is listed once. */
export function uniqueById<T extends { id: string }>(rows: T[] | null | undefined): T[] {
  const seen = new Set<string>();
  return (rows ?? []).filter((row) => {
    if (!row?.id || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

export interface BookingPerson { value: string; label: string }

/** "Myself" exactly once, followed by each dependant once. */
export function bookingPeople(dependents: Array<{ id: string; full_name: string; relationship?: string | null }> | null | undefined): BookingPerson[] {
  const others = uniqueById(dependents).filter((d) => d.id !== "self");
  return [
    { value: "self", label: "Myself" },
    ...others.map((d) => ({ value: d.id, label: d.relationship ? `${d.full_name} (${d.relationship})` : d.full_name })),
  ];
}

export interface SpecialtyOption { id: string; name: string }

type DoctorWithSpecialty = DoctorBookingFields & { specialty_id?: string | null; specialty?: { name?: string | null } | null };

/** Specialties that have at least one doctor a patient can book, each listed once by id. */
export function bookableSpecialties(doctors: DoctorWithSpecialty[] | null | undefined): SpecialtyOption[] {
  const byId = new Map<string, string>();
  for (const doctor of doctors ?? []) {
    const id = doctor.specialty_id;
    const name = doctor.specialty?.name;
    if (!id || !name || byId.has(id)) continue;
    if (bookingOptionsFromDoctor(doctor).bookable) byId.set(id, name);
  }
  return Array.from(byId, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export interface BookingSummaryInput {
  method: "card" | "medical_aid";
  /** The doctor's listed private consultation fee. */
  privateFee: number;
  medicalAid?: { status?: string | null; approved_rate?: number | null; copayment_amount?: number | null } | null;
  payoutReady: boolean;
}

export interface BookingSummary {
  consultationFee: number;
  /** True when the medical scheme, not the patient, is billed for the consultation fee. */
  billedToMedicalAid: boolean;
  /** Amounts the patient pays in addition to (or instead of) the consultation fee. */
  patientFees: Array<{ label: string; amount: number }>;
  /** What the patient pays for this booking. */
  total: number;
  payTo: "online" | "practice" | "none";
}

const money = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function bookingSummary(input: BookingSummaryInput): BookingSummary {
  const privateFee = money(input.privateFee);
  if (input.method === "card") {
    return { consultationFee: privateFee, billedToMedicalAid: false, patientFees: [], total: privateFee, payTo: privateFee > 0 ? "online" : "none" };
  }
  const status = input.medicalAid?.status;
  const copay = money(input.medicalAid?.copayment_amount);
  const route = medicalAidPaymentRoute({ status, copaymentAmount: copay, privateFee, payoutAccountActive: input.payoutReady });
  const payTo = route === "card" ? "online" : route;
  if (status === "private_requested") {
    return { consultationFee: privateFee, billedToMedicalAid: false, patientFees: [], total: privateFee, payTo };
  }
  const owesCopay = status === "copay_requested" && copay > 0;
  return {
    consultationFee: money(input.medicalAid?.approved_rate) || privateFee,
    billedToMedicalAid: true,
    patientFees: owesCopay ? [{ label: "Co-payment", amount: copay }] : [],
    total: owesCopay ? copay : 0,
    payTo,
  };
}

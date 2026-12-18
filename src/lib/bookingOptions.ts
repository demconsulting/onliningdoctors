export type BookingStatus = "card_and_medical_aid" | "medical_aid_only" | "card_only" | "not_bookable";

export interface DoctorBookingFields {
  card_payment?: boolean | null;
  medical_aid?: boolean | null;
  bookable?: boolean | null;
  booking_status?: string | null;
  payout_ready?: boolean | null;
}

export interface BookingOptions {
  card: boolean;
  medicalAid: boolean;
  bookable: boolean;
  status: BookingStatus;
  reasons: string[];
  payoutReady: boolean;
}

export function bookingOptionsFromDoctor(doctor: DoctorBookingFields | null | undefined): BookingOptions {
  const card = doctor?.card_payment === true;
  const medicalAid = doctor?.medical_aid === true;
  return {
    card,
    medicalAid,
    bookable: doctor?.bookable === true && (card || medicalAid),
    status: statusFromMethods(card, medicalAid),
    reasons: [],
    payoutReady: doctor?.payout_ready === true,
  };
}

export function bookingOptionsFromRpc(value: {
  card?: boolean | null;
  medical_aid?: boolean | null;
  bookable?: boolean | null;
  status?: string | null;
  reasons?: string[] | null;
  payout_ready?: boolean | null;
} | null | undefined): BookingOptions {
  const card = value?.card === true;
  const medicalAid = value?.medical_aid === true;
  return {
    card,
    medicalAid,
    bookable: value?.bookable === true && (card || medicalAid),
    status: statusFromMethods(card, medicalAid),
    reasons: Array.isArray(value?.reasons) ? value.reasons : [],
    payoutReady: value?.payout_ready === true,
  };
}

export function statusFromMethods(card: boolean, medicalAid: boolean): BookingStatus {
  if (card && medicalAid) return "card_and_medical_aid";
  if (card) return "card_only";
  if (medicalAid) return "medical_aid_only";
  return "not_bookable";
}

export function bookingStatusLabel(status: BookingStatus): string {
  switch (status) {
    case "card_and_medical_aid": return "Card + medical aid";
    case "medical_aid_only": return "Medical aid only";
    case "card_only": return "Card only";
    default: return "Not bookable";
  }
}

/**
 * Patient-facing payment wording. The server only reports medical aid when the doctor
 * accepts it and has at least one supported scheme, so "both" already implies schemes.
 */
export function publicBookingLabel(status: BookingStatus): string {
  switch (status) {
    case "card_and_medical_aid": return "Medical Aid & Card Payments";
    case "card_only": return "Card payments";
    case "medical_aid_only": return "Medical aid only";
    default: return "Coming soon";
  }
}

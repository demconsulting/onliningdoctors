// Pure, dependency-free appointment status labels shared by the web app and Edge Functions.
// Every screen (patient, doctor, admin, assistant) must label statuses through this file.

export type AppointmentStatusKey =
  | "awaiting_payment"
  | "awaiting_confirmation"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "refunded"
  | "no_show_doctor"
  | "no_show_patient"
  | "missed"
  | "expired"
  | "other";

export type AppointmentStatusTone = "warning" | "primary" | "success" | "danger" | "muted";

export interface AppointmentStatusInput {
  status?: string | null;
  scheduled_at?: string | Date | null;
  end_time?: string | Date | null;
  duration_minutes?: number | null;
  call_connected_at?: string | Date | null;
}

export interface AppointmentStatusOptions {
  now?: number | Date;
  /** Status of the appointment's payment(s); "refunded" turns the label into Refunded. */
  paymentStatus?: string | null | Array<string | null | undefined>;
}

export interface AppointmentStatusInfo {
  key: AppointmentStatusKey;
  label: string;
  tone: AppointmentStatusTone;
}

const LABELS: Record<Exclude<AppointmentStatusKey, "other">, [string, AppointmentStatusTone]> = {
  awaiting_payment: ["Awaiting payment", "warning"],
  awaiting_confirmation: ["Awaiting confirmation", "warning"],
  confirmed: ["Confirmed", "primary"],
  in_progress: ["In progress", "primary"],
  completed: ["Completed", "success"],
  cancelled: ["Cancelled", "danger"],
  refunded: ["Refunded", "muted"],
  no_show_doctor: ["No-show (doctor)", "danger"],
  no_show_patient: ["No-show (patient)", "muted"],
  missed: ["Missed", "muted"],
  expired: ["Expired", "muted"],
};

const info = (key: Exclude<AppointmentStatusKey, "other">): AppointmentStatusInfo => ({
  key, label: LABELS[key][0], tone: LABELS[key][1],
});

const ms = (v: string | Date | number | null | undefined) =>
  v == null ? NaN : v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v);

/** Scheduled end of the appointment in epoch milliseconds (NaN when no start time). */
export function appointmentEndMs(a: AppointmentStatusInput): number {
  const end = ms(a.end_time);
  if (!Number.isNaN(end)) return end;
  return ms(a.scheduled_at) + (a.duration_minutes || 30) * 60000;
}

/** Turns any unknown stored value into readable words so raw values never reach the screen. */
export function humanizeStatus(value: string | null | undefined): string {
  const words = (value || "").replace(/[_-]+/g, " ").trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Unknown";
}

export function appointmentStatus(a: AppointmentStatusInput, options: AppointmentStatusOptions = {}): AppointmentStatusInfo {
  const raw = (a.status || "").toLowerCase();
  const payments = Array.isArray(options.paymentStatus) ? options.paymentStatus : [options.paymentStatus];
  if (payments.some(p => (p || "").toLowerCase() === "refunded")) return info("refunded");

  const now = ms(options.now ?? Date.now());
  const start = ms(a.scheduled_at);
  const end = appointmentEndMs(a);
  const timed = !Number.isNaN(start);

  switch (raw) {
    case "awaiting_payment": return info("awaiting_payment");
    case "expired": return info("expired");
    case "cancelled": case "canceled": case "declined": case "rejected": return info("cancelled");
    case "refunded": return info("refunded");
    case "no_show": return info("no_show_patient");
    case "doctor_no_show": return info("no_show_doctor");
    case "completed": case "done": return info("completed");
    case "in_progress": return info("in_progress");
    case "pending": case "booked": case "paid":
      return timed && now >= end ? info("expired") : info("awaiting_confirmation");
    case "confirmed": case "scheduled":
      if (!timed || now < start) return info("confirmed");
      if (now < end) return info("in_progress");
      return a.call_connected_at ? info("completed") : info("missed");
    default:
      return { key: "other", label: humanizeStatus(raw), tone: "muted" };
  }
}

export const appointmentStatusLabel = (a: AppointmentStatusInput, options?: AppointmentStatusOptions) =>
  appointmentStatus(a, options).label;

export type CancellationViewer = "patient" | "doctor" | "staff";

export interface CancellationInput {
  cancelled_by?: string | null;
  cancellation_reason?: string | null;
}

/** Who cancelled, in the reader's words. Older rows without a recorded actor fall back to their reason text. */
export function cancelledByLabel(a: CancellationInput, viewer: CancellationViewer, doctorName = "the doctor"): string {
  const reason = a.cancellation_reason || "";
  const actor = a.cancelled_by
    || (/by patient/i.test(reason) ? "patient" : /from calendar/i.test(reason) ? "practice" : /payment/i.test(reason) ? "system" : "");
  switch (actor) {
    case "patient": return viewer === "patient" ? "Cancelled by you" : "Cancelled by the patient";
    case "doctor": return viewer === "doctor" ? "Cancelled by you" : `Cancelled by ${doctorName}`;
    case "practice": return "Cancelled by the practice";
    case "admin": return "Cancelled by Doctors Onlining support";
    case "system": return "Cancelled automatically";
    default: return "Cancelled";
  }
}

export function cancellationReasonText(a: CancellationInput): string {
  const reason = (a.cancellation_reason || "").trim();
  if (reason) return reason;
  return a.cancelled_by === "system" ? "Payment was not completed in time" : "No reason given";
}

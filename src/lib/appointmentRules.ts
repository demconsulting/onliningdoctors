// The patient-facing appointment rules the owner set. The database enforces the same limits.
import { appointmentEndMs, type AppointmentStatusInput } from "@/lib/appointmentStatus";

export const REFUND_NOTICE_HOURS = 24;
export const JOIN_OPENS_MINUTES_BEFORE = 10;
export const JOIN_GRACE_MINUTES_AFTER = 30;
export const NO_SHOW_REPORT_HOURS = 24;
export const PAYMENT_WINDOW_MINUTES = 5;

const HOUR = 3600000;
const MINUTE = 60000;

export const REFUND_RULE_TEXT =
  `Full refund if you cancel ${REFUND_NOTICE_HOURS} hours or more before the start. No refund after that.`;

interface PaymentLike { status?: string | null }

export interface PatientAppointment extends AppointmentStatusInput {
  created_at?: string | null;
  appointment_type?: string | null;
  payment_method_type?: string | null;
  cancelled_by?: string | null;
  cancellation_reason?: string | null;
  payment?: PaymentLike | PaymentLike[] | null;
}

export const paymentStatuses = (a: PatientAppointment): string[] =>
  (Array.isArray(a.payment) ? a.payment : a.payment ? [a.payment] : []).map(p => (p?.status || "").toLowerCase());

export const hasPaid = (a: PatientAppointment) => paymentStatuses(a).some(s => s === "success" || s === "refunded");

const startMs = (a: AppointmentStatusInput) =>
  a.scheduled_at instanceof Date ? a.scheduled_at.getTime() : Date.parse(a.scheduled_at || "");

/** A full refund is due only when cancelling 24 hours or more before the start. */
export const qualifiesForFullRefund = (a: AppointmentStatusInput, now = Date.now()) =>
  startMs(a) - now >= REFUND_NOTICE_HOURS * HOUR;

export const isUpcoming = (a: AppointmentStatusInput, now = Date.now()) =>
  ["pending", "confirmed"].includes(a.status || "") && now < startMs(a);

/** Rescheduling follows the same notice period as the refund rule. */
export const canReschedule = (a: PatientAppointment, now = Date.now()) =>
  isUpcoming(a, now) && a.appointment_type !== "offline" && qualifiesForFullRefund(a, now);

/** The call opens 10 minutes before the start and stays open for a short while after the end. */
export const canJoinCall = (a: PatientAppointment, now = Date.now()) =>
  a.status === "confirmed" && a.appointment_type !== "offline"
  && now >= startMs(a) - JOIN_OPENS_MINUTES_BEFORE * MINUTE
  && now <= appointmentEndMs(a) + JOIN_GRACE_MINUTES_AFTER * MINUTE;

export interface NoShowEvidence { hasNotes?: boolean; hasPrescription?: boolean }

/** Only when the call never connected, nothing was written, and within 24 hours after the appointment. */
export function canReportDoctorNoShow(a: PatientAppointment, evidence: NoShowEvidence = {}, now = Date.now()) {
  const end = appointmentEndMs(a);
  return a.status === "confirmed"
    && !a.call_connected_at
    && !evidence.hasNotes
    && !evidence.hasPrescription
    && now >= end
    && now <= end + NO_SHOW_REPORT_HOURS * HOUR;
}

/** An expired, unpaid booking attempt: hidden from the patient unless they ask to see it. */
export function isIncompleteBooking(a: PatientAppointment, now = Date.now()) {
  const status = (a.status || "").toLowerCase();
  if (status === "expired") return true;
  if (status === "awaiting_payment") {
    const created = Date.parse(a.created_at || "");
    return !Number.isNaN(created) && now - created > PAYMENT_WINDOW_MINUTES * MINUTE;
  }
  if (status !== "cancelled") return false;
  if (hasPaid(a) || a.payment_method_type === "medical_aid" || a.appointment_type === "offline") return false;
  const reason = (a.cancellation_reason || "").trim();
  if (/^incomplete booking/i.test(reason)) return true;
  if (a.cancelled_by && a.cancelled_by !== "system") return false;
  return !reason || /payment was not completed/i.test(reason);
}

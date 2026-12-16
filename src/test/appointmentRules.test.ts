import { describe, expect, it } from "vitest";
import { canJoinCall, canReportDoctorNoShow, canReschedule, isIncompleteBooking, qualifiesForFullRefund } from "@/lib/appointmentRules";

const start = "2026-12-20T10:00:00Z"; // ends 10:30
const t = (iso: string) => Date.parse(iso);
const confirmed = { status: "confirmed", scheduled_at: start, duration_minutes: 30, appointment_type: "online" };

describe("patient appointment rules", () => {
  it("gives a full refund only when cancelling 24 hours or more before the start", () => {
    expect(qualifiesForFullRefund(confirmed, t("2026-12-19T10:00:00Z"))).toBe(true);
    expect(qualifiesForFullRefund(confirmed, t("2026-12-19T10:01:00Z"))).toBe(false);
  });

  it("allows rescheduling only up to 24 hours before the start", () => {
    expect(canReschedule(confirmed, t("2026-12-19T09:59:00Z"))).toBe(true);
    expect(canReschedule(confirmed, t("2026-12-19T12:00:00Z"))).toBe(false);
    expect(canReschedule({ ...confirmed, status: "completed" }, t("2026-12-18T10:00:00Z"))).toBe(false);
  });

  it("opens Join call 10 minutes before the start", () => {
    expect(canJoinCall(confirmed, t("2026-12-20T09:49:00Z"))).toBe(false);
    expect(canJoinCall(confirmed, t("2026-12-20T09:50:00Z"))).toBe(true);
    expect(canJoinCall(confirmed, t("2026-12-20T10:20:00Z"))).toBe(true);
    expect(canJoinCall(confirmed, t("2026-12-20T11:01:00Z"))).toBe(false);
    expect(canJoinCall({ ...confirmed, status: "cancelled" }, t("2026-12-20T10:00:00Z"))).toBe(false);
  });

  it("offers the doctor no-show report only for an unconnected call with no notes or prescription, for 24 hours", () => {
    const after = t("2026-12-20T11:00:00Z");
    expect(canReportDoctorNoShow(confirmed, {}, after)).toBe(true);
    expect(canReportDoctorNoShow(confirmed, {}, t("2026-12-20T10:15:00Z"))).toBe(false);
    expect(canReportDoctorNoShow(confirmed, {}, t("2026-12-21T10:31:00Z"))).toBe(false);
    expect(canReportDoctorNoShow({ ...confirmed, call_connected_at: start }, {}, after)).toBe(false);
    expect(canReportDoctorNoShow(confirmed, { hasNotes: true }, after)).toBe(false);
    expect(canReportDoctorNoShow(confirmed, { hasPrescription: true }, after)).toBe(false);
    expect(canReportDoctorNoShow({ ...confirmed, status: "completed" }, {}, after)).toBe(false);
  });

  it("treats expired, unpaid attempts as incomplete bookings but keeps real cancellations", () => {
    const now = t("2026-12-20T10:00:00Z");
    expect(isIncompleteBooking({ status: "cancelled", cancelled_by: "system", payment: [{ status: "expired" }] }, now)).toBe(true);
    expect(isIncompleteBooking({ status: "cancelled", payment: [] }, now)).toBe(true); // older rows
    expect(isIncompleteBooking({ status: "cancelled", cancellation_reason: "Incomplete booking cancelled by patient", cancelled_by: "patient" }, now)).toBe(true);
    expect(isIncompleteBooking({ status: "awaiting_payment", created_at: "2026-12-20T09:00:00Z" }, now)).toBe(true);
    expect(isIncompleteBooking({ status: "awaiting_payment", created_at: "2026-12-20T09:58:00Z" }, now)).toBe(false);
    expect(isIncompleteBooking({ status: "cancelled", cancelled_by: "patient", cancellation_reason: "Feeling better", payment: [{ status: "success" }] }, now)).toBe(false);
    expect(isIncompleteBooking({ status: "cancelled", cancelled_by: "doctor", cancellation_reason: "Emergency" }, now)).toBe(false);
    expect(isIncompleteBooking({ status: "cancelled", payment_method_type: "medical_aid" }, now)).toBe(false);
    expect(isIncompleteBooking({ ...confirmed }, now)).toBe(false);
  });
});

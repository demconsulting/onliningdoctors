import { describe, expect, it } from "vitest";
import { appointmentStatus, appointmentStatusLabel, cancelledByLabel, cancellationReasonText, humanizeStatus } from "@/lib/appointmentStatus";

const start = "2026-12-20T10:00:00Z";
const at = (iso: string) => ({ now: Date.parse(iso) });
const apt = (status: string, extra = {}) => ({ status, scheduled_at: start, duration_minutes: 30, ...extra });

describe("shared appointment status labels", () => {
  it("uses the owner's labels for every stored status", () => {
    expect(appointmentStatusLabel(apt("awaiting_payment"))).toBe("Awaiting payment");
    expect(appointmentStatusLabel(apt("confirmed"), at("2026-12-19T10:00:00Z"))).toBe("Confirmed");
    expect(appointmentStatusLabel(apt("in_progress"))).toBe("In progress");
    expect(appointmentStatusLabel(apt("completed"))).toBe("Completed");
    expect(appointmentStatusLabel(apt("cancelled"))).toBe("Cancelled");
    expect(appointmentStatusLabel(apt("doctor_no_show"))).toBe("No-show (doctor)");
    expect(appointmentStatusLabel(apt("no_show"))).toBe("No-show (patient)");
    expect(appointmentStatusLabel(apt("cancelled"), { paymentStatus: ["success", "refunded"] })).toBe("Refunded");
  });

  it("shows a confirmed appointment as in progress during its time slot", () => {
    expect(appointmentStatusLabel(apt("confirmed"), at("2026-12-20T10:10:00Z"))).toBe("In progress");
  });

  it("never shows 'past': an elapsed confirmed appointment is Completed if the call connected, otherwise Missed", () => {
    const later = at("2026-12-20T12:00:00Z");
    expect(appointmentStatusLabel(apt("confirmed", { call_connected_at: "2026-12-20T10:01:00Z" }), later)).toBe("Completed");
    expect(appointmentStatusLabel(apt("confirmed"), later)).toBe("Missed");
  });

  it("never returns a raw value, even for an unknown status", () => {
    expect(appointmentStatus(apt("some_new_state")).label).toBe("Some new state");
    expect(humanizeStatus("doctor_no_show")).toBe("Doctor no show");
    for (const s of ["pending", "confirmed", "doctor_no_show", "no_show", "awaiting_payment", "expired", "weird_one"]) {
      expect(appointmentStatusLabel(apt(s), at("2027-01-01T00:00:00Z"))).not.toMatch(/_|^past$/i);
    }
  });

  it("says who cancelled and why", () => {
    expect(cancelledByLabel({ cancelled_by: "patient" }, "patient")).toBe("Cancelled by you");
    expect(cancelledByLabel({ cancelled_by: "doctor" }, "patient", "Dr. Thabo Nkosi")).toBe("Cancelled by Dr. Thabo Nkosi");
    expect(cancelledByLabel({ cancelled_by: "patient" }, "doctor")).toBe("Cancelled by the patient");
    expect(cancelledByLabel({ cancelled_by: "system" }, "patient")).toBe("Cancelled automatically");
    expect(cancelledByLabel({ cancellation_reason: "Cancelled from calendar" }, "patient")).toBe("Cancelled by the practice");
    expect(cancellationReasonText({ cancelled_by: "system" })).toBe("Payment was not completed in time");
    expect(cancellationReasonText({ cancelled_by: "doctor", cancellation_reason: " Emergency " })).toBe("Emergency");
  });
});

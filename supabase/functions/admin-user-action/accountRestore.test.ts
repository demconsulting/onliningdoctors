import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { doctorAccountUpdate, reinstatementNotification } from "./accountRestore.ts";

Deno.test("unsuspend makes a doctor available for patient booking again", () => {
  assertEquals(doctorAccountUpdate("unsuspend", "Administrator reinstated account"), {
    is_suspended: false,
    suspension_reason: null,
    is_available: true,
  });
});

Deno.test("unsuspend sends the doctor an account reinstated notification", () => {
  assertEquals(reinstatementNotification("doctor-user", true), {
    user_id: "doctor-user",
    title: "Account Reinstated",
    message: "Your account has been reinstated. You are now visible to patients again.",
    type: "moderation",
    link: "/doctor",
  });
});

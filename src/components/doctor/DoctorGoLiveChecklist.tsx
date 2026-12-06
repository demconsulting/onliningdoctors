import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckCircle2, CircleAlert, CreditCard, HeartPulse, ListChecks } from "lucide-react";
import type { BookingOptions } from "@/lib/bookingOptions";

interface Props {
  doctor: any;
  options: BookingOptions;
  hasAvailability: boolean;
  hasPricing: boolean;
  onNavigateTab: (tab: string) => void;
}

const CheckRow = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
  <li className="flex items-start gap-2 text-sm">
    {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}
    <span>{children}</span>
  </li>
);

const DoctorGoLiveChecklist = ({ doctor, options, hasAvailability, hasPricing, onNavigateTab }: Props) => {
  const availabilityReady = hasAvailability && !options.reasons.includes("no availability");
  const acceptsCard = !doctor?.accepted_payment_method || doctor.accepted_payment_method !== "medical_aid_only";
  const acceptsMedicalAid = !doctor?.accepted_payment_method || doctor.accepted_payment_method !== "card_only";
  const noBank = options.reasons.some((reason) => reason.includes("bank details"));
  const bankNotValidated = options.reasons.includes("bank account not validated");
  const bankValidated = options.payoutReady || (acceptsCard && !noBank && !bankNotValidated);
  const payoutActive = options.payoutReady;
  const hasBhf = acceptsMedicalAid && !options.reasons.includes("no BHF practice number");
  const hasSchemes = acceptsMedicalAid && !options.reasons.includes("no supported schemes configured");

  return (
    <Card className="border-primary/25">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 font-display text-lg"><ListChecks className="h-5 w-5 text-primary" /> Go-live checklist</CardTitle>
        <CardDescription>Complete either payment path before patients can book. Without validated bank details and an active payout account, you can receive medical-aid bookings only.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border p-3">
            <p className="mb-2 text-sm font-semibold">Required for both paths</p>
            <ul className="space-y-2">
              <CheckRow ok={availabilityReady}>Availability configured</CheckRow>
              <CheckRow ok={hasPricing}>Consultation pricing configured</CheckRow>
            </ul>
            <div className="mt-3 flex gap-2">
              {!availabilityReady && <Button size="sm" variant="outline" onClick={() => onNavigateTab("availability")}>Set availability</Button>}
              {!hasPricing && <Button size="sm" variant="outline" onClick={() => onNavigateTab("pricing")}>Set pricing</Button>}
            </div>
          </div>
          <div className="rounded-lg border p-3">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><CreditCard className="h-4 w-4 text-primary" /> Card payments</p>
            <ul className="space-y-2">
              <CheckRow ok={bankValidated}>Bank details validated with Paystack</CheckRow>
              <CheckRow ok={payoutActive}>Doctor or approved practice payout account active</CheckRow>
            </ul>
            {!payoutActive && <Button className="mt-3" size="sm" variant="outline" onClick={() => onNavigateTab("payments")}>Review payout setup</Button>}
          </div>
        </div>
        <div className="rounded-lg border p-3">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><HeartPulse className="h-4 w-4 text-primary" /> Medical-aid bookings</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            <CheckRow ok={hasBhf}>BHF practice number added</CheckRow>
            <CheckRow ok={hasSchemes}>At least one supported scheme active</CheckRow>
          </ul>
          {(!hasBhf || !hasSchemes) && <Button className="mt-3" size="sm" variant="outline" onClick={() => onNavigateTab("medical-aid")}>Review medical aid</Button>}
          <p className="mt-3 text-xs text-muted-foreground">The practice claims from the medical scheme itself. Without bank details, no card option is shown and any co-payment is paid directly to the practice.</p>
        </div>
      </CardContent>
    </Card>
  );
};

export default DoctorGoLiveChecklist;

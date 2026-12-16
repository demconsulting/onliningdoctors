import { formatAppTime } from "@/lib/datetime";
import { formatCurrency } from "@/lib/currency";
import type { BookingSummary } from "@/lib/bookingFlow";

interface BookingSummaryCardProps {
  doctorName: string;
  patientName: string;
  startAt: string | Date | null;
  summary: BookingSummary | null;
  doctorCountry?: string | null;
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-start justify-between gap-4">
    <span className="text-muted-foreground">{label}</span>
    <span className="text-right font-medium text-foreground">{children}</span>
  </div>
);

/** The one place a patient reviews who, when and how much before paying. */
const BookingSummaryCard = ({ doctorName, patientName, startAt, summary, doctorCountry }: BookingSummaryCardProps) => (
  <div data-testid="booking-summary" className="space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm">
    <Row label="Doctor">{doctorName}</Row>
    <Row label="Patient">{patientName}</Row>
    <Row label="Date">{startAt ? formatAppTime(startAt, "EEE, d MMM yyyy") : "—"}</Row>
    <Row label="Time">{startAt ? `${formatAppTime(startAt, "HH:mm")} SAST` : "—"}</Row>
    {summary && (
      <div className="space-y-2 border-t border-primary/10 pt-2">
        <Row label="Consultation fee">
          {formatCurrency(summary.consultationFee, doctorCountry)}
          {summary.billedToMedicalAid && <span className="block text-xs font-normal text-muted-foreground">Billed to your medical aid</span>}
        </Row>
        {summary.patientFees.map((fee) => (
          <Row key={fee.label} label={fee.label}>{formatCurrency(fee.amount, doctorCountry)}</Row>
        ))}
        <div className="flex items-center justify-between border-t border-primary/10 pt-2">
          <span className="font-semibold text-foreground">Total you pay</span>
          <span className="text-base font-bold text-foreground">{formatCurrency(summary.total, doctorCountry)}</span>
        </div>
        {summary.payTo === "practice" && (
          <p className="text-xs text-muted-foreground">You pay this amount directly to the practice, not online.</p>
        )}
      </div>
    )}
  </div>
);

export default BookingSummaryCard;

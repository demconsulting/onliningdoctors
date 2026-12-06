import { Badge } from "@/components/ui/badge";
import { bookingStatusLabel, type BookingOptions } from "@/lib/bookingOptions";

const DoctorBookingStatusBadge = ({ options }: { options?: BookingOptions }) => {
  const value = options ?? { card: false, medicalAid: false, bookable: false, status: "not_bookable" as const, reasons: [], payoutReady: false };
  return (
    <div className="space-y-1">
      <Badge variant={value.bookable ? "default" : "outline"}>{bookingStatusLabel(value.status)}</Badge>
      {value.reasons.length > 0 && (
        <p className="max-w-md text-xs text-muted-foreground">
          <span className="font-medium">Reason:</span> {value.reasons.join("; ")}
        </p>
      )}
    </div>
  );
};

export default DoctorBookingStatusBadge;

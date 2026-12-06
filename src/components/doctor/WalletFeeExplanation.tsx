import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { calculateDirectSettlement, feePlanLabel, type FeeSettings } from "@/lib/feeCalculator";
import { formatCurrency } from "@/lib/currency";

export default function WalletFeeExplanation({ settings, consultationFee, country }: {
  settings: FeeSettings; consultationFee: number | null; country?: string | null;
}) {
  const fmt = (n: number) => formatCurrency(n, country);
  const ex = consultationFee != null && consultationFee > 0
    ? calculateDirectSettlement(consultationFee, settings) : null;
  return <Card>
    <CardHeader className="pb-3"><CardTitle className="text-base">How your earnings are calculated</CardTitle></CardHeader>
    <CardContent className="space-y-3 text-sm">
      <p>{settings.name}: {settings.platform_fee_mode === "tiered" ? "fixed platform fees " : "platform fee "}{feePlanLabel(settings)} per consultation.</p>
      {ex ? <>
        <div className="grid gap-3 sm:grid-cols-4">
          <div>Your consultation fee<strong className="block">{fmt(ex.gross)}</strong></div>
          <div>Platform fee<strong className="block">{fmt(ex.platformFee)}</strong></div>
          <div>Gateway estimate ({settings.processing_fee_percent}%)<strong className="block">{fmt(ex.processingFee)}</strong></div>
          <div>You receive<strong className="block text-primary">{fmt(ex.doctorNet)}</strong></div>
        </div>
        <p>Your fee {fmt(ex.gross)} → platform fee {fmt(ex.platformFee)}, gateway {settings.processing_fee_percent}% {fmt(ex.processingFee)} (paid by Doctors Onlining), you receive {fmt(ex.doctorNet)}.</p>
        <p>Patient pays {fmt(ex.patientPays)}; no gateway fee is added on top.</p>
      </> : <p>Set your consultation fee to see your own earnings example.</p>}
      <p className="text-xs text-muted-foreground">For Paystack card consultations, the doctor or practice receives the consultation fee minus the platform fee. Doctors Onlining pays the gateway charge from its share; the gateway amount above is an estimate. Historical transactions retain their recorded fees.</p>
    </CardContent>
  </Card>;
}
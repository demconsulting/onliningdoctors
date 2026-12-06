import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { calculateDirectSettlement, computePlatformFee, recordedEarnings, resolveFeeSettings, type FeeSettings } from "@/lib/feeCalculator";
import WalletFeeExplanation from "@/components/doctor/WalletFeeExplanation";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: { id: "doctor" } } }) }, rpc,
} }));
const plan = (founding = false): FeeSettings => ({
  id: founding ? "founding" : "default", name: founding ? "Founding Doctor" : "Default",
  is_active: true, is_default: !founding, platform_fee_mode: "tiered", platform_fee_percent: 0,
  platform_fee_tiers: [{ max_amount: 350, fee: founding ? 60 : 65 },
    { max_amount: 700, fee: founding ? 70 : 75 }, { max_amount: null, fee: founding ? 80 : 90 }],
  processing_fee_percent: 3, processing_fee_fixed: 0, fixed_transaction_fee: 0,
  vat_enabled: false, vat_percent: 0, fee_bearer: "doctor", payout_schedule: "manual", minimum_payout: 5000,
});
afterEach(cleanup);
describe("doctor-specific fixed fee explanations", () => {
  it.each([[297,65],[349.99,65],[350,75],[390,75],[699.99,75],[700,90],[1000,90]])("standard fee for R%s is R%s", (amount, expected) => {
    expect(computePlatformFee(amount, plan())).toBe(expected);
  });
  it.each([[297,60],[349.99,60],[350,70],[390,70],[699.99,70],[700,80],[1000,80]])("founding fee for R%s is R%s", (amount, expected) => {
    expect(computePlatformFee(amount, plan(true))).toBe(expected);
  });
  it("matches the current Paystack gateway payer, with no patient top-up", () => {
    expect(calculateDirectSettlement(390, plan())).toEqual({ gross:390, platformFee:75, processingFee:11.7, doctorNet:315, patientPays:390 });
    expect(calculateDirectSettlement(390, plan(true)).doctorNet).toBe(320);
  });
  it("resolves the caller's active plan through the protected RPC", async () => {
    rpc.mockResolvedValueOnce({ data: plan(true) });
    expect((await resolveFeeSettings("doctor"))?.id).toBe("founding");
    expect(rpc).toHaveBeenCalledWith("get_my_fee_settings");
  });
  it("never recalculates settled snapshots using current fees", () => {
    expect(recordedEarnings({ amount:297, platform_fee_amount:53.46, doctor_net_amount:234.04 })).toEqual({ platformFee:53.46, doctorNet:234.04 });
    expect(recordedEarnings({ amount:390 })).toEqual({ platformFee:null, doctorNet:null });
  });
  it("shows the doctor's R390 example and platform-paid gateway", () => {
    render(<WalletFeeExplanation settings={plan()} consultationFee={390} country="South Africa" />);
    expect(screen.getByText(/Your fee R390.00 → platform fee R75.00, gateway 3% R11.70.*you receive R315.00/)).toBeInTheDocument();
    expect(screen.getByText(/Patient pays R390.00; no gateway fee is added on top/)).toBeInTheDocument();
  });
  it("shows the founding plan rather than standard percentages", () => {
    render(<WalletFeeExplanation settings={plan(true)} consultationFee={390} country="South Africa" />);
    expect(screen.getByText(/fixed platform fees R60.00 \/ R70.00 \/ R80.00/)).toBeInTheDocument();
    expect(screen.getByText(/Your fee R390.00 → platform fee R70.00.*you receive R320.00/)).toBeInTheDocument();
  });
  it("does not invent a fee when the doctor has not set one", () => {
    render(<WalletFeeExplanation settings={plan()} consultationFee={null} country="South Africa" />);
    expect(screen.getByText("Set your consultation fee to see your own earnings example.")).toBeInTheDocument();
    expect(screen.queryByText(/Your fee R/)).not.toBeInTheDocument();
  });
});
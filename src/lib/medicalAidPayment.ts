export type MedicalAidPaymentRoute = "none" | "card" | "practice";

export function medicalAidPaymentRoute(input: {
  status?: string | null;
  copaymentAmount?: number | null;
  privateFee?: number | null;
  payoutAccountActive: boolean;
}): MedicalAidPaymentRoute {
  const amount = input.status === "private_requested"
    ? Number(input.privateFee ?? 0)
    : input.status === "copay_requested"
      ? Number(input.copaymentAmount ?? 0)
      : 0;
  if (!Number.isFinite(amount) || amount <= 0) return "none";
  return input.payoutAccountActive ? "card" : "practice";
}

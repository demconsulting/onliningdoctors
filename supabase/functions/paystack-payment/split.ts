export interface PayoutTarget {
  subaccount_code?: string | null;
  is_ready?: boolean | null;
}

/** Paystack transaction_charge is the main account's share, in minor units. */
export function buildDirectSplit(amount: number, platformFee: number, payout: PayoutTarget | null) {
  if (!payout?.is_ready || !payout.subaccount_code?.startsWith("ACCT_")) {
    throw new Error("This doctor or practice has no approved Paystack payout account. Please contact the practice before paying.");
  }
  const gross = Math.round(amount * 100);
  const fee = Math.round(platformFee * 100);
  if (!Number.isSafeInteger(gross) || !Number.isSafeInteger(fee) || gross <= 0 || fee < 0 || fee >= gross) {
    throw new Error("The platform fee cannot be applied to this payment. Please contact support.");
  }
  return { subaccount: payout.subaccount_code, transaction_charge: fee, bearer: "account" as const };
}

export function isDirectSettlement(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object") return false;
  const record = metadata as Record<string, unknown>;
  if (record.settlement_mode === "paystack_split") return true;
  return !!record.metadata && typeof record.metadata === "object" &&
    (record.metadata as Record<string, unknown>).settlement_mode === "paystack_split";
}
export interface PayoutSnapshotSource {
  target_type?: string | null;
  practice_id?: string | null;
  practice_name?: string | null;
}

/** Who is paid for this payment, recorded once when the payment is initialized. */
export function payoutSnapshot(payout: PayoutSnapshotSource | null, subaccount: string) {
  const toPractice = payout?.target_type === "practice" && !!payout.practice_id;
  if (payout?.target_type === "practice" && !payout.practice_id) {
    throw new Error("The practice receiving this payment could not be identified.");
  }
  return {
    payout_target_type: toPractice ? "practice" as const : "doctor" as const,
    payout_practice_id: toPractice ? payout!.practice_id! : null,
    payout_practice_name: toPractice ? payout!.practice_name ?? null : null,
    payout_subaccount_code: subaccount,
  };
}

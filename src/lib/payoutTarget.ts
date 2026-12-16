// Who pays a doctor for new consultations, and what the Earnings & Payouts tab may offer.
export interface PracticeInvite {
  member_id: string;
  practice_id: string;
  practice_name: string;
  invited_at: string;
}

export interface PayoutSummary {
  target_type: "doctor" | "practice";
  practice_id: string | null;
  practice_name: string | null;
  is_ready: boolean;
  is_owner: boolean;
  pending_practice_id: string | null;
  pending_practice_name: string | null;
  pending_reason: "practice_review" | "owner_approval" | null;
  own_payout_ready: boolean;
  invites: PracticeInvite[];
}

export const isPaidByPractice = (summary?: PayoutSummary | null) =>
  summary?.target_type === "practice" && !!summary.practice_id;

export const paidByLabel = (summary?: PayoutSummary | null) =>
  isPaidByPractice(summary) ? `Paid by ${summary!.practice_name || "your practice"}` : "Paid to your own account";

/** Practice-paid doctors never see the bank details form or a withdrawal button. */
export function earningsViews(summary?: PayoutSummary | null) {
  const views = [{ value: "wallet", label: isPaidByPractice(summary) ? "Earnings" : "Wallet" }];
  if (!isPaidByPractice(summary)) views.push({ value: "bank", label: "Bank details" });
  views.push({ value: "payouts", label: "Practice & payouts" });
  return views;
}

export const canRequestWithdrawal = (summary?: PayoutSummary | null) => !isPaidByPractice(summary);

/** Label for one payment, from the payout recorded when it was initialized. */
export function paymentPaidTo(payment: { payout_target_type?: string | null; payout_practice_name?: string | null }) {
  if (payment.payout_target_type === "practice") return payment.payout_practice_name || "Practice";
  return "You";
}

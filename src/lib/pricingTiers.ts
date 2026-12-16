// Which consultation price cards a doctor sees, and where.
export type TierType = "private" | "medical_aid" | "follow_up" | "specialist";
export type PricingScope = "fees" | "medical_aid";

export const TIER_ORDER: TierType[] = ["private", "medical_aid", "follow_up", "specialist"];

/** GPs and psychologists are not specialists, and a doctor with no specialty yet is not one either. */
export const allowsSpecialistTier = (specialtyName?: string | null) =>
  !!specialtyName?.trim() && !/general\s+pract|\bgps?\b|psycholog/i.test(specialtyName);

/** Schedule & Fees shows card, follow-up and (for specialists) specialist prices; the medical aid price lives in the Medical Aid tab. */
export function visiblePricingTiers(specialtyName: string | null | undefined, scope: PricingScope): TierType[] {
  if (scope === "medical_aid") return ["medical_aid"];
  return allowsSpecialistTier(specialtyName) ? ["private", "follow_up", "specialist"] : ["private", "follow_up"];
}

/** Tiers that may count toward the doctor's listed "from" fee. */
export const applicablePricingTiers = (specialtyName?: string | null): TierType[] =>
  TIER_ORDER.filter(t => t !== "specialist" || allowsSpecialistTier(specialtyName));

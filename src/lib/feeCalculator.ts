import { supabase } from "@/integrations/supabase/client";

export interface PlatformFeeTier {
  /** Upper bound (exclusive). null = no upper bound. */
  max_amount: number | null;
  fee: number;
}

export interface FeeSettings {
  id: string;
  name: string;
  description?: string | null;
  is_default: boolean;
  is_active: boolean;
  platform_fee_mode?: "percent" | "tiered";
  platform_fee_tiers?: any;
  platform_fee_percent: number;
  processing_fee_percent: number;
  processing_fee_fixed: number;
  fixed_transaction_fee: number;
  vat_enabled: boolean;
  vat_percent: number;
  fee_bearer: string; // 'patient' | 'doctor' | 'platform'
  payout_schedule: string; // 'manual' | 'weekly' | 'monthly'
  minimum_payout: number;
}

export interface FeeBreakdown {
  gross: number;
  platformFee: number;
  processingFee: number;
  fixedFee: number;
  vat: number;
  totalFees: number;
  doctorNet: number;
  patientPays: number;
  settings: FeeSettings;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Resolve the effective fee plan for a given doctor (founding → override → default). */
export async function resolveFeeSettings(doctorProfileId?: string | null): Promise<FeeSettings | null> {
  // For the calling user, use the secure RPC (doctors no longer have direct SELECT).
  const { data: { user } } = await supabase.auth.getUser();
  if (user && (!doctorProfileId || doctorProfileId === user.id)) {
    const { data } = await (supabase as any).rpc("get_my_fee_settings");
    if (data) return data as unknown as FeeSettings;
  }
  // Admin/server contexts (or other doctors) can still read directly when RLS permits.
  if (doctorProfileId) {
    const { data: doc } = await supabase
      .from("doctors")
      .select("fee_settings_id, founding_pricing_plan_id, founding_locked, is_founding_doctor")
      .eq("profile_id", doctorProfileId)
      .maybeSingle();
    const foundingId = (doc as any)?.is_founding_doctor && (doc as any)?.founding_locked ? (doc as any)?.founding_pricing_plan_id : null;
    const overrideId = foundingId || doc?.fee_settings_id;
    if (overrideId) {
      const { data } = await supabase
        .from("platform_fee_settings")
        .select("*")
        .eq("id", overrideId)
        .eq("is_active", true)
        .maybeSingle();
      if (data) return data as unknown as FeeSettings;
    }
  }
  const { data } = await supabase
    .from("platform_fee_settings")
    .select("*")
    .eq("is_default", true)
    .eq("is_active", true)
    .maybeSingle();
  return (data as unknown as FeeSettings) || null;
}

/** Normalise the tier list stored on a plan. */
export function getPlatformFeeTiers(settings: Pick<FeeSettings, "platform_fee_tiers">): PlatformFeeTier[] {
  const raw = settings.platform_fee_tiers;
  if (!Array.isArray(raw)) return [];
  return raw.map((t: any) => ({
    max_amount: t?.max_amount === null || t?.max_amount === undefined || t?.max_amount === "" ? null : Number(t.max_amount),
    fee: Number(t?.fee) || 0,
  }));
}

/** Platform fee for a consultation amount — fixed bands when the plan is tiered, else a percentage. */
export function computePlatformFee(gross: number, settings: FeeSettings): number {
  if (settings.platform_fee_mode === "tiered") {
    const tiers = getPlatformFeeTiers(settings);
    for (const t of tiers) {
      if (t.max_amount === null || gross < t.max_amount) return round(t.fee);
    }
    return 0;
  }
  return round(gross * (settings.platform_fee_percent / 100));
}

/** Consultation Paystack split: gateway charges are borne by the main account. */
export function calculateDirectSettlement(gross: number, settings: FeeSettings) {
  const platformFee = computePlatformFee(gross, settings);
  const processingFee = round(gross * settings.processing_fee_percent / 100 + settings.processing_fee_fixed);
  return { gross: round(gross), platformFee, processingFee,
    doctorNet: round(gross - platformFee), patientPays: round(gross) };
}

export function feePlanLabel(settings: FeeSettings): string {
  return settings.platform_fee_mode === "tiered"
    ? getPlatformFeeTiers(settings).map(t => `R${t.fee.toFixed(2)}`).join(" / ")
    : `${settings.platform_fee_percent}%`;
}

/** Historical values are snapshots, never today's percentage or tiers. */
export function recordedEarnings(payment: any) {
  return {
    platformFee: payment.platform_fee_amount ?? payment.platform_amount ?? null,
    doctorNet: payment.doctor_net_amount ?? payment.doctor_amount ?? null,
  };
}

/** Pure calculator — given a plan and gross amount, derive breakdown. */
export function calculateFees(gross: number, settings: FeeSettings): FeeBreakdown {
  const platformFee = computePlatformFee(gross, settings);
  const processingFee = round(gross * (settings.processing_fee_percent / 100) + settings.processing_fee_fixed);
  const fixedFee = round(settings.fixed_transaction_fee || 0);
  const vat = settings.vat_enabled ? round((platformFee + processingFee + fixedFee) * (settings.vat_percent / 100)) : 0;
  const totalFees = round(platformFee + processingFee + fixedFee + vat);

  let doctorNet = gross;
  let patientPays = gross;
  if (settings.fee_bearer === "doctor") {
    doctorNet = round(gross - totalFees);
  } else if (settings.fee_bearer === "patient") {
    patientPays = round(gross + totalFees);
  } // platform: doctor receives full gross, patient pays gross

  return { gross: round(gross), platformFee, processingFee, fixedFee, vat, totalFees, doctorNet, patientPays, settings };
}

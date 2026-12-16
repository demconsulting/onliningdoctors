import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { PayoutSummary } from "@/lib/payoutTarget";

export const payoutSummaryKey = (userId?: string | null) => ["payout-summary", userId];

export function usePayoutSummary(userId?: string | null) {
  return useQuery({
    queryKey: payoutSummaryKey(userId),
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_practice_payout");
      if (error) throw error;
      return (data as unknown as PayoutSummary | null) ?? null;
    },
  });
}

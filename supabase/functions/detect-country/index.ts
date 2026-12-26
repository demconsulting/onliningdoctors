import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { requestCountry } from "../_shared/privacy.ts";

// Hardcoded fallback in case DB is unreachable
const FALLBACK_CURRENCIES: Record<string, { currency: string; currencySymbol: string }> = {
  ZA: { currency: "ZAR", currencySymbol: "R" },
  NG: { currency: "NGN", currencySymbol: "₦" },
  KE: { currency: "KES", currencySymbol: "KSh" },
  GH: { currency: "GHS", currencySymbol: "GH₵" },
  US: { currency: "USD", currencySymbol: "$" },
  GB: { currency: "GBP", currencySymbol: "£" },
  IN: { currency: "INR", currencySymbol: "₹" },
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const headerCountry = requestCountry(req.headers);
    // External Supabase may not supply a country header. Use an explicit SA default, never an IP lookup service.
    const countryCode = headerCountry || "ZA";
    let countryName = countryCode === "ZA" ? "South Africa" : countryCode;

    // Try to get currency from the countries table
    let currencyInfo = { currency: "USD", currencySymbol: "$" };
    
    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      // Use anon key — countries table has a public SELECT policy; service role is unnecessary here.
      const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY")!;
      const sb = createClient(supabaseUrl, supabaseKey);
      
      const { data: countryRow } = await sb
        .from("countries")
        .select("name, currency_code, currency_symbol")
        .eq("code", countryCode)
        .eq("is_active", true)
        .maybeSingle();
      
      if (countryRow) {
        countryName = countryRow.name || countryName;
        currencyInfo = { currency: countryRow.currency_code, currencySymbol: countryRow.currency_symbol };
      } else {
        // Fallback to hardcoded
        currencyInfo = FALLBACK_CURRENCIES[countryCode] || currencyInfo;
      }
    } catch {
      currencyInfo = FALLBACK_CURRENCIES[countryCode] || currencyInfo;
    }

    return new Response(
      JSON.stringify({
        countryCode,
        countryName,
        detectedFromHeaders: !!headerCountry,
        ...currencyInfo,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({
        countryCode: "ZA",
        countryName: "South Africa",
        currency: "ZAR",
        currencySymbol: "R",
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { resolvePaystackBankAccount } from "../_shared/paystack-bank.ts";

const ADMIN_ROLES = ["admin", "super_admin", "platform_admin"];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const caller = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await caller.auth.getUser();
    if (userError || !user) return json({ error: "Unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const doctorId = typeof body.doctor_id === "string" ? body.doctor_id : user.id;
    const bankName = typeof body.bank_name === "string" ? body.bank_name.trim() : "";
    const accountNumber = typeof body.account_number === "string" ? body.account_number.trim() : "";
    const bankCode = typeof body.bank_code === "string" ? body.bank_code.trim() : null;
    if (!bankName || !accountNumber) return json({ error: "Bank name and account number are required" }, 400);

    const service = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (doctorId !== user.id) {
      const { data: roles } = await service.from("user_roles").select("role").eq("user_id", user.id).in("role", ADMIN_ROLES);
      if (!roles?.length) return json({ error: "Forbidden" }, 403);
    }
    const { data: doctor, error: doctorError } = await service.from("doctors")
      .select("profile_id, practice_type").eq("profile_id", doctorId).maybeSingle();
    if (doctorError || !doctor) return json({ error: "Doctor not found" }, 404);
    if (doctor.practice_type === "group_member") {
      return json({ error: "Practice bank details must be managed by the practice owner or an admin." }, 400);
    }

    const { data: config } = await service.from("payment_gateway_configs").select("mode")
      .eq("context", "doctorsonlining").eq("provider", "paystack").maybeSingle();
    const mode = config?.mode === "live" ? "live" : "test";
    const secret = mode === "live"
      ? Deno.env.get("PAYSTACK_LIVE_SECRET_KEY") || Deno.env.get("PAYSTACK_SECRET_KEY")
      : Deno.env.get("PAYSTACK_TEST_SECRET_KEY") || Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return json({ error: `Paystack ${mode} secret key not configured` }, 500);

    const resolved = await resolvePaystackBankAccount(secret, { bankName, accountNumber, bankCode });
    return json({
      success: true,
      account_name: resolved.accountName,
      account_number: resolved.accountNumber,
      bank_name: resolved.bankName,
      bank_code: resolved.bankCode,
      mode,
    });
  } catch (error) {
    console.error("resolve-bank-account error:", error);
    return json({ error: error instanceof Error ? error.message : "Could not validate this bank account" }, 400);
  }
});

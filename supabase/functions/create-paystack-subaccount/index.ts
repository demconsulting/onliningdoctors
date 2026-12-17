import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createOrUpdatePaystackSubaccount } from "../_shared/paystack-bank.ts";

const ADMIN_ROLES = ["admin", "super_admin", "platform_admin"];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let serviceClient: ReturnType<typeof createClient> | null = null;
  let doctorId: string | null = null;
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const caller = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await caller.auth.getUser();
    if (userError || !user) return json({ error: "Unauthorized" }, 401);
    const { data: roles } = await caller.from("user_roles").select("role").eq("user_id", user.id).in("role", ADMIN_ROLES);
    if (!roles?.length) return json({ error: "Forbidden" }, 403);

    const body = await req.json().catch(() => ({}));
    const str = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
    doctorId = str(body.doctor_id);
    if (!doctorId) return json({ error: "doctor_id is required" }, 400);
    const syncBankDetails = body.sync_bank_details === true;
    serviceClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: doctor, error: doctorError } = await serviceClient.from("doctors").select(
      "profile_id, practice_type, is_verified, bank_name, account_name, account_number, paystack_subaccount_code, is_payout_verified, license_number",
    ).eq("profile_id", doctorId).maybeSingle();
    if (doctorError || !doctor) return json({ error: "Doctor not found" }, 404);
    if (doctor.practice_type !== "independent") {
      return json({ error: "This doctor is a practice member — payouts route to the approved practice subaccount." }, 400);
    }
    const { data: demoDoctor, error: demoError } = await serviceClient.rpc("is_demo_payment_party", {
      _patient: null, _doctor: doctorId, _practice: null,
    });
    if (demoError || demoDoctor !== false) {
      return json({ error: "This is a demo or test doctor. Payout accounts are never created for demo records." }, 400);
    }
    if (!doctor.is_verified) return json({ error: "Approve the doctor before creating a payout account" }, 400);
    if (doctor.paystack_subaccount_code && doctor.is_payout_verified && !syncBankDetails) {
      return json({ success: true, already_exists: true, subaccount_code: doctor.paystack_subaccount_code });
    }

    const bankName = str(body.bank_name) ?? doctor.bank_name;
    const accountNumber = str(body.account_number) ?? doctor.account_number;
    if (!bankName || !accountNumber || !(str(body.account_name) ?? doctor.account_name)) {
      return json({
        error: "Doctor bank details are incomplete. Add the bank name, expected account holder and account number, then retry.",
        needs_bank_details: true,
      }, 400);
    }

    const { data: profile } = await serviceClient.from("profiles").select("full_name, email").eq("id", doctorId).maybeSingle();
    const { data: config } = await serviceClient.from("payment_gateway_configs").select("mode")
      .eq("context", "doctorsonlining").eq("provider", "paystack").maybeSingle();
    const mode = config?.mode === "live" ? "live" : "test";
    const secret = mode === "live"
      ? Deno.env.get("PAYSTACK_LIVE_SECRET_KEY") || Deno.env.get("PAYSTACK_SECRET_KEY")
      : Deno.env.get("PAYSTACK_TEST_SECRET_KEY") || Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return json({ error: `Paystack ${mode} secret key not configured` }, 500);

    const result = await createOrUpdatePaystackSubaccount(secret, {
      existingCode: doctor.paystack_subaccount_code,
      businessName: doctor.account_name || profile?.full_name || "Independent Doctor",
      bankName,
      accountNumber,
      bankCode: str(body.bank_code),
      email: profile?.email,
      contactName: profile?.full_name,
      metadata: { doctor_id: doctorId, hpcsa_number: doctor.license_number },
    });

    const { error: updateError } = await serviceClient.from("doctors").update({
      bank_name: result.resolved.bankName,
      account_name: result.resolved.accountName,
      account_number: result.resolved.accountNumber,
      payout_bank_code: result.resolved.bankCode,
      payout_validated_account_name: result.resolved.accountName,
      payout_bank_validated_at: new Date().toISOString(),
      paystack_subaccount_code: result.subaccountCode,
      is_payout_verified: true,
      payout_last_error: null,
      updated_at: new Date().toISOString(),
    }).eq("profile_id", doctorId);
    if (updateError) {
      return json({ error: `Paystack saved the payout account, but the doctor record could not be updated: ${updateError.message}` }, 500);
    }

    return json({
      success: true,
      subaccount_code: result.subaccount_code,
      account_name: result.resolved.accountName,
      updated: result.updated,
      already_exists: false,
      mode,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected error";
    console.error("create-paystack-subaccount error:", message);
    if (serviceClient && doctorId) {
      await serviceClient.from("doctors").update({ is_payout_verified: false, payout_last_error: message.slice(0, 500) })
        .eq("profile_id", doctorId).then(() => undefined);
    }
    return json({ error: message }, 400);
  }
});

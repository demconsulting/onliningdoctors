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
  let practiceId: string | null = null;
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
    practiceId = str(body.practice_id);
    if (!practiceId) return json({ error: "practice_id is required" }, 400);
    const syncBankDetails = body.sync_bank_details === true;
    serviceClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: practice, error: practiceError } = await serviceClient.from("practices").select(
      "id, practice_name, email, bank_name, account_name, account_number, status, paystack_subaccount_code, is_payout_verified",
    ).eq("id", practiceId).maybeSingle();
    if (practiceError || !practice) return json({ error: "Practice not found" }, 404);
    const { data: demoPractice, error: demoError } = await serviceClient.rpc("is_demo_payment_party", {
      _patient: null, _doctor: null, _practice: practiceId,
    });
    if (demoError || demoPractice !== false) {
      return json({ error: "This is a demo practice. Payout accounts are never created for demo records." }, 400);
    }
    if (practice.status !== "approved") return json({ error: "Practice must be approved before creating a payout account" }, 400);
    if (practice.paystack_subaccount_code && practice.is_payout_verified && !syncBankDetails) {
      return json({ success: true, already_exists: true, subaccount_code: practice.paystack_subaccount_code });
    }

    const bankName = str(body.bank_name) ?? practice.bank_name;
    const accountNumber = str(body.account_number) ?? practice.account_number;
    const accountName = str(body.account_name) ?? practice.account_name;
    if (!bankName || !accountNumber || !accountName) {
      return json({
        error: "Practice bank details are incomplete. Add the bank name, expected account holder and account number, then retry.",
        needs_bank_details: true,
      }, 400);
    }

    const { data: config } = await serviceClient.from("payment_gateway_configs").select("mode")
      .eq("context", "doctorsonlining").eq("provider", "paystack").maybeSingle();
    const mode = config?.mode === "live" ? "live" : "test";
    const secret = mode === "live"
      ? Deno.env.get("PAYSTACK_LIVE_SECRET_KEY") || Deno.env.get("PAYSTACK_SECRET_KEY")
      : Deno.env.get("PAYSTACK_TEST_SECRET_KEY") || Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return json({ error: `Paystack ${mode} secret key not configured` }, 500);

    const result = await createOrUpdatePaystackSubaccount(secret, {
      existingCode: practice.paystack_subaccount_code,
      businessName: practice.practice_name,
      bankName,
      accountNumber,
      bankCode: str(body.bank_code),
      email: practice.email,
      metadata: { practice_id: practiceId },
    });
    const { error: updateError } = await serviceClient.from("practices").update({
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
    }).eq("id", practiceId);
    if (updateError) {
      return json({ error: `Paystack saved the payout account, but the practice record could not be updated: ${updateError.message}` }, 500);
    }

    return json({
      success: true,
      subaccount_code: result.subaccountCode,
      account_name: result.resolved.accountName,
      updated: result.updated,
      already_exists: false,
      mode,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected error";
    console.error("create-practice-subaccount error:", message);
    if (serviceClient && practiceId) {
      await serviceClient.from("practices").update({ is_payout_verified: false, payout_last_error: message.slice(0, 500) })
        .eq("id", practiceId).then(() => undefined);
    }
    return json({ error: message }, 400);
  }
});

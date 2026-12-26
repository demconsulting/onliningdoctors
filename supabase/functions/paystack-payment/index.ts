import { formatDoctorName } from "../_shared/doctorName.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildDirectSplit, isDirectSettlement, payoutSnapshot } from "./split.ts";
import { consultationCurrency } from "./currency.ts";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

// Only allow payment return URLs on our own domains
function safeCallbackUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw) return undefined;
  try {
    const u = new URL(raw);
    const h = u.hostname.toLowerCase();
    const ok =
      (u.protocol === "https:" &&
        (h === "doctorsonlining.com" || h.endsWith(".doctorsonlining.com") ||
         h === "nalavation.com" || h.endsWith(".nalavation.com") ||
         h.endsWith(".lovable.app") || h.endsWith(".lovableproject.com"))) ||
      (u.protocol === "http:" && (h === "localhost" || h === "127.0.0.1"));
    return ok ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}



const PAYSTACK_BASE = "https://api.paystack.co";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Determine mode from config to pick the right secret key
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    // Payment gateway settings are scoped per business unit (context).
    const { data: configRow } = await supabaseAdmin
      .from("payment_gateway_configs")
      .select("*")
      .eq("context", "doctorsonlining")
      .eq("provider", "paystack")
      .maybeSingle();
    const paymentConfig = (configRow as Record<string, unknown>) || {};
    const envMode = (paymentConfig.mode as string) || "test";

    // Use mode-specific secret keys, with fallback to generic PAYSTACK_SECRET_KEY
    const PAYSTACK_SECRET = envMode === "live"
      ? (Deno.env.get("PAYSTACK_LIVE_SECRET_KEY") || Deno.env.get("PAYSTACK_SECRET_KEY"))
      : (Deno.env.get("PAYSTACK_TEST_SECRET_KEY") || Deno.env.get("PAYSTACK_SECRET_KEY"));

    if (!PAYSTACK_SECRET) {
      return new Response(
        JSON.stringify({ error: `Paystack ${envMode} secret key not configured` }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log("Paystack environment mode:", envMode);

    const url = new URL(req.url);
    let action = url.searchParams.get("action");

    // Clone request body for potential re-reading; parse once
    const rawBody = await req.text();
    let bodyJson: Record<string, unknown> = {};
    try { bodyJson = rawBody ? JSON.parse(rawBody) : {}; } catch { /* ignore */ }

    // Allow action from body as well (for supabase.functions.invoke which doesn't support query params easily)
    if (!action && typeof bodyJson.action === "string") {
      action = bodyJson.action;
    }

    // --- Webhook: verify event from Paystack (no auth needed) ---
    if (action === "webhook") {
      const signature = req.headers.get("x-paystack-signature");

      // Verify signature using HMAC SHA512
      const encoder = new TextEncoder();
      const key = await crypto.subtle.importKey(
        "raw",
        encoder.encode(PAYSTACK_SECRET),
        { name: "HMAC", hash: "SHA-512" },
        false,
        ["sign"]
      );
      const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
      const expectedSig = Array.from(new Uint8Array(sig))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      if (signature !== expectedSig) {
        console.error("Invalid Paystack webhook signature");
        return new Response(JSON.stringify({ error: "Invalid signature" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const event = bodyJson as Record<string, any>;
      console.log("Paystack webhook event:", event.event);

      if (event.event === "charge.success") {
        const reference = event.data.reference;
        const paidAmount = (event.data.amount ?? 0) / 100; // smallest unit -> major
        const serviceClient = createClient(
          Deno.env.get("SUPABASE_URL")!,
          Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
        );

        // Look up the expected amount we recorded server-side at init
        const { data: existingPayment } = await serviceClient
          .from("payments")
          .select("appointment_id, amount, currency, metadata")
          .eq("paystack_reference", reference)
          .maybeSingle();

        if (!existingPayment) {
          console.error("Webhook: unknown payment reference", reference);
          return new Response(JSON.stringify({ received: true }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        // SECURITY: Reject underpayment / overpayment mismatches.
        if (Math.abs(Number(existingPayment.amount) - paidAmount) > 0.01) {
          console.error(
            "Webhook amount mismatch",
            { reference, expected: existingPayment.amount, paid: paidAmount }
          );
          await serviceClient
            .from("payments")
            .update({
              status: "failed",
              metadata: { ...event.data, mismatch: true, expected: existingPayment.amount },
            })
            .eq("paystack_reference", reference);
          return new Response(JSON.stringify({ received: true, mismatch: true }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        await serviceClient
          .from("payments")
          .update({
            status: "success",
            paid_at: new Date().toISOString(),
            payment_method: event.data.channel,
            ...(isDirectSettlement(existingPayment.metadata) && typeof event.data.fees === "number" ? {
              fee_amount: event.data.fees / 100,
              processing_fee_amount: event.data.fees / 100,
            } : {}),
            metadata: { ...event.data, ...(isDirectSettlement(existingPayment.metadata) ? { settlement_mode: "paystack_split" } : {}) },
          })
          .eq("paystack_reference", reference);

        if (existingPayment.appointment_id) {
          await serviceClient
            .from("appointments")
            .update({ status: "confirmed" })
            .eq("id", existingPayment.appointment_id)
            .eq("status", "awaiting_payment");

          serviceClient.functions.invoke("send-booking-email", {
            body: { appointment_id: existingPayment.appointment_id, kind: "booking_confirmation" },
          }).catch((e) => console.error("booking email invoke failed", e));
        }

        console.log("Payment updated for reference:", reference);
      }

      return new Response(JSON.stringify({ received: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // --- All other actions require auth ---
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // --- Initialize payment ---
    if (action === "initialize") {
      const {
        appointment_id,
        currency,
        email,
        doctor_id,
        callback_url,
        consultation_type,
        payment_method,
        medical_aid_request_id,
        transaction_type,
      } = bodyJson as any;

      if (!appointment_id || !email || !doctor_id) {
        return new Response(
          JSON.stringify({ error: "Missing required fields" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // SECURITY: Always derive the amount server-side from the doctor's
      // active pricing for the requested consultation_type / payment_method.
      // The client NEVER supplies the amount.
      const serverFeeClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
      );

      const { data: apptRow, error: apptErr } = await serverFeeClient
        .from("appointments")
        .select("id, patient_id, doctor_id, pricing_tier_id, pricing_tier_type, payment_method_type, medical_aid_request_id")
        .eq("id", appointment_id)
        .single();

      if (apptErr || !apptRow) {
        return new Response(
          JSON.stringify({ error: "Appointment not found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // The caller must own the appointment
      if (apptRow.patient_id !== user.id) {
        return new Response(
          JSON.stringify({ error: "Forbidden" }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: consentActive, error: consentError } = await serverFeeClient.rpc("has_active_patient_consent", { _user: user.id });
      if (consentError || consentActive !== true) {
        return new Response(JSON.stringify({ error: "Active healthcare consent required. Review consent before paying." }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (apptRow.doctor_id !== doctor_id) {
        return new Response(
          JSON.stringify({ error: "Doctor mismatch for appointment" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const effectivePaymentMethod = payment_method || apptRow.payment_method_type || "card";
      const effectiveConsultationType = consultation_type || apptRow.pricing_tier_type || "private";

      let serverAmount: number | null = null;
      const resolvePrivateAmount = async (tierType: string) => {
        const { data: tier } = await serverFeeClient
          .from("doctor_pricing_tiers")
          .select("price")
          .eq("doctor_id", doctor_id)
          .eq("tier_type", tierType)
          .eq("is_active", true)
          .maybeSingle();
        if (tier && Number(tier.price) > 0) return Number(tier.price);
        if (tierType !== "private") return null;
        const { data: doctorRow } = await serverFeeClient
          .from("doctors")
          .select("consultation_fee")
          .eq("profile_id", doctor_id)
          .single();
        return doctorRow?.consultation_fee != null && Number(doctorRow.consultation_fee) > 0
          ? Number(doctorRow.consultation_fee)
          : null;
      };

      if (effectivePaymentMethod === "medical_aid") {
        // Medical aid collects only an approved co-payment; a private conversion
        // charges the doctor's server-side private fee. Both still require a split.
        const reqId = medical_aid_request_id || apptRow.medical_aid_request_id;
        if (!reqId) {
          return new Response(
            JSON.stringify({ error: "Medical aid request required for medical aid payment" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        const { data: maReq } = await serverFeeClient
          .from("medical_aid_requests")
          .select("copayment_amount, status, patient_id, doctor_id")
          .eq("id", reqId)
          .single();
        if (!maReq || maReq.patient_id !== user.id || maReq.doctor_id !== doctor_id) {
          return new Response(
            JSON.stringify({ error: "Invalid medical aid request" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        if (maReq.status === "private_requested") {
          serverAmount = await resolvePrivateAmount("private");
        } else if (["approved", "copay_requested"].includes(maReq.status)) {
          serverAmount = Number(maReq.copayment_amount ?? 0);
        } else {
          return new Response(
            JSON.stringify({ error: "Medical aid request is not approved for payment" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      } else {
        serverAmount = await resolvePrivateAmount(effectiveConsultationType);
      }

      if (serverAmount === null || !Number.isFinite(serverAmount) || serverAmount <= 0) {
        const isApprovedMedicalAid = effectivePaymentMethod === "medical_aid" && serverAmount === 0;
        return new Response(
          JSON.stringify({ error: isApprovedMedicalAid ? "No payment required for this booking" : "This doctor has not enabled pricing for this consultation type yet." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (serverAmount === null || serverAmount <= 0) {
        return new Response(
          JSON.stringify({ error: "No payment required for this booking" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const amount = serverAmount;

      // Reuse the DoctorsOnlining gateway config loaded above
      const payConfig = paymentConfig as Record<string, unknown> | null;
      const mode = envMode;

      const finalCurrency = consultationCurrency(mode, currency);
      console.log("Payment init:", { mode, finalCurrency });

      // Convert amount to kobo/pesewas (smallest unit)
      const amountInSmallestUnit = Math.round(Number(amount) * 100);

      const reference = `pay_${appointment_id}_${Date.now()}`;

      // Resolve where this consultation should settle (practice or independent doctor)
      const { data: payoutRows, error: payoutError } = await supabaseAdmin.rpc("get_doctor_payout_target", {
        _doctor_id: doctor_id,
      });
      const payout = (Array.isArray(payoutRows) ? payoutRows[0] : payoutRows) as
        | {
            practice_type?: string | null;
            subaccount_code?: string | null;
            hpcsa_number?: string | null;
            bhf_number?: string | null;
            practice_number?: string | null;
            practice_name?: string | null;
            doctor_name?: string | null;
            is_ready?: boolean | null;
            target_type?: string | null;
            practice_id?: string | null;
          }
        | null;

      if (payoutError || !payout?.is_ready || !payout.subaccount_code) {
        const directMessage = effectivePaymentMethod === "medical_aid"
          ? "Pay the co-payment or private consultation fee directly to the practice. No online card payment is available for this doctor."
          : "Card payment is unavailable because this doctor or practice has no active Paystack payout account. Choose medical aid if available, or contact the practice.";
        return new Response(JSON.stringify({ error: directMessage, code: "payout_account_required" }), {
          status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Demo and test records never move real money.
      if (mode === "live") {
        const { data: demoParty, error: demoError } = await supabaseAdmin.rpc("is_demo_payment_party", {
          _patient: user.id, _doctor: doctor_id, _practice: payout.practice_id ?? null,
        });
        if (demoError || demoParty !== false) {
          return new Response(JSON.stringify({
            error: "Demo and test accounts cannot make or receive live payments.",
            code: "demo_payment_blocked",
          }), { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
      }
      const { data: bookingOptions, error: bookingOptionsError } = await supabaseAdmin
        .rpc("get_doctor_booking_options", { _doctor_id: doctor_id })
        .maybeSingle();
      const paymentPathAllowed = effectivePaymentMethod === "medical_aid"
        ? bookingOptions?.payout_ready === true
        : bookingOptions?.card === true;
      if (bookingOptionsError || !paymentPathAllowed) {
        return new Response(JSON.stringify({
          error: effectivePaymentMethod === "medical_aid"
            ? "Pay the co-payment or private consultation fee directly to the practice."
            : "This doctor is not currently available for card bookings.",
          code: "card_booking_unavailable",
        }), { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      // Resolve and freeze the same effective plan used for earnings, before charging.
      const { data: feeDoctor, error: feeDoctorError } = await supabaseAdmin.from("doctors")
        .select("fee_settings_id, founding_pricing_plan_id, founding_locked, is_founding_doctor")
        .eq("profile_id", doctor_id).single();
      const planId = feeDoctor?.is_founding_doctor && feeDoctor.founding_locked && feeDoctor.founding_pricing_plan_id
        ? feeDoctor.founding_pricing_plan_id : feeDoctor?.fee_settings_id;
      const planQuery = supabaseAdmin.from("platform_fee_settings").select("id").eq("is_active", true);
      const { data: feePlan, error: planError } = await (planId
        ? planQuery.eq("id", planId) : planQuery.eq("is_default", true)).single();
      if (feeDoctorError || planError || !feePlan) {
        return new Response(JSON.stringify({ error: "Payment fee settings are unavailable. Please try again later." }), {
          status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: resolvedFee, error: feeError } = await supabaseAdmin.rpc("compute_platform_fee", {
        _amount: amount, _settings_id: feePlan.id,
      });
      if (feeError || resolvedFee == null) throw new Error("Could not resolve the platform fee");
      let split;
      let payoutTarget;
      try {
        split = buildDirectSplit(amount, Number(resolvedFee), payout);
        // Frozen before charging: later practice changes never move this money.
        payoutTarget = payoutSnapshot(payout, split.subaccount);
      } catch (error) {
        return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Invalid payment split" }), {
          status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const platformFee = split.transaction_charge / 100;
      const doctorNet = (amountInSmallestUnit - split.transaction_charge) / 100;

      const customFields = [
        { display_name: "Consultation ID", variable_name: "consultation_id", value: appointment_id },
        ...(payout?.doctor_name
          ? [{ display_name: "Doctor", variable_name: "doctor_name", value: formatDoctorName(undefined, payout.doctor_name) }]
          : []),
        ...(payout?.hpcsa_number
          ? [{ display_name: "HPCSA Number", variable_name: "hpcsa_number", value: payout.hpcsa_number }]
          : []),
        ...(payout?.practice_name
          ? [{ display_name: "Practice", variable_name: "practice_name", value: payout.practice_name }]
          : []),
        ...(payout?.practice_number
          ? [{ display_name: "Practice Number", variable_name: "practice_number", value: payout.practice_number }]
          : []),
        ...(payout?.bhf_number
          ? [{ display_name: "BHF Number", variable_name: "bhf_number", value: payout.bhf_number }]
          : []),
      ];

      // Initialize transaction on Paystack
      const paystackRes = await fetch(`${PAYSTACK_BASE}/transaction/initialize`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email,
          amount: amountInSmallestUnit,
          currency: finalCurrency,
          reference,
          callback_url: safeCallbackUrl(callback_url),
          channels: (payConfig?.payment_methods as string[]) || ["card"],
          ...split,
          metadata: {
            appointment_id,
            consultation_id: appointment_id,
            doctor_id,
            doctor_name: payout?.doctor_name ? formatDoctorName(undefined, payout.doctor_name) : null,
            hpcsa_number: payout?.hpcsa_number ?? null,
            practice_number: payout?.practice_number ?? null,
            bhf_number: payout?.bhf_number ?? null,
            practice_type: payout?.practice_type ?? null,
            patient_id: user.id,
            settlement_mode: "paystack_split",
            platform_fee_amount: platformFee,
            doctor_net_amount: doctorNet,
            fee_settings_id: feePlan.id,
            custom_fields: customFields,
          },
        }),
      });


      const paystackData = await paystackRes.json();

      if (!paystackData.status) {
        console.error("Paystack init failed:", paystackData);
        return new Response(
          JSON.stringify({ error: paystackData.message || "Failed to initialize payment" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Create payment record
      const serviceClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
      );

      const { error: paymentInsertError } = await serviceClient.from("payments").insert({
        business_unit: "doctorsonlining",
        payer_id: user.id,
        appointment_id,
        patient_id: user.id,
        doctor_id,
        amount: Number(amount),
        currency: finalCurrency,
        status: "pending",
        paystack_reference: reference,
        paystack_access_code: paystackData.data.access_code,
        fee_bearer: "platform",
        platform_fee_amount: platformFee,
        doctor_net_amount: doctorNet,
        processing_fee_amount: 0,
        metadata: { settlement_mode: "paystack_split", subaccount: split.subaccount, transaction_charge: split.transaction_charge, fee_settings_id: feePlan.id },
        ...payoutTarget,
        transaction_type: transaction_type || null,
      });
      if (paymentInsertError) throw new Error("Could not record this payment. Please try again later.");

      return new Response(
        JSON.stringify({
          authorization_url: paystackData.data.authorization_url,
          access_code: paystackData.data.access_code,
          reference,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- Verify payment ---
    if (action === "verify") {
      const { reference } = bodyJson as any;
      if (!reference) {
        return new Response(
          JSON.stringify({ error: "Reference required" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const paystackRes = await fetch(
        `${PAYSTACK_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` },
        }
      );

      const paystackData = await paystackRes.json();

      if (!paystackData.status) {
        return new Response(
          JSON.stringify({ error: paystackData.message || "Verification failed" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const txData = paystackData.data;
      const serviceClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
      );

      // SECURITY: Compare paid amount against the server-recorded expected
      // amount before confirming.
      const { data: existingPayment } = await serviceClient
        .from("payments")
        .select("appointment_id, amount, currency, status, patient_id, doctor_id, metadata, platform_fee_amount, doctor_net_amount")
        .eq("paystack_reference", reference)
        .maybeSingle();

      if (!existingPayment) {
        return new Response(
          JSON.stringify({ error: "Payment not found" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // SECURITY: Only the patient who owns the payment can verify it.
      if (existingPayment.patient_id !== user.id) {
        return new Response(
          JSON.stringify({ error: "Forbidden" }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Already settled (e.g. by the signed webhook): never re-process.
      if (existingPayment.status !== "pending") {
        return new Response(
          JSON.stringify({ status: existingPayment.status }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const paidAmount = (txData.amount ?? 0) / 100;
      const currencyMatches = !existingPayment.currency || !txData.currency ||
        String(existingPayment.currency).toUpperCase() === String(txData.currency).toUpperCase();
      const amountMatches =
        existingPayment &&
        txData.reference === reference &&
        currencyMatches &&
        Math.abs(Number(existingPayment.amount) - paidAmount) <= 0.01;

      const newStatus =
        txData.status === "success" && amountMatches ? "success" : "failed";

      // Fee split — Founding Doctors use their locked-in tiered plan, everyone
      // else falls back to the platform default plan.
      let platformFee: number | null = null;
      let processingFee: number | null = null;
      let doctorNet: number | null = null;
      const directSettlement = isDirectSettlement(existingPayment.metadata);
      if (newStatus === "success" && directSettlement) {
        platformFee = Number(existingPayment.platform_fee_amount);
        doctorNet = Number(existingPayment.doctor_net_amount);
        processingFee = typeof txData.fees === "number" ? txData.fees / 100 : null;
      } else if (newStatus === "success") {
        try {
          let settingsId: string | null = null;
          if (existingPayment.doctor_id) {
            const { data: doc } = await serviceClient
              .from("doctors")
              .select("fee_settings_id, founding_pricing_plan_id, founding_locked, is_founding_doctor")
              .eq("profile_id", existingPayment.doctor_id)
              .maybeSingle();
            settingsId = (doc?.is_founding_doctor && doc?.founding_locked && doc?.founding_pricing_plan_id)
              ? doc.founding_pricing_plan_id
              : (doc?.fee_settings_id ?? null);
          }
          const { data: plan } = settingsId
            ? await serviceClient.from("platform_fee_settings").select("*").eq("id", settingsId).eq("is_active", true).maybeSingle()
            : await serviceClient.from("platform_fee_settings").select("*").eq("is_default", true).eq("is_active", true).maybeSingle();

          const { data: fee } = await serviceClient.rpc("compute_platform_fee", {
            _amount: paidAmount,
            _settings_id: plan?.id ?? null,
          });
          platformFee = Number(fee ?? 0);
          processingFee = Math.round((paidAmount * (Number(plan?.processing_fee_percent ?? 3) / 100) + Number(plan?.processing_fee_fixed ?? 0)) * 100) / 100;
          doctorNet = Math.round((paidAmount - platformFee - processingFee) * 100) / 100;
        } catch (e) {
          console.error("fee split calculation failed", e);
        }
      }

      const { data: paymentRows } = await serviceClient
        .from("payments")
        .update({
          status: newStatus,
          ...(platformFee !== null ? {
            platform_fee_amount: platformFee,
            processing_fee_amount: processingFee,
            doctor_net_amount: doctorNet,
          } : {}),
          paid_at: txData.paid_at || null,
          payment_method: txData.channel || null,
          fee_amount: txData.fees ? txData.fees / 100 : null,
          metadata: { ...txData, amount_match: amountMatches, ...(directSettlement ? { settlement_mode: "paystack_split" } : {}) },
        })
        .eq("paystack_reference", reference)
        .eq("status", "pending")
        .select("appointment_id");

      // Confirm the appointment only if payment succeeded AND amount matches
      if (newStatus === "success" && paymentRows && paymentRows.length > 0 && paymentRows[0].appointment_id) {
        await serviceClient
          .from("appointments")
          .update({ status: "confirmed" })
          .eq("id", paymentRows[0].appointment_id)
          .eq("status", "awaiting_payment");

        serviceClient.functions.invoke("send-booking-email", {
          body: { appointment_id: paymentRows[0].appointment_id, kind: "booking_confirmation" },
        }).catch((e) => console.error("booking email invoke failed", e));
      }

      return new Response(
        JSON.stringify({
          status: newStatus,
          amount: txData.amount / 100,
          currency: txData.currency,
          paid_at: txData.paid_at,
          channel: txData.channel,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ error: "Unknown action. Use: initialize, verify, or webhook" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    console.error("paystack-payment error:", error);
    const msg = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

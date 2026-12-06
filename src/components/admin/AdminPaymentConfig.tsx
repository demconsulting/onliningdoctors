import { formatCurrency } from "@/lib/currency";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Loader2, CreditCard, Shield, Banknote, Settings2, AlertTriangle, ToggleLeft, ToggleRight, Crown } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useFoundingDoctorSlots, FOUNDING_FEE_BANDS, FOUNDING_GATEWAY_FEE_PERCENT } from "@/hooks/useFoundingDoctorSlots";

const CURRENCIES = [
  { code: "NGN", name: "Nigerian Naira" },
  { code: "USD", name: "US Dollar" },
  { code: "GHS", name: "Ghanaian Cedi" },
  { code: "ZAR", name: "South African Rand" },
];

const PAYMENT_METHODS = [
  { key: "card", label: "Card (Visa, Mastercard)" },
  { key: "bank_transfer", label: "Bank Transfer" },
  { key: "ussd", label: "USSD" },
  { key: "mobile_money", label: "Mobile Money" },
  { key: "qr", label: "QR Code" },
];

const NALA_PAYMENT_METHODS = [
  { key: "card", label: "Card (Visa, Mastercard)" },
];

const FEE_BEARERS = [
  { value: "patient", label: "Patient pays fees" },
  { value: "customer", label: "Customer pays fees" },
  { value: "doctor", label: "Doctor pays fees" },
  { value: "platform", label: "Platform absorbs fees" },
];

const PAYMENT_TIMINGS = [
  { value: "at_booking", label: "Pay at Booking", desc: "Patients pay when they book" },
  { value: "before_call", label: "Pay Before Call", desc: "Payment required before joining consultation" },
  { value: "after_completion", label: "Pay After Completion", desc: "Payment processed after consultation ends" },
];

const NALA_PAYMENT_TIMINGS = [
  { value: "at_booking", label: "Pay on Order", desc: "Payment collected when the service is ordered" },
  { value: "before_call", label: "Pay on Invoice", desc: "Payment required once the invoice is issued" },
  { value: "after_completion", label: "Pay on Delivery", desc: "Payment collected after the service is delivered" },
];

export type PaymentContext = "doctorsonlining" | "nalavation";

interface PaystackConfig {
  mode: "test" | "live";
  public_key_test: string;
  public_key_live: string;
  merchant_id: string;
  merchant_key: string;
  supported_currencies: string[];
  payment_methods: string[];
  fee_bearer: string;
  payment_timing: string;
  payouts_enabled: boolean;
  platform_commission_percent: number;
}

const DEFAULT_CONFIG: PaystackConfig = {
  mode: "test",
  public_key_test: "",
  public_key_live: "",
  merchant_id: "",
  merchant_key: "",
  supported_currencies: ["ZAR"],
  payment_methods: ["card"],
  fee_bearer: "patient",
  payment_timing: "at_booking",
  payouts_enabled: false,
  platform_commission_percent: 15,
};

const AdminPaymentConfig = ({ context = "doctorsonlining" }: { context?: PaymentContext }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<PaystackConfig>(DEFAULT_CONFIG);
  const [showModeConfirm, setShowModeConfirm] = useState(false);
  const [pendingMode, setPendingMode] = useState<"test" | "live">("test");
  const { toast } = useToast();
  const { slots: foundingSlots } = useFoundingDoctorSlots();

  const isNala = context === "nalavation";
  const platformLabel = isNala ? "Nalavation" : "DoctorsOnlining";
  const gatewayLabel = isNala ? "Payfast" : "Paystack";
  const provider = isNala ? "payfast" : "paystack";
  const timings = isNala ? NALA_PAYMENT_TIMINGS : PAYMENT_TIMINGS;
  const [passphrase, setPassphrase] = useState("");

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const { data } = await supabase
        .from("payment_gateway_configs")
        .select("*")
        .eq("context", context)
        .eq("provider", provider)
        .maybeSingle();
      if (data) {
        setConfig({
          mode: (data.mode as "test" | "live") ?? "test",
          public_key_test: data.public_key_test ?? "",
          public_key_live: data.public_key_live ?? "",
          merchant_id: (data as Record<string, unknown>).merchant_id as string ?? "",
          merchant_key: (data as Record<string, unknown>).merchant_key as string ?? "",
          supported_currencies: isNala ? ["ZAR"] : (data.supported_currencies ?? ["ZAR"]),
          payment_methods: data.payment_methods ?? ["card"],
          fee_bearer: data.fee_bearer ?? (isNala ? "customer" : "patient"),
          payment_timing: data.payment_timing ?? "at_booking",
          payouts_enabled: data.payouts_enabled ?? false,
          platform_commission_percent: Number(data.platform_commission_percent ?? 0),
        });
      }
      setLoading(false);
    };
    load();
  }, [context, isNala]);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase
      .from("payment_gateway_configs")
      .upsert(
        {
          context,
          provider,
          mode: config.mode,
          public_key_test: config.public_key_test,
          public_key_live: config.public_key_live,
          merchant_id: config.merchant_id,
          merchant_key: config.merchant_key,
          supported_currencies: isNala ? ["ZAR"] : config.supported_currencies,
          payment_methods: config.payment_methods,
          fee_bearer: config.fee_bearer,
          payment_timing: config.payment_timing,
          payouts_enabled: config.payouts_enabled,
          platform_commission_percent: config.platform_commission_percent,
        },
        { onConflict: "context,provider" }
      );
    if (error) {
      toast({ variant: "destructive", title: "Failed to save", description: error.message });
    } else {
      toast({ title: `${platformLabel} payment configuration saved` });
    }
    setSaving(false);
  };

  const toggleCurrency = (code: string) => {
    setConfig((prev) => ({
      ...prev,
      supported_currencies: prev.supported_currencies.includes(code)
        ? prev.supported_currencies.filter((c) => c !== code)
        : [...prev.supported_currencies, code],
    }));
  };

  const toggleMethod = (key: string) => {
    setConfig((prev) => ({
      ...prev,
      payment_methods: prev.payment_methods.includes(key)
        ? prev.payment_methods.filter((m) => m !== key)
        : [...prev.payment_methods, key],
    }));
  };

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Mode & API Keys */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            {platformLabel} {gatewayLabel} Configuration
          </CardTitle>
          <CardDescription>
            {isNala
              ? "Configure the Payfast merchant credentials and environment mode used for Nalavation care plan subscriptions."
              : `Configure the Paystack keys and environment mode used by ${platformLabel}. Each platform keeps its own gateway configuration.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className={`flex items-center justify-between rounded-lg border-2 p-5 transition-colors ${config.mode === "live" ? "border-destructive bg-destructive/5" : "border-green-500/50 bg-green-500/5"}`}>
            <div className="flex items-center gap-3">
              {config.mode === "test" ? (
                <ToggleLeft className="h-8 w-8 text-green-600" />
              ) : (
                <ToggleRight className="h-8 w-8 text-destructive" />
              )}
              <div>
                <Label className="text-base font-bold">Environment Mode</Label>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {config.mode === "test"
                    ? "Test mode — no real charges will be processed"
                    : "Live mode — real payments are being processed"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Badge
                variant={config.mode === "test" ? "secondary" : "destructive"}
                className="text-sm px-3 py-1 font-bold"
              >
                {config.mode === "test" ? "🧪 TEST" : "🔴 LIVE"}
              </Badge>
              <Button
                variant={config.mode === "test" ? "destructive" : "outline"}
                size="sm"
                onClick={() => {
                  const newMode = config.mode === "test" ? "live" : "test";
                  setPendingMode(newMode);
                  setShowModeConfirm(true);
                }}
              >
                Switch to {config.mode === "test" ? "Live" : "Test"}
              </Button>
            </div>
          </div>

          {config.mode === "live" && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive/10 border border-destructive/20 p-3">
              <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
              <div className="text-sm text-destructive">
                <p className="font-semibold">Live mode is active</p>
                <p>Real payments will be processed. Ensure your <strong>{isNala ? "NALAVATION_PAYFAST_MERCHANT_ID, NALAVATION_PAYFAST_MERCHANT_KEY and NALAVATION_PAYFAST_PASSPHRASE" : "PAYSTACK_LIVE_SECRET_KEY"}</strong> are set in Supabase Edge Function secrets.</p>
              </div>
            </div>
          )}

          <AlertDialog open={showModeConfirm} onOpenChange={setShowModeConfirm}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Switch to {pendingMode === "live" ? "Live" : "Test"} Mode?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {pendingMode === "live"
                    ? isNala
                      ? "Switching to live mode will process real payments. Make sure your live Payfast merchant credentials (NALAVATION_PAYFAST_MERCHANT_ID, NALAVATION_PAYFAST_MERCHANT_KEY, NALAVATION_PAYFAST_PASSPHRASE) are configured in Supabase secrets. This change takes effect after you save."
                      : "Switching to live mode will process real payments. Make sure your live Paystack secret key (PAYSTACK_LIVE_SECRET_KEY) is configured in Supabase secrets. This change takes effect after you save."
                    : isNala
                      ? "Switching to test mode will stop processing real payments. Only sandbox transactions will be processed using the Payfast sandbox environment. This change takes effect after you save."
                      : "Switching to test mode will stop processing real payments. Only test transactions will be processed using your test secret key (PAYSTACK_TEST_SECRET_KEY). This change takes effect after you save."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className={pendingMode === "live" ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : ""}
                  onClick={() => {
                    setConfig((prev) => ({ ...prev, mode: pendingMode }));
                    toast({
                      title: `Mode changed to ${pendingMode}`,
                      description: "Remember to save your configuration for changes to take effect.",
                    });
                  }}
                >
                  Yes, switch to {pendingMode}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <div className="space-y-3">
            {isNala ? (
              <>
                <div>
                  <Label>Merchant ID</Label>
                  <Input
                    placeholder="e.g. 10000100"
                    value={config.merchant_id}
                    onChange={(e) => setConfig((prev) => ({ ...prev, merchant_id: e.target.value }))}
                    className="mt-1 font-mono text-sm"
                  />
                </div>
                <div>
                  <Label>Merchant Key</Label>
                  <Input
                    placeholder="e.g. 46f0cd694581a"
                    value={config.merchant_key}
                    onChange={(e) => setConfig((prev) => ({ ...prev, merchant_key: e.target.value }))}
                    className="mt-1 font-mono text-sm"
                  />
                </div>
                <div>
                  <Label>Passphrase (optional)</Label>
                  <Input
                    type="password"
                    placeholder="Payfast MD5 passphrase"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    className="mt-1 font-mono text-sm"
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    The passphrase is never stored in the database — set it as the <code className="text-xs bg-muted px-1 py-0.5 rounded">NALAVATION_PAYFAST_PASSPHRASE</code> Edge Function secret below.
                  </p>
                </div>
              </>
            ) : (
              <>
                <div>
                  <Label>Test Public Key</Label>
                  <Input
                    placeholder="pk_test_..."
                    value={config.public_key_test}
                    onChange={(e) => setConfig((prev) => ({ ...prev, public_key_test: e.target.value }))}
                    className="mt-1 font-mono text-sm"
                  />
                </div>
                <div>
                  <Label>Live Public Key</Label>
                  <Input
                    placeholder="pk_live_..."
                    value={config.public_key_live}
                    onChange={(e) => setConfig((prev) => ({ ...prev, public_key_live: e.target.value }))}
                    className="mt-1 font-mono text-sm"
                  />
                </div>
              </>
            )}
            <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-3">
              <div>
                <Label className="text-sm font-semibold">{isNala ? "Payfast Credentials" : "Secret Keys"}</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  {isNala ? (
                    <>Payfast credentials and passphrases (<code className="text-xs bg-muted px-1 py-0.5 rounded">NALAVATION_PAYFAST_MERCHANT_ID</code>, <code className="text-xs bg-muted px-1 py-0.5 rounded">NALAVATION_PAYFAST_MERCHANT_KEY</code>, <code className="text-xs bg-muted px-1 py-0.5 rounded">NALAVATION_PAYFAST_PASSPHRASE</code>) are stored securely as encrypted Edge Function secrets — never in the browser or database.</>
                  ) : (
                    <>Secret keys (<code className="text-xs bg-muted px-1 py-0.5 rounded">PAYSTACK_TEST_SECRET_KEY</code> and <code className="text-xs bg-muted px-1 py-0.5 rounded">PAYSTACK_LIVE_SECRET_KEY</code>) are stored securely as encrypted Edge Function secrets — never in the browser or database.</>
                  )}
                </p>
              </div>
              <a
                href={`https://supabase.com/dashboard/project/${import.meta.env.VITE_SUPABASE_PROJECT_ID || 'ufgbavxidpmikiwicifv'}/settings/functions`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Button type="button" variant="outline" size="sm" className="gap-2 mt-1">
                  <Settings2 className="h-4 w-4" />
                  Update Secret Keys in Supabase
                </Button>
              </a>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Supported Currencies */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Banknote className="h-5 w-5 text-primary" />
            Supported Currencies
          </CardTitle>
          <CardDescription>
            {isNala
              ? "Nalavation subscriptions exclusively bill in South African Rand via Payfast."
              : "Select which currencies patients can pay in."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isNala ? (
            <div className="flex items-center gap-2 rounded-lg border border-primary bg-primary/5 p-3 w-fit">
              <Checkbox checked disabled />
              <div>
                <span className="font-medium text-sm">ZAR</span>
                <span className="text-xs text-muted-foreground ml-1">South African Rand</span>
              </div>
              <Badge variant="secondary" className="ml-2">Locked</Badge>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {CURRENCIES.map((c) => (
                <label
                  key={c.code}
                  className="flex items-center gap-2 rounded-lg border border-border p-3 cursor-pointer hover:bg-muted/50 transition-colors"
                >
                  <Checkbox
                    checked={config.supported_currencies.includes(c.code)}
                    onCheckedChange={() => toggleCurrency(c.code)}
                  />
                  <div>
                    <span className="font-medium text-sm">{c.code}</span>
                    <span className="text-xs text-muted-foreground ml-1">{c.name}</span>
                  </div>
                </label>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Payment Methods */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-primary" />
            Payment Methods
          </CardTitle>
          <CardDescription>Enable or disable payment channels.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {(isNala ? NALA_PAYMENT_METHODS : PAYMENT_METHODS).map((m) => (
              <label
                key={m.key}
                className="flex items-center gap-3 rounded-lg border border-border p-3 cursor-pointer hover:bg-muted/50 transition-colors"
              >
                <Checkbox
                  checked={config.payment_methods.includes(m.key)}
                  onCheckedChange={() => toggleMethod(m.key)}
                />
                <span className="text-sm font-medium">{m.label}</span>
              </label>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Fee Bearer & Payment Timing */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings2 className="h-5 w-5 text-primary" />
            Transaction Settings
          </CardTitle>
          <CardDescription>Configure fee allocation and payment collection timing.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div>
            <Label className="text-sm font-medium">Who Pays Transaction Fees?</Label>
            <Select
              value={config.fee_bearer}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, fee_bearer: v }))}
            >
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FEE_BEARERS.map((f) => (
                  <SelectItem key={f.value} value={f.value}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-sm font-medium">When Is Payment Required?</Label>
            <div className="mt-2 space-y-2">
              {timings.map((t) => (
                <label
                  key={t.value}
                  className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
                    config.payment_timing === t.value
                      ? "border-primary bg-primary/5"
                      : "border-border hover:bg-muted/50"
                  }`}
                >
                  <input
                    type="radio"
                    name="timing"
                    checked={config.payment_timing === t.value}
                    onChange={() => setConfig((prev) => ({ ...prev, payment_timing: t.value }))}
                    className="mt-1 accent-primary"
                  />
                  <div>
                    <span className="text-sm font-medium">{t.label}</span>
                    <p className="text-xs text-muted-foreground">{t.desc}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {!isNala && (
            <>
              <div>
                <Label className="text-sm font-medium">Platform Commission (%)</Label>
                <p className="text-xs text-muted-foreground mt-1 mb-2">
                  Percentage deducted from each doctor's consultation fee for platform usage.
                </p>
                <div className="flex items-center gap-3">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    value={config.platform_commission_percent}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        platform_commission_percent: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                      }))
                    }
                    className="w-28 font-mono"
                  />
                  <span className="text-sm text-muted-foreground font-medium">%</span>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border p-4">
                <div>
                  <Label className="text-base font-medium">Doctor Payouts</Label>
                  <p className="text-sm text-muted-foreground mt-1">
                    Enable manual payout management for doctors
                  </p>
                </div>
                <Switch
                  checked={config.payouts_enabled}
                  onCheckedChange={(checked) =>
                    setConfig((prev) => ({ ...prev, payouts_enabled: checked }))
                  }
                />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Founding Doctor fee structure */}
      {!isNala && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Crown className="h-5 w-5 text-primary" />
              Founding Doctor Fees
            </CardTitle>
            <CardDescription>
              Fixed platform fee bands applied to consultations booked with Founding Doctors.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4">
              <div>
                <Label className="text-base font-medium">Founding Doctors Count</Label>
                <p className="text-sm text-muted-foreground mt-1">
                  Limited to {foundingSlots.cap} doctors across the platform.
                </p>
              </div>
              <Badge variant={foundingSlots.remaining === 0 ? "secondary" : "default"} className="text-sm">
                {foundingSlots.used} of {foundingSlots.cap} slots assigned
              </Badge>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="pb-2 pr-4">Consultation fee</th>
                    <th className="pb-2 pr-4">Fixed platform fee</th>
                    <th className="pb-2 pr-4">Gateway fee</th>
                    <th className="pb-2">Total deduction</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {FOUNDING_FEE_BANDS.map((b) => (
                    <tr key={b.label}>
                      <td className="py-2 pr-4">{b.label}</td>
                      <td className="py-2 pr-4 font-mono">{formatCurrency(b.fee, "ZAR")}</td>
                      <td className="py-2 pr-4 font-mono">{FOUNDING_GATEWAY_FEE_PERCENT}%</td>
                      <td className="py-2 font-mono">
                        {formatCurrency(b.fee, "ZAR")} + {FOUNDING_GATEWAY_FEE_PERCENT}% of consultation fee
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              Doctors outside the founding programme continue on the standard platform fee structure.
              Assign or remove Founding Doctor status from the Doctor Verification page.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Save */}
      <div className="flex justify-end">
        <Button onClick={save} disabled={saving} size="lg">
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save Payment Configuration
        </Button>
      </div>
    </div>
  );
};

export default AdminPaymentConfig;

import { formatAppDate } from "@/lib/datetime";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Loader2, Save, Building2, User, Landmark, ArrowRight, CheckCircle2, Crown, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { feePlanLabel, resolveFeeSettings } from "@/lib/feeCalculator";
import { usePractice } from "@/hooks/usePractice";
import type { User as SupaUser } from "@supabase/supabase-js";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { functionErrorMessage } from "@/lib/functionError";
import BankSelect from "@/components/banking/BankSelect";
import { comparableBankName, universalBranchCode } from "@/lib/southAfricanBanks";

type BankResolution = {
  account_name: string;
  account_number: string;
  bank_name: string;
  bank_code: string;
};

interface DoctorBillingProps {
  user: SupaUser;
}

const ACCOUNT_TYPES = ["Cheque/Current", "Savings", "Transmission"];

const DoctorBilling = ({ user }: DoctorBillingProps) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isNew, setIsNew] = useState(true);
  const { toast } = useToast();
  const navigate = useNavigate();
  const { practice, loading: practiceLoading } = usePractice(user.id);
  const hasPractice = !!practice;
  const [foundingInfo, setFoundingInfo] = useState<{ doctor: any; plan: any } | null>(null);
  // Authoritative payout fields live on the `doctors` row (same source the admin
  // panel and subaccount creation use) — doctor_billing only stores the extras.
  const [isGroupMember, setIsGroupMember] = useState(false);
  const [practiceBank, setPracticeBank] = useState<{ bank_name: string | null; account_name: string | null; account_number: string | null } | null>(null);
  const [doctorBank, setDoctorBank] = useState<any>(null);
  const [pendingResolution, setPendingResolution] = useState<BankResolution | null>(null);
  const [bankChangePending, setBankChangePending] = useState(false);

  const [billing, setBilling] = useState({
    billing_type: "individual",
    bank_name: "",
    account_holder_name: "",
    account_number: "",
    branch_code: "",
    bank_swift_code: "",
    account_type: "",
    company_name: "",
    company_registration_number: "",
    company_vat_number: "",
    company_address: "",
    company_phone: "",
    company_email: "",
  });

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("doctor_billing" as any)
        .select("*")
        .eq("doctor_id", user.id)
        .single();

      // Authoritative payout bank details on the doctors row
      const { data: docBank } = await supabase
        .from("doctors")
        .select("practice_type, practice_id, bank_name, account_name, account_number, paystack_subaccount_code, is_payout_verified, payout_bank_code, payout_bank_validated_at")
        .eq("profile_id", user.id)
        .maybeSingle();
      const db = docBank as any;
      setDoctorBank(db || null);
      const groupMember = db?.practice_type === "group_member" && !!db?.practice_id;
      setIsGroupMember(groupMember);
      if (groupMember) {
        const { data: pb } = await (supabase as any).rpc("get_practice_banking", { _practice_id: db.practice_id });
        const row = Array.isArray(pb) ? pb[0] : pb;
        setPracticeBank(row ? { bank_name: row.bank_name ?? null, account_name: row.account_name ?? null, account_number: row.account_number ?? null } : null);
      }

      if (data) {
        const d = data as any;
        setIsNew(false);
        setBilling({
          billing_type: d.billing_type || "individual",
          // Prefer the authoritative doctors-row payout details over stale billing copies
          bank_name: db?.bank_name || d.bank_name || "",
          account_holder_name: db?.account_name || d.account_holder_name || "",
          account_number: db?.account_number || d.account_number || "",
          branch_code: universalBranchCode(db?.bank_name || d.bank_name) || d.branch_code || "",
          bank_swift_code: d.bank_swift_code || "",
          account_type: d.account_type || "",
          company_name: d.company_name || "",
          company_registration_number: d.company_registration_number || "",
          company_vat_number: d.company_vat_number || "",
          company_address: d.company_address || "",
          company_phone: d.company_phone || "",
          company_email: d.company_email || "",
        });
      } else if (db) {
        setBilling(current => ({ ...current, bank_name: db.bank_name || "", account_holder_name: db.account_name || "", account_number: db.account_number || "", branch_code: universalBranchCode(db.bank_name) }));
      }

      // Founding doctor pricing card
      const { data: docRow } = await supabase.from("doctors")
        .select("is_founding_doctor, founding_doctor_since, founding_expiry, founding_pricing_plan_id")
        .eq("profile_id", user.id).maybeSingle();
      if ((docRow as any)?.is_founding_doctor && (docRow as any)?.founding_pricing_plan_id) {
        const plan = await resolveFeeSettings(user.id);
        if (plan) setFoundingInfo({ doctor: docRow, plan });
      }
      setLoading(false);
    };
    load();
  }, [user.id]);

  const handleSave = async () => {
    if (!billing.bank_name.trim() || !billing.account_number.trim()) {
      toast({ variant: "destructive", title: "Bank name and account number are required" });
      return;
    }
    setSaving(true);
    const { data, error } = await supabase.functions.invoke("resolve-bank-account", {
      body: {
        doctor_id: user.id,
        bank_name: billing.bank_name,
        account_number: billing.account_number,
        bank_code: comparableBankName(billing.bank_name) === comparableBankName(doctorBank?.bank_name) ? doctorBank?.payout_bank_code || undefined : undefined,
      },
    });
    setSaving(false);
    if (error || data?.error) {
      toast({ variant: "destructive", title: "Bank account could not be validated", description: await functionErrorMessage(error, data) });
      return;
    }
    setPendingResolution(data as BankResolution);
  };

  const persistBilling = async () => {
    if (!pendingResolution) return;
    setSaving(true);
    const resolved = pendingResolution;
    const payload = {
      doctor_id: user.id,
      ...billing,
      bank_name: resolved.bank_name,
      account_holder_name: resolved.account_name,
      account_number: resolved.account_number,
      branch_code: universalBranchCode(resolved.bank_name) || billing.branch_code,
      ...(billing.billing_type === "individual" && {
        company_name: null,
        company_registration_number: null,
        company_vat_number: null,
        company_address: null,
        company_phone: null,
        company_email: null,
      }),
    };

    let error;
    if (isNew) {
      const res = await supabase.from("doctor_billing" as any).insert(payload as any);
      error = res.error;
      if (!error) setIsNew(false);
    } else {
      const res = await supabase.from("doctor_billing" as any).update(payload as any).eq("doctor_id", user.id);
      error = res.error;
    }

    let submittedForApproval = false;
    if (!error && !isGroupMember) {
      const hasRegulatedBank = !!(doctorBank?.paystack_subaccount_code || doctorBank?.bank_name || doctorBank?.account_name || doctorBank?.account_number);
      if (hasRegulatedBank) {
        const { data: existingChange } = await supabase.from("doctor_profile_changes" as any)
          .select("id").eq("doctor_id", user.id).eq("field_name", "payout_bank_details").eq("status", "pending").limit(1).maybeSingle();
        if (existingChange) {
          error = { message: "A bank change is already awaiting admin approval." };
        } else {
          const validatedAt = new Date().toISOString();
          const res = await supabase.from("doctor_profile_changes" as any).insert({
            doctor_id: user.id,
            field_name: "payout_bank_details",
            old_value: {
              bank_name: doctorBank?.bank_name || null,
              account_name: doctorBank?.account_name || null,
              account_number: doctorBank?.account_number || null,
            },
            new_value: {
              bank_name: resolved.bank_name,
              account_number: resolved.account_number,
              validated_account_name: resolved.account_name,
              bank_code: resolved.bank_code,
              validated_at: validatedAt,
            },
          });
          error = res.error;
          submittedForApproval = !error;
        }
      } else {
        const validatedAt = new Date().toISOString();
        const res = await supabase.from("doctors").update({
          bank_name: resolved.bank_name,
          account_name: resolved.account_name,
          account_number: resolved.account_number,
          payout_bank_code: resolved.bank_code,
          payout_validated_account_name: resolved.account_name,
          payout_bank_validated_at: validatedAt,
          payout_last_error: null,
        } as any).eq("profile_id", user.id);
        error = res.error;
        if (!error) {
          setDoctorBank((current: any) => ({
            ...current,
            bank_name: resolved.bank_name,
            account_name: resolved.account_name,
            account_number: resolved.account_number,
            payout_bank_code: resolved.bank_code,
            payout_bank_validated_at: validatedAt,
          }));
        }
      }
    }

    setSaving(false);
    setPendingResolution(null);
    if (error) {
      toast({ variant: "destructive", title: "Error saving billing details", description: error.message });
    } else if (submittedForApproval) {
      setBankChangePending(true);
      toast({ title: "Bank change submitted for admin approval", description: "Your current Paystack payout account stays active until the approved replacement is updated." });
    } else {
      toast({ title: "Bank account validated and saved", description: `Paystack confirmed the account holder as ${resolved.account_name}.` });
    }
  };

  const update = (field: string, value: string) => setBilling((prev) => ({ ...prev, [field]: value }));

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-6">
      {foundingInfo && (
        <Card className="relative overflow-hidden border-2 border-primary/40 bg-gradient-to-br from-primary/10 via-background to-accent/10">
          <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-primary/20 blur-3xl" />
          <CardHeader className="relative">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-gradient-to-br from-primary to-accent p-2.5 text-primary-foreground"><Crown className="h-5 w-5" /></div>
                <div>
                  <CardTitle className="font-display text-lg">Founding Doctor Early-Adopter Plan</CardTitle>
                  <p className="text-xs text-muted-foreground">{foundingInfo.plan?.name}</p>
                </div>
              </div>
              <Badge className="bg-gradient-to-r from-primary to-accent text-primary-foreground border-0">
                <Lock className="mr-1 h-3 w-3" /> LOCKED-IN
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="relative grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border bg-card/60 p-3">
              <p className="text-xs text-muted-foreground">Your platform fee</p>
              <p className="text-2xl font-bold text-primary">{feePlanLabel(foundingInfo.plan)}</p>
            </div>
            <div className="rounded-lg border bg-card/60 p-3">
              <p className="text-xs text-muted-foreground">Paystack gateway estimate</p>
              <p className="text-2xl font-bold">{foundingInfo.plan.processing_fee_percent}%</p>
              <p className="text-xs font-semibold text-primary">Paid by Doctors Onlining from its share, not deducted from your split.</p>
            </div>
            <div className="rounded-lg border bg-card/60 p-3">
              <p className="text-xs text-muted-foreground">Pricing protection</p>
              <p className="text-base font-semibold">
                {foundingInfo.doctor?.founding_expiry
                  ? `Until ${formatAppDate(foundingInfo.doctor.founding_expiry)}`
                  : "Lifetime"}
              </p>
              <p className="text-xs text-muted-foreground">Future fee increases never apply.</p>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 font-display">
            <Landmark className="h-5 w-5 text-primary" /> Payout Settings
          </CardTitle>
          <p className="text-sm text-muted-foreground">Paystack sends your consultation share directly to this account. Doctors Onlining receives only the platform fee.</p>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Billing Entity */}
          {hasPractice ? (
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                <div className="flex-1">
                  <div className="text-sm font-semibold">Billed as: {practice!.practice_name}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    Practice #{practice!.practice_number} · {practice!.email}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Your registered Practice is used as the billing entity. Update company details in Practice settings.
                  </p>
                  <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => navigate("/practice/settings")}>
                    Edit practice details <ArrowRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-3">
                <Label className="text-base font-semibold">Billing Type</Label>
                <RadioGroup
                  value={billing.billing_type}
                  onValueChange={(v) => update("billing_type", v)}
                  className="flex gap-4"
                >
                  <div className="flex items-center gap-2 rounded-lg border border-border p-3 cursor-pointer hover:bg-muted/50 transition-colors flex-1"
                    onClick={() => update("billing_type", "individual")}>
                    <RadioGroupItem value="individual" id="individual" />
                    <Label htmlFor="individual" className="flex items-center gap-2 cursor-pointer">
                      <User className="h-4 w-4 text-primary" /> Individual
                    </Label>
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-border p-3 cursor-pointer hover:bg-muted/50 transition-colors flex-1"
                    onClick={() => update("billing_type", "company")}>
                    <RadioGroupItem value="company" id="company" />
                    <Label htmlFor="company" className="flex items-center gap-2 cursor-pointer">
                      <Building2 className="h-4 w-4 text-primary" /> Company / Practice
                    </Label>
                  </div>
                </RadioGroup>
                {!practiceLoading && billing.billing_type === "company" && (
                  <p className="text-xs text-muted-foreground">
                    Tip: <button type="button" className="underline text-primary" onClick={() => navigate("/practice/setup")}>Register a Practice Account</button> to manage company details, prescriptions, and team in one place.
                  </p>
                )}
              </div>

              {billing.billing_type === "company" && (
                <div className="space-y-4 rounded-lg border border-border bg-muted/30 p-4">
                  <h3 className="font-display font-semibold flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-primary" /> Company Details
                  </h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Company Name</Label>
                      <Input value={billing.company_name} onChange={(e) => update("company_name", e.target.value)} placeholder="e.g. MedCare Practice (Pty) Ltd" />
                    </div>
                    <div className="space-y-2">
                      <Label>Registration Number</Label>
                      <Input value={billing.company_registration_number} onChange={(e) => update("company_registration_number", e.target.value)} placeholder="e.g. 2024/123456/07" />
                    </div>
                    <div className="space-y-2">
                      <Label>VAT Number (optional)</Label>
                      <Input value={billing.company_vat_number} onChange={(e) => update("company_vat_number", e.target.value)} placeholder="e.g. 4123456789" />
                    </div>
                    <div className="space-y-2">
                      <Label>Company Email</Label>
                      <Input type="email" value={billing.company_email} onChange={(e) => update("company_email", e.target.value)} placeholder="e.g. billing@medcare.co.za" />
                    </div>
                    <div className="space-y-2">
                      <Label>Company Phone</Label>
                      <Input value={billing.company_phone} onChange={(e) => update("company_phone", e.target.value)} placeholder="e.g. +27 11 234 5678" />
                    </div>
                    <div className="space-y-2 sm:col-span-2">
                      <Label>Company Address</Label>
                      <Input value={billing.company_address} onChange={(e) => update("company_address", e.target.value)} placeholder="e.g. 123 Main Road, Sandton, 2196" />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Bank Details */}
          {isGroupMember ? (
            <div className="space-y-4">
              <h3 className="font-display font-semibold flex items-center gap-2">
                <Landmark className="h-4 w-4 text-primary" /> Payout Bank Account
              </h3>
              <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <span className="block text-xs uppercase tracking-wide text-muted-foreground">Bank</span>
                    {practiceBank?.bank_name || "—"}
                  </div>
                  <div>
                    <span className="block text-xs uppercase tracking-wide text-muted-foreground">Account Holder</span>
                    {practiceBank?.account_name || "—"}
                  </div>
                  <div>
                    <span className="block text-xs uppercase tracking-wide text-muted-foreground">Account Number</span>
                    {practiceBank?.account_number ? `•••• ${practiceBank.account_number.slice(-4)}` : "—"}
                  </div>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  Payments settle into your practice's account. Only the practice owner can change these details in Practice settings.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <h3 className="font-display font-semibold flex items-center gap-2">
                <Landmark className="h-4 w-4 text-primary" /> Bank Account Details
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Bank Name</Label>
                  <BankSelect value={billing.bank_name} onChange={(bank_name, branch_code) => setBilling(current => ({ ...current, bank_name, branch_code }))} />
                </div>
                <div className="space-y-2">
                  <Label>Account Holder Name</Label>
                  <Input value={billing.account_holder_name} onChange={(e) => update("account_holder_name", e.target.value)} placeholder="Name as it appears on the account" />
                </div>
                <div className="space-y-2">
                  <Label>Account Number</Label>
                  <Input value={billing.account_number} onChange={(e) => update("account_number", e.target.value)} placeholder="Your bank account number" />
                </div>
                <div className="space-y-2">
                  <Label>Account Type</Label>
                  <Select value={billing.account_type} onValueChange={(v) => update("account_type", v)}>
                    <SelectTrigger><SelectValue placeholder="Select account type" /></SelectTrigger>
                    <SelectContent>
                      {ACCOUNT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Branch Code</Label>
                  <Input value={universalBranchCode(billing.bank_name) || billing.branch_code} readOnly aria-label="Universal branch code" placeholder="Select your bank first" />
                </div>
              </div>
              <details className="group rounded-lg border bg-muted/30 p-3">
                <summary className="cursor-pointer text-sm font-medium text-muted-foreground">International payouts (SWIFT)</summary>
                <div className="mt-3 space-y-2">
                  <Label>SWIFT Code</Label>
                  <Input value={billing.bank_swift_code} onChange={(e) => update("bank_swift_code", e.target.value)} placeholder="e.g. FIRNZAJJ" />
                  <p className="text-xs text-muted-foreground">Only required if you receive international payouts.</p>
                </div>
              </details>
            </div>
          )}

          {!isGroupMember && (
            <Button onClick={handleSave} disabled={saving || bankChangePending} className="gap-2 gradient-primary border-0 text-primary-foreground">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {bankChangePending ? "Bank Change Awaiting Approval" : "Validate & Save Billing Details"}
            </Button>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!pendingResolution} onOpenChange={(open) => { if (!open && !saving) setPendingResolution(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm the Paystack account holder</DialogTitle>
            <DialogDescription>Paystack resolved this bank account. Confirm that the account holder is correct before saving.</DialogDescription>
          </DialogHeader>
          {pendingResolution && (
            <div className="rounded-lg border bg-muted/30 p-4 text-sm space-y-2">
              <div><span className="text-muted-foreground">Account holder:</span> <strong>{pendingResolution.account_name}</strong></div>
              <div><span className="text-muted-foreground">Bank:</span> {pendingResolution.bank_name}</div>
              <div><span className="text-muted-foreground">Account:</span> •••• {pendingResolution.account_number.slice(-4)}</div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={saving} onClick={() => setPendingResolution(null)}>Cancel</Button>
            <Button disabled={saving} onClick={persistBilling}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              Confirm account holder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default DoctorBilling;

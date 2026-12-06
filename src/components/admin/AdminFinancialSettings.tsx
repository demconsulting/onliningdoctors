import { formatCurrency } from "@/lib/currency";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Loader2, Plus, Trash2, Star, DollarSign, Calculator } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { calculateFees, getPlatformFeeTiers, type FeeSettings, type PlatformFeeTier } from "@/lib/feeCalculator";
import RecalcProcessingFees from "./RecalcProcessingFees";

const BLANK: Omit<FeeSettings, "id"> = {
  name: "",
  description: "",
  is_default: false,
  is_active: true,
  platform_fee_mode: "tiered",
  platform_fee_tiers: [
    { max_amount: 350, fee: 65 },
    { max_amount: 700, fee: 75 },
    { max_amount: null, fee: 90 },
  ],
  platform_fee_percent: 10,
  processing_fee_percent: 3,
  processing_fee_fixed: 0,
  fixed_transaction_fee: 0,
  vat_enabled: false,
  vat_percent: 0,
  fee_bearer: "doctor",
  payout_schedule: "manual",
  minimum_payout: 200,
};

const AdminFinancialSettings = () => {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [plans, setPlans] = useState<FeeSettings[]>([]);
  const [editing, setEditing] = useState<FeeSettings | (Omit<FeeSettings, "id"> & { id?: string }) | null>(null);
  const [open, setOpen] = useState(false);
  const [doctors, setDoctors] = useState<any[]>([]);

  const load = async () => {
    setLoading(true);
    const [plansRes, docsRes] = await Promise.all([
      supabase.from("platform_fee_settings").select("*").order("is_default", { ascending: false }).order("name"),
      supabase.from("doctors").select("id, profile_id, fee_settings_id, profiles:profile_id(full_name)").eq("is_verified", true).order("created_at", { ascending: false }).limit(200),
    ]);
    setPlans((plansRes.data as any) || []);
    setDoctors((docsRes.data as any) || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const setDoctorPlan = async (doctorId: string, planId: string | null) => {
    const { error } = await supabase.from("doctors").update({ fee_settings_id: planId }).eq("id", doctorId);
    if (error) { toast({ variant: "destructive", title: "Update failed", description: error.message }); return; }
    toast({ title: "Doctor fee plan updated" });
    setDoctors(prev => prev.map(d => d.id === doctorId ? { ...d, fee_settings_id: planId } : d));
  };

  const openNew = () => { setEditing({ ...BLANK }); setOpen(true); };
  const openEdit = (p: FeeSettings) => { setEditing({ ...p }); setOpen(true); };

  const save = async () => {
    if (!editing) return;
    if (!editing.name.trim()) { toast({ variant: "destructive", title: "Name required" }); return; }
    setSaving(true);
    // If marking default, clear existing defaults first
    if (editing.is_default) {
      await supabase.from("platform_fee_settings").update({ is_default: false }).neq("id", (editing as any).id || "00000000-0000-0000-0000-000000000000");
    }
    const payload = { ...editing } as any;
    let error;
    if ((editing as any).id) {
      ({ error } = await supabase.from("platform_fee_settings").update(payload).eq("id", (editing as any).id));
    } else {
      ({ error } = await supabase.from("platform_fee_settings").insert(payload));
    }
    setSaving(false);
    if (error) { toast({ variant: "destructive", title: "Save failed", description: error.message }); return; }
    toast({ title: "Fee plan saved" });
    setOpen(false);
    setEditing(null);
    load();
  };

  const remove = async (p: FeeSettings) => {
    if (p.is_default) { toast({ variant: "destructive", title: "Can't delete the default plan" }); return; }
    if (!confirm(`Delete fee plan "${p.name}"?`)) return;
    const { error } = await supabase.from("platform_fee_settings").delete().eq("id", p.id);
    if (error) { toast({ variant: "destructive", title: "Delete failed", description: error.message }); return; }
    toast({ title: "Fee plan deleted" });
    load();
  };

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-6 max-w-5xl">
      <RecalcProcessingFees />
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2"><DollarSign className="h-5 w-5 text-primary" /> Financial Settings</CardTitle>
            <CardDescription>Configure platform fees, processing fees, fixed fees, VAT and payout rules. Assign per-doctor overrides from the doctor's profile.</CardDescription>
          </div>
          <Button onClick={openNew} className="w-full sm:w-auto shrink-0"><Plus className="mr-2 h-4 w-4" /> New Plan</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {plans.map((p) => {
            const ex = calculateFees(297, p);
            return (
              <div key={p.id} className="rounded-lg border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold">{p.name}</h3>
                      {p.is_default && <Badge variant="secondary" className="gap-1"><Star className="h-3 w-3" />Default</Badge>}
                      {!p.is_active && <Badge variant="outline">Inactive</Badge>}
                    </div>
                    {p.description && <p className="text-sm text-muted-foreground mt-1">{p.description}</p>}
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>Platform <strong className="text-foreground">{p.platform_fee_mode === "tiered" ? getPlatformFeeTiers(p).map(t => `R${t.fee}${t.max_amount === null ? "+" : ` <R${t.max_amount}`}`).join(" · ") : `${p.platform_fee_percent}%`}</strong></span>
                      <span>Processing <strong className="text-foreground">{p.processing_fee_percent}% + {p.processing_fee_fixed}</strong></span>
                      {p.fixed_transaction_fee > 0 && <span>Fixed <strong className="text-foreground">{p.fixed_transaction_fee}</strong></span>}
                      {p.vat_enabled && <span>VAT <strong className="text-foreground">{p.vat_percent}%</strong></span>}
                      <span>Bearer <strong className="text-foreground capitalize">{p.fee_bearer}</strong></span>
                      <span>Payout <strong className="text-foreground capitalize">{p.payout_schedule}</strong> · min {p.minimum_payout}</span>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground flex items-center gap-1">
                      <Calculator className="h-3 w-3" /> Example {formatCurrency(297, "ZAR")} → doctor receives <strong className="text-primary">{formatCurrency(ex.doctorNet, "ZAR")}</strong>{p.fee_bearer === "patient" && <> · patient pays <strong>{formatCurrency(ex.patientPays, "ZAR")}</strong></>}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => openEdit(p)}>Edit</Button>
                    <Button variant="ghost" size="sm" onClick={() => remove(p)} disabled={p.is_default}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Doctor-specific overrides</CardTitle>
          <CardDescription>Assign a non-default plan (e.g. VIP) to specific doctors. Leave blank to use the default plan.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {doctors.length === 0 && <p className="text-sm text-muted-foreground">No verified doctors yet.</p>}
          {doctors.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
              <span className="text-sm font-medium truncate">{d.profiles?.full_name || "Unnamed doctor"}</span>
              <Select
                value={d.fee_settings_id || "__default__"}
                onValueChange={(v) => setDoctorPlan(d.id, v === "__default__" ? null : v)}
              >
                <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__default__">Use default plan</SelectItem>
                  {plans.filter(p => p.is_active).map(p => (
                    <SelectItem key={p.id} value={p.id}>{p.name}{p.is_default ? " (default)" : ""}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing && (editing as any).id ? "Edit Fee Plan" : "New Fee Plan"}</DialogTitle>
            <DialogDescription>Define how fees are calculated and who pays them.</DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Plan name *</Label>
                  <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Default, VIP, Promo…" />
                </div>
                <div>
                  <Label>Fee bearer</Label>
                  <Select value={editing.fee_bearer} onValueChange={(v) => setEditing({ ...editing, fee_bearer: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="doctor">Doctor pays fees (deducted from earnings)</SelectItem>
                      <SelectItem value="patient">Patient pays fees (added on top)</SelectItem>
                      <SelectItem value="platform">Platform absorbs fees</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label>Description</Label>
                <Input value={editing.description || ""} onChange={(e) => setEditing({ ...editing, description: e.target.value })} placeholder="Optional" />
              </div>

              <div className="rounded-lg border border-border p-3 space-y-3">
                <div>
                  <Label>Platform fee type</Label>
                  <Select
                    value={editing.platform_fee_mode || "percent"}
                    onValueChange={(v) => setEditing({ ...editing, platform_fee_mode: v as "percent" | "tiered" })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="tiered">Fixed amount per consultation price band</SelectItem>
                      <SelectItem value="percent">Percentage of consultation fee</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {(editing.platform_fee_mode || "percent") === "tiered" ? (
                  <div className="space-y-2">
                    <Label>Price bands</Label>
                    {getPlatformFeeTiers(editing).map((t, i, arr) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground w-28 shrink-0">
                          {t.max_amount === null ? "R" + (arr[i - 1]?.max_amount ?? 0) + " and above" : "Under R"}
                        </span>
                        {t.max_amount !== null && (
                          <Input type="number" min={0} step={1} value={t.max_amount}
                            onChange={(e) => {
                              const next = getPlatformFeeTiers(editing);
                              next[i] = { ...next[i], max_amount: parseFloat(e.target.value) || 0 };
                              setEditing({ ...editing, platform_fee_tiers: next });
                            }} />
                        )}
                        <span className="text-xs text-muted-foreground shrink-0">fee R</span>
                        <Input type="number" min={0} step={1} value={t.fee}
                          onChange={(e) => {
                            const next = getPlatformFeeTiers(editing);
                            next[i] = { ...next[i], fee: parseFloat(e.target.value) || 0 };
                            setEditing({ ...editing, platform_fee_tiers: next });
                          }} />
                        <Button variant="ghost" size="sm" onClick={() => {
                          const next = getPlatformFeeTiers(editing).filter((_, j) => j !== i);
                          setEditing({ ...editing, platform_fee_tiers: next });
                        }}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    ))}
                    <Button variant="outline" size="sm" onClick={() => {
                      const next: PlatformFeeTier[] = getPlatformFeeTiers(editing);
                      const insertAt = Math.max(0, next.length - 1);
                      next.splice(insertAt, 0, { max_amount: 0, fee: 0 });
                      setEditing({ ...editing, platform_fee_tiers: next });
                    }}><Plus className="mr-2 h-4 w-4" /> Add band</Button>
                    <p className="text-xs text-muted-foreground">Bands are checked in order; the last band with no limit applies to everything above.</p>
                  </div>
                ) : (
                  <div className="sm:max-w-[200px]">
                    <Label>Platform fee %</Label>
                    <Input type="number" min={0} max={100} step={0.1} value={editing.platform_fee_percent}
                      onChange={(e) => setEditing({ ...editing, platform_fee_percent: parseFloat(e.target.value) || 0 })} />
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label>Processing fee %</Label>
                  <Input type="number" min={0} max={100} step={0.1} value={editing.processing_fee_percent}
                    onChange={(e) => setEditing({ ...editing, processing_fee_percent: parseFloat(e.target.value) || 0 })} />
                </div>
                <div>
                  <Label>Processing fixed</Label>
                  <Input type="number" min={0} step={0.01} value={editing.processing_fee_fixed}
                    onChange={(e) => setEditing({ ...editing, processing_fee_fixed: parseFloat(e.target.value) || 0 })} />
                </div>
                <div>
                  <Label>Fixed transaction fee</Label>
                  <Input type="number" min={0} step={0.01} value={editing.fixed_transaction_fee}
                    onChange={(e) => setEditing({ ...editing, fixed_transaction_fee: parseFloat(e.target.value) || 0 })} />
                </div>
                <div>
                  <Label>Minimum payout</Label>
                  <Input type="number" min={0} step={1} value={editing.minimum_payout}
                    onChange={(e) => setEditing({ ...editing, minimum_payout: parseFloat(e.target.value) || 0 })} />
                </div>
                <div>
                  <Label>Payout schedule</Label>
                  <Select value={editing.payout_schedule} onValueChange={(v) => setEditing({ ...editing, payout_schedule: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="manual">Manual</SelectItem>
                      <SelectItem value="weekly">Weekly</SelectItem>
                      <SelectItem value="monthly">Monthly</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="rounded-lg border border-border p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <Label>VAT</Label>
                    <p className="text-xs text-muted-foreground">Apply VAT on top of platform + processing fees.</p>
                  </div>
                  <Switch checked={editing.vat_enabled} onCheckedChange={(c) => setEditing({ ...editing, vat_enabled: c })} />
                </div>
                {editing.vat_enabled && (
                  <div>
                    <Label>VAT %</Label>
                    <Input type="number" min={0} max={100} step={0.1} value={editing.vat_percent}
                      onChange={(e) => setEditing({ ...editing, vat_percent: parseFloat(e.target.value) || 0 })} />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <Label>Default plan</Label>
                  <p className="text-xs text-muted-foreground">Used for any doctor without an override.</p>
                </div>
                <Switch checked={editing.is_default} onCheckedChange={(c) => setEditing({ ...editing, is_default: c })} />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <Label>Active</Label>
                  <p className="text-xs text-muted-foreground">Inactive plans aren't visible to doctors or used for new bookings.</p>
                </div>
                <Switch checked={editing.is_active} onCheckedChange={(c) => setEditing({ ...editing, is_active: c })} />
              </div>

              <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm">
                <p className="text-xs font-semibold mb-1 flex items-center gap-1"><Calculator className="h-3 w-3" /> Preview ({formatCurrency(297, "ZAR")} consultation)</p>
                {(() => {
                  const ex = calculateFees(297, { ...(editing as any), id: "preview" } as FeeSettings);
                  return (
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>Gross</span><span className="text-right text-foreground">{formatCurrency(ex.gross, "ZAR")}</span>
                      <span>Platform</span><span className="text-right">−{formatCurrency(ex.platformFee, "ZAR")}</span>
                      <span>Processing</span><span className="text-right">−{formatCurrency(ex.processingFee, "ZAR")}</span>
                      {ex.fixedFee > 0 && <><span>Fixed</span><span className="text-right">−{formatCurrency(ex.fixedFee, "ZAR")}</span></>}
                      {ex.vat > 0 && <><span>VAT</span><span className="text-right">−{formatCurrency(ex.vat, "ZAR")}</span></>}
                      <span className="font-semibold text-foreground">Doctor receives</span><span className="text-right font-semibold text-primary">{formatCurrency(ex.doctorNet, "ZAR")}</span>
                      {editing.fee_bearer === "patient" && <><span className="font-semibold text-foreground">Patient pays</span><span className="text-right font-semibold">{formatCurrency(ex.patientPays, "ZAR")}</span></>}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save plan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminFinancialSettings;

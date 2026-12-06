import { formatDoctorName } from "@/lib/doctorName";
import { formatAppDateTime } from "@/lib/datetime";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, ShieldCheck, ShieldX, ShieldBan, MapPin, FileText, Eye, Check, X, Mail, AlertTriangle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import DocumentViewerModal from "@/components/admin/DocumentViewerModal";
import { Switch } from "@/components/ui/switch";
import { Crown } from "lucide-react";
import { useFoundingDoctorSlots } from "@/hooks/useFoundingDoctorSlots";
import AdminAvatarEditor from "@/components/admin/AdminAvatarEditor";
import { bookingOptionsFromRpc, type BookingOptions } from "@/lib/bookingOptions";
import DoctorBookingStatusBadge from "@/components/admin/DoctorBookingStatusBadge";
import { functionErrorMessage } from "@/lib/functionError";
import { HPCSA_FORMAT_MESSAGE, isValidHpcsaNumber } from "@/lib/hpcsa";


interface PracticeHpcsaRow {
  id: string;
  practice_name: string | null;
  name: string | null;
  owner_hpcsa_number: string | null;
  status: string;
}

interface DoctorRow {
  id: string;
  profile_id: string;
  license_number: string | null;
  license_document_path: string | null;
  id_document_path: string | null;
  title: string | null;
  consultation_fee: number | null;
  welcome_email_sent_at: string | null;
  is_verified: boolean;
  is_available: boolean | null;
  is_suspended: boolean;
  is_founding_doctor: boolean | null;
  suspension_reason: string | null;
  accepted_payment_method: "medical_aid_only" | "card_only" | "both" | null;
  practice_type: "independent" | "group_member" | null;
  practice_id: string | null;
  practice_approval_status: string | null;
  bhf_number: string | null;
  paystack_subaccount_code: string | null;
  is_payout_verified: boolean | null;
  created_at: string;
  profile: {
    full_name: string | null;
    country: string | null;
    phone: string | null;
    avatar_url: string | null;
  } | null;
  has_availability?: boolean;
  reminders_sent?: number;
  last_email_at?: string | null;
  bookingOptions?: BookingOptions;
}

const AdminDoctorVerification = () => {
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<string | null>(null);
  const [suspendDialog, setSuspendDialog] = useState<{ doctor: DoctorRow } | null>(null);
  const [suspendReason, setSuspendReason] = useState("");
  const [viewer, setViewer] = useState<{ path: string; title: string } | null>(null);
  const [practiceNames, setPracticeNames] = useState<Record<string, string>>({});
  const [practiceHpcsaRows, setPracticeHpcsaRows] = useState<PracticeHpcsaRow[]>([]);
  const { toast } = useToast();
  const { slots: foundingSlots, refresh: refreshFoundingSlots } = useFoundingDoctorSlots();

  const viewDoc = (path: string, title: string) => {
    setViewer({ path, title });
  };


  const fetchDoctors = async () => {
    const { data, error } = await supabase
      .from("doctors")
      .select("id, profile_id, license_number, license_document_path, id_document_path, title, consultation_fee, welcome_email_sent_at, is_verified, is_available, is_suspended, is_founding_doctor, suspension_reason, accepted_payment_method, practice_type, practice_id, practice_approval_status, bhf_number, paystack_subaccount_code, is_payout_verified, created_at, profile:profiles!doctors_profile_id_fkey(full_name, country, phone, avatar_url)")
      .order("created_at", { ascending: false });

    const { data: practiceData, error: practiceError } = await supabase
      .from("practices")
      .select("id, practice_name, name, owner_hpcsa_number, status")
      .order("created_at", { ascending: false });
    if (practiceError) console.error("Failed to load practice HPCSA numbers", practiceError);
    setPracticeHpcsaRows((practiceData ?? []) as PracticeHpcsaRow[]);

    if (error) console.error(error);
    const rows = (data ?? []) as unknown as DoctorRow[];

    if (rows.length) {
      const ids = rows.map(r => r.profile_id);
      const [{ data: avail }, { data: emailLogs }] = await Promise.all([
        supabase.from("doctor_availability").select("doctor_id, start_time, end_time").in("doctor_id", ids).eq("is_available", true),
        supabase.from("doctor_onboarding_email_log").select("doctor_profile_id, email_type, sent_at, status").in("doctor_profile_id", ids).eq("status", "sent").order("sent_at", { ascending: false }),
      ]);
      const availSet = new Set((avail ?? []).filter(a => a.start_time < a.end_time).map(a => a.doctor_id));
      const emailMap = new Map<string, { reminders: number; last: string | null }>();
      for (const log of (emailLogs ?? []) as any[]) {
        const cur = emailMap.get(log.doctor_profile_id) ?? { reminders: 0, last: null };
        if (log.email_type.includes("reminder")) cur.reminders += 1;
        if (!cur.last || log.sent_at > cur.last) cur.last = log.sent_at;
        emailMap.set(log.doctor_profile_id, cur);
      }
      const bookingRows = await Promise.all(rows.map(async (row) => {
        const { data } = await supabase.rpc("get_doctor_booking_options" as any, { _doctor_id: row.profile_id }).maybeSingle();
        return { doctorId: row.profile_id, options: bookingOptionsFromRpc(data as any) };
      }));
      const bookingMap = new Map(bookingRows.map((row) => [row.doctorId, row.options]));
      for (const r of rows) {
        r.has_availability = availSet.has(r.profile_id);
        r.bookingOptions = bookingMap.get(r.profile_id);
        const e = emailMap.get(r.profile_id);
        r.reminders_sent = e?.reminders ?? 0;
        r.last_email_at = e?.last ?? null;
      }

      const practiceIds = [...new Set(rows.map((r) => r.practice_id).filter(Boolean))] as string[];
      if (practiceIds.length) {
        const { data: pracs } = await supabase.from("practices").select("id, practice_name").in("id", practiceIds);
        setPracticeNames(Object.fromEntries((pracs ?? []).map((p: any) => [p.id, p.practice_name])));
      }
    }

    setDoctors(rows);
    setLoading(false);
  };

  useEffect(() => { fetchDoctors(); }, []);

  const handleVerify = async (doctorId: string, profileId: string, verify: boolean) => {
    if (verify && !isValidHpcsaNumber(doctors.find(doctor => doctor.id === doctorId)?.license_number)) {
      toast({ variant: "destructive", title: "Invalid HPCSA format", description: HPCSA_FORMAT_MESSAGE });
      return;
    }
    setUpdating(doctorId);
    const { error } = await supabase
      .from("doctors")
      .update({ is_verified: verify, is_available: verify })
      .eq("id", doctorId);

    if (error) {
      toast({ variant: "destructive", title: "Update failed", description: error.message });
    } else {
      toast({ title: verify ? "Doctor verified" : "Doctor unverified" });
      if (verify) {
        const doctor = doctors.find((row) => row.id === doctorId);
        const functionName = doctor?.practice_type === "group_member" && doctor.practice_id
          ? "create-practice-subaccount"
          : "create-paystack-subaccount";
        const { data: payoutData, error: payoutError } = await supabase.functions.invoke(functionName, {
          body: doctor?.practice_type === "group_member" && doctor.practice_id
            ? { practice_id: doctor.practice_id, sync_bank_details: true }
            : { doctor_id: profileId, sync_bank_details: true },
        });
        if (payoutError || payoutData?.error) {
          toast({
            variant: "destructive",
            title: "Doctor verified, but payout account setup needs attention",
            description: await functionErrorMessage(payoutError, payoutData),
          });
        } else {
          toast({ title: "Paystack payout account ready", description: `Account holder: ${payoutData?.account_name || "confirmed by Paystack"}` });
        }
      }
      try {
        await supabase.functions.invoke("send-doctor-email", {
          body: { doctorProfileId: profileId, verified: verify },
        });
      } catch (emailErr) {
        console.error("Email notification failed:", emailErr);
      }
      fetchDoctors();
    }
    setUpdating(null);
  };

  const handleResendVerificationEmail = async (d: DoctorRow) => {
    setUpdating(d.id);
    try {
      const { error } = await supabase.functions.invoke("send-doctor-email", {
        body: { doctorProfileId: d.profile_id, verified: true },
      });
      if (error) throw error;
      toast({ title: "Verification email resent", description: `Sent to ${formatDoctorName(d.title, d.profile?.full_name)}.` });
    } catch (emailErr: any) {
      console.error("Email resend failed:", emailErr);
      toast({ variant: "destructive", title: "Failed to resend email", description: emailErr?.message });
    }
    setUpdating(null);
  };

  const handleSuspend = async () => {
    if (!suspendDialog || !suspendReason.trim()) {
      toast({ variant: "destructive", title: "Please provide a reason for suspension" });
      return;
    }
    const { doctor } = suspendDialog;
    setUpdating(doctor.id);

    const { error } = await supabase
      .from("doctors")
      .update({ is_suspended: true, is_available: false, suspension_reason: suspendReason.trim() })
      .eq("id", doctor.id);

    if (error) {
      toast({ variant: "destructive", title: "Suspension failed", description: error.message });
      setUpdating(null);
      return;
    }

    // Send notification to the doctor
    await supabase.from("notifications").insert({
      user_id: doctor.profile_id,
      title: "Account Suspended",
      message: `Your account has been suspended. Reason: ${suspendReason.trim()}`,
      type: "moderation",
      link: "/doctor",
    });

    toast({ title: "Doctor suspended", description: `${formatDoctorName(doctor.title, doctor.profile?.full_name)} has been suspended.` });
    setSuspendDialog(null);
    setSuspendReason("");
    setUpdating(null);
    fetchDoctors();
  };

  const handleUnsuspend = async (doctor: DoctorRow) => {
    setUpdating(doctor.id);
    const { error } = await supabase
      .from("doctors")
      .update({ is_suspended: false, is_available: true, suspension_reason: null })
      .eq("id", doctor.id);

    if (error) {
      toast({ variant: "destructive", title: "Failed to unsuspend", description: error.message });
      setUpdating(null);
      return;
    }

    // Notify doctor of reinstatement
    await supabase.from("notifications").insert({
      user_id: doctor.profile_id,
      title: "Account Reinstated",
      message: "Your account has been reinstated. You are now visible to patients again.",
      type: "moderation",
      link: "/doctor",
    });

    toast({ title: "Doctor reinstated", description: `${formatDoctorName(doctor.title, doctor.profile?.full_name)} has been reinstated.` });
    setUpdating(null);
    fetchDoctors();
  };

  const toggleFounding = async (d: DoctorRow, next: boolean) => {
    setUpdating(d.id);
    const { error } = await supabase
      .from("doctors")
      .update({ is_founding_doctor: next } as any)
      .eq("id", d.id);
    setUpdating(null);
    if (error) {
      toast({ variant: "destructive", title: "Update failed", description: error.message });
      return;
    }
    setDoctors((prev) => prev.map((x) => (x.id === d.id ? { ...x, is_founding_doctor: next } : x)));
    refreshFoundingSlots();
    toast({ title: next ? "Founding Doctor assigned" : "Founding Doctor status removed" });
  };

  const updatePaymentMethod = async (doctorId: string, value: "medical_aid_only" | "card_only" | "both") => {
    setUpdating(doctorId);
    const { error } = await supabase
      .from("doctors")
      .update({ accepted_payment_method: value } as any)
      .eq("id", doctorId);
    if (error) {
      toast({ variant: "destructive", title: "Update failed", description: error.message });
    } else {
      toast({ title: "Payment preference updated" });
      setDoctors(prev => prev.map(d => d.id === doctorId ? { ...d, accepted_payment_method: value } : d));
    }
    setUpdating(null);
  };

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  const pending = doctors.filter(d => !d.is_verified && !d.is_suspended);
  const verified = doctors.filter(d => d.is_verified && !d.is_suspended);
  const suspended = doctors.filter(d => d.is_suspended);
  const invalidDoctors = doctors.filter(d => d.license_number && !isValidHpcsaNumber(d.license_number));
  const invalidPractices = practiceHpcsaRows.filter(p => p.owner_hpcsa_number && !isValidHpcsaNumber(p.owner_hpcsa_number));

  const renderDoctorRow = (d: DoctorRow, actions: React.ReactNode) => (
    <tr key={d.id} className="text-foreground">
      <td className="py-3 pr-4 font-medium">
        <div className="flex items-start gap-3">
        <AdminAvatarEditor
          profileId={d.profile_id}
          currentUrl={d.profile?.avatar_url ?? null}
          fullName={d.profile?.full_name ?? null}
          onUploaded={() => fetchDoctors()}
        />
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-2">
            {formatDoctorName(d.title, d.profile?.full_name)}
            {d.is_founding_doctor && (
              <Badge className="gap-1 bg-gradient-to-r from-primary to-accent text-primary-foreground border-0 text-[10px]">
                <Crown className="h-3 w-3" /> Founding Doctor
              </Badge>
            )}
          </span>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <Switch
              checked={!!d.is_founding_doctor}
              disabled={updating === d.id || (!d.is_founding_doctor && foundingSlots.remaining <= 0)}
              onCheckedChange={(v) => toggleFounding(d, v)}
            />
            Founding ({foundingSlots.used}/{foundingSlots.cap})
          </span>
        </div>
        </div>
      </td>
      <td className="py-3 pr-4">{d.title || "—"}</td>
      <td className="py-3 pr-4">
        {d.profile?.country ? (
          <Badge variant="outline" className="gap-1">
            <MapPin className="h-3 w-3" />
            {d.profile.country}
          </Badge>
        ) : (
          <Badge variant="destructive" className="text-xs">Missing</Badge>
        )}
      </td>
      <td className="py-3 pr-4">
        <div className="flex items-center gap-2">
          {d.license_number ? (
            <>
              <span className="flex items-center gap-1"><FileText className="h-3 w-3 text-muted-foreground" />{d.license_number}</span>
              {d.license_document_path && (
                <Button size="sm" variant="ghost" className="h-6 px-2 gap-1 text-xs" onClick={() => viewDoc(d.license_document_path!, `HPCSA Document — ${formatDoctorName(d.title, d.profile?.full_name)}`)}>
                  <Eye className="h-3 w-3" /> HPCSA
                </Button>
              )}
            </>
          ) : (
            <Badge variant="destructive" className="text-xs">Missing</Badge>
          )}
        </div>
        {d.license_number && !isValidHpcsaNumber(d.license_number) && (
          <p className="mt-1 flex items-center gap-1 text-xs font-medium text-destructive">
            <AlertTriangle className="h-3 w-3" /> Invalid HPCSA format
          </p>
        )}
      </td>
      <td className="py-3 pr-4">
        {d.id_document_path ? (
          <Button size="sm" variant="ghost" className="h-6 px-2 gap-1 text-xs" onClick={() => viewDoc(d.id_document_path!, `ID Copy — ${formatDoctorName(d.title, d.profile?.full_name)}`)}>
            <Eye className="h-3 w-3" /> ID Copy
          </Button>
        ) : (
          <Badge variant="destructive" className="text-xs">Missing</Badge>
        )}
      </td>

      <td className="py-3 pr-4">
        <Select
          value={d.accepted_payment_method || "both"}
          onValueChange={(v) => updatePaymentMethod(d.id, v as any)}
          disabled={updating === d.id}
        >
          <SelectTrigger className="h-7 w-[160px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="both">Both</SelectItem>
            <SelectItem value="medical_aid_only">Medical Aid only</SelectItem>
            <SelectItem value="card_only">Card only</SelectItem>
          </SelectContent>
        </Select>
      </td>
      <td className="py-3 pr-4">
        <div className="flex flex-col gap-1 text-xs">
          <span className="flex items-center gap-1.5">
            {d.practice_type === "group_member" ? (
              <>
                <Badge variant="secondary" className="text-[10px]">Group</Badge>
                <span>{d.practice_id ? practiceNames[d.practice_id] || "Practice" : "No practice linked"}</span>
                {d.practice_approval_status === "pending" && (
                  <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-600/40">Owner approval pending</Badge>
                )}
              </>
            ) : (
              <Badge variant="outline" className="text-[10px]">Independent</Badge>
            )}
          </span>
          <span className="text-muted-foreground">
            BHF: {d.bhf_number || "Private / Cash Only"}
          </span>
          <DoctorBookingStatusBadge options={d.bookingOptions} />
          <span>
            {d.paystack_subaccount_code && d.is_payout_verified ? (
              <Badge variant="outline" className="gap-1 text-[10px] text-green-600 border-green-600/30">
                <Check className="h-3 w-3" /> {d.practice_type === "group_member" ? "Practice payout" : "Subaccount active"}
              </Badge>
            ) : d.practice_type === "group_member" ? (
              <Badge variant="outline" className="text-[10px]">Via practice payout</Badge>
            ) : (
              <Badge variant="outline" className="gap-1 text-[10px] text-amber-600 border-amber-600/40">No payout account</Badge>
            )}
          </span>
        </div>
      </td>
      <td className="py-3">{actions}</td>
    </tr>
  );

  const StatusIcon = ({ ok }: { ok: boolean }) =>
    ok ? <Check className="h-4 w-4 text-green-600" /> : <X className="h-4 w-4 text-destructive" />;

  return (
    <div className="space-y-6">
      {(invalidDoctors.length > 0 || invalidPractices.length > 0) && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-display text-destructive">
              <AlertTriangle className="h-5 w-5" />
              HPCSA follow-up ({invalidDoctors.length + invalidPractices.length})
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              These saved numbers fail the required format. {HPCSA_FORMAT_MESSAGE} Existing records have not been rewritten.
            </p>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            {invalidDoctors.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold">Doctors</h3>
                <ul className="space-y-2">
                  {invalidDoctors.map(d => (
                    <li key={`invalid-doctor-${d.id}`} className="rounded-md border border-destructive/20 bg-background p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{formatDoctorName(d.title, d.profile?.full_name)}</span>
                        <Badge variant={d.is_verified ? "destructive" : "outline"}>{d.is_verified ? "Approved" : "Not approved"}</Badge>
                      </div>
                      <p className="mt-1 font-mono text-xs">{d.license_number}</p>
                      <p className="mt-1 text-xs font-medium text-destructive">Invalid HPCSA format</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {invalidPractices.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold">Practices</h3>
                <ul className="space-y-2">
                  {invalidPractices.map(p => (
                    <li key={`invalid-practice-${p.id}`} className="rounded-md border border-destructive/20 bg-background p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{p.practice_name || p.name || "Unnamed practice"}</span>
                        <Badge variant={p.status === "approved" ? "destructive" : "outline"}>{p.status.replace(/_/g, " ")}</Badge>
                      </div>
                      <p className="mt-1 font-mono text-xs">{p.owner_hpcsa_number}</p>
                      <p className="mt-1 text-xs font-medium text-destructive">Invalid HPCSA format</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Onboarding Progress for Unverified Doctors */}
      {pending.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-display">
              <ShieldCheck className="h-5 w-5 text-primary" />
              Onboarding Status ({pending.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="pb-2 pr-4">Doctor</th>
                    <th className="pb-2 pr-2 text-center">ID</th>
                    <th className="pb-2 pr-2 text-center">HPCSA</th>
                    <th className="pb-2 pr-2 text-center">Photo</th>
                    <th className="pb-2 pr-2 text-center">Fee</th>
                    <th className="pb-2 pr-2 text-center">Schedule</th>
                    <th className="pb-2 pr-4 text-center">Welcome Email</th>
                    <th className="pb-2 pr-4 text-center">Reminders</th>
                    <th className="pb-2">Last Email</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pending.map((d) => (
                    <tr key={`progress-${d.id}`}>
                      <td className="py-2 pr-4 font-medium">{formatDoctorName(d.title, d.profile?.full_name)}</td>
                      <td className="py-2 pr-2 text-center"><div className="flex justify-center"><StatusIcon ok={!!d.id_document_path} /></div></td>
                      <td className="py-2 pr-2 text-center"><div className="flex justify-center"><StatusIcon ok={!!d.license_document_path} /></div></td>
                      <td className="py-2 pr-2 text-center"><div className="flex justify-center"><StatusIcon ok={!!d.profile?.avatar_url} /></div></td>
                      <td className="py-2 pr-2 text-center"><div className="flex justify-center"><StatusIcon ok={!!d.consultation_fee && Number(d.consultation_fee) > 0} /></div></td>
                      <td className="py-2 pr-2 text-center"><div className="flex justify-center"><StatusIcon ok={!!d.has_availability} /></div></td>
                      <td className="py-2 pr-4 text-center"><div className="flex justify-center"><StatusIcon ok={!!d.welcome_email_sent_at} /></div></td>
                      <td className="py-2 pr-4 text-center">
                        <Badge variant={d.reminders_sent ? "secondary" : "outline"}>{d.reminders_sent ?? 0}</Badge>
                      </td>
                      <td className="py-2 text-xs text-muted-foreground whitespace-nowrap">
                        {d.last_email_at ? formatAppDateTime(d.last_email_at) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Pending Verification */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 font-display">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Pending Verification ({pending.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">No doctors awaiting verification.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="pb-2 pr-4">Name</th>
                    <th className="pb-2 pr-4">Title</th>
                    <th className="pb-2 pr-4">Country</th>
                    <th className="pb-2 pr-4">License #</th>
                    <th className="pb-2 pr-4">ID Copy</th>
                    <th className="pb-2 pr-4">Payment</th>
                    <th className="pb-2 pr-4">Practice / Payout</th>
                    <th className="pb-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pending.map((d) => {
                    const missing: string[] = [];
                    if (!d.profile?.country) missing.push("country");
                    if (!d.license_number) missing.push("license #");
                    if (!d.license_document_path) missing.push("HPCSA document");
                    if (!d.id_document_path) missing.push("ID copy");
                    const invalidHpcsa = !!d.license_number && !isValidHpcsaNumber(d.license_number);
                    const blocked = missing.length > 0 || invalidHpcsa;
                    return renderDoctorRow(d, (
                      <Button
                        size="sm"
                        onClick={() => handleVerify(d.id, d.profile_id, true)}
                        disabled={updating === d.id || blocked}
                        title={invalidHpcsa ? `Invalid HPCSA format. ${HPCSA_FORMAT_MESSAGE}` : blocked ? `Missing: ${missing.join(", ")}` : "Approve doctor"}
                      >
                        {updating === d.id ? <Loader2 className="h-3 w-3 animate-spin" /> : "Approve"}
                      </Button>
                    ));
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Verified Doctors */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 font-display">
            <ShieldCheck className="h-5 w-5 text-green-600" />
            Verified Doctors ({verified.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {verified.length === 0 ? (
            <p className="text-sm text-muted-foreground">No verified doctors yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="pb-2 pr-4">Name</th>
                    <th className="pb-2 pr-4">Title</th>
                    <th className="pb-2 pr-4">Country</th>
                    <th className="pb-2 pr-4">License #</th>
                    <th className="pb-2 pr-4">ID Copy</th>
                    <th className="pb-2 pr-4">Payment</th>
                    <th className="pb-2 pr-4">Practice / Payout</th>
                    <th className="pb-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {verified.map((d) =>
                    renderDoctorRow(d, (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleResendVerificationEmail(d)}
                          disabled={updating === d.id}
                          title="Resend verification success email"
                        >
                          {updating === d.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Mail className="mr-1 h-3 w-3" />}
                          Resend Email
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-destructive border-destructive/30 hover:bg-destructive/10"
                          onClick={() => { setSuspendDialog({ doctor: d }); setSuspendReason(""); }}
                          disabled={updating === d.id}
                        >
                          <ShieldBan className="mr-1 h-3 w-3" /> Suspend
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleVerify(d.id, d.profile_id, false)}
                          disabled={updating === d.id}
                        >
                          {updating === d.id ? <Loader2 className="h-3 w-3 animate-spin" /> : "Revoke"}
                        </Button>
                      </div>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Suspended Doctors */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 font-display">
            <ShieldBan className="h-5 w-5 text-destructive" />
            Suspended Doctors ({suspended.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {suspended.length === 0 ? (
            <p className="text-sm text-muted-foreground">No suspended doctors.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="pb-2 pr-4">Name</th>
                    <th className="pb-2 pr-4">Title</th>
                    <th className="pb-2 pr-4">Country</th>
                    <th className="pb-2 pr-4">Reason</th>
                    <th className="pb-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {suspended.map((d) => (
                    <tr key={d.id} className="text-foreground">
                      <td className="py-3 pr-4 font-medium">{formatDoctorName(d.title, d.profile?.full_name)}</td>
                      <td className="py-3 pr-4">{d.title || "—"}</td>
                      <td className="py-3 pr-4">
                        <Badge variant="outline" className="gap-1">
                          <MapPin className="h-3 w-3" />
                          {d.profile?.country || "—"}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 max-w-xs">
                        <p className="text-sm text-muted-foreground line-clamp-2">{d.suspension_reason || "No reason provided"}</p>
                      </td>
                      <td className="py-3">
                        <Button
                          size="sm"
                          onClick={() => handleUnsuspend(d)}
                          disabled={updating === d.id}
                        >
                          {updating === d.id ? <Loader2 className="h-3 w-3 animate-spin" /> : "Reinstate"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Suspend Dialog */}
      <Dialog open={!!suspendDialog} onOpenChange={(open) => { if (!open) setSuspendDialog(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Suspend {formatDoctorName(suspendDialog?.doctor.title, suspendDialog?.doctor.profile?.full_name)}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              This doctor will be hidden from patients and notified of the suspension with the reason you provide.
            </p>
            <div>
              <Label>Reason for Suspension</Label>
              <Textarea
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="Explain why this doctor is being suspended..."
                rows={4}
              />
            </div>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setSuspendDialog(null)}>Cancel</Button>
              <Button
                variant="destructive"
                onClick={handleSuspend}
                disabled={!suspendReason.trim() || updating === suspendDialog?.doctor.id}
              >
                {updating === suspendDialog?.doctor.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ShieldBan className="mr-1 h-4 w-4" />}
                Suspend Doctor
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <DocumentViewerModal
        open={!!viewer}
        onOpenChange={(o) => { if (!o) setViewer(null); }}
        bucket="doctor-licenses"
        filePath={viewer?.path ?? null}
        title={viewer?.title}
      />
    </div>
  );
};


export default AdminDoctorVerification;

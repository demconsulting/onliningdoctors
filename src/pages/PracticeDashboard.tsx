import { formatDoctorName } from "@/lib/doctorName";
import { formatCurrency } from "@/lib/currency";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Building2, Wallet, Users, Download } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { earningMonths, earningTotals, earningsCsv, earningsForMonth, monthLabel, type MonthlyDoctorEarning } from "@/lib/practiceEarnings";
import { downloadCsv } from "@/lib/downloadFile";
import { toast } from "sonner";
import { usePractice } from "@/hooks/usePractice";
import type { User } from "@supabase/supabase-js";

interface Banking {
  bank_name: string | null;
  account_name: string | null;
  account_number: string | null;
  paystack_subaccount_code: string | null;
  is_payout_verified: boolean | null;
}

interface PracticeDoctor {
  profile_id: string;
  practice_approval_status: string | null;
  license_number: string | null;
  full_name?: string | null;
  title?: string | null;
}


const PracticeDashboard = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const { practice, myMember, loading: practiceLoading } = usePractice(user?.id);
  const [banking, setBanking] = useState<Banking | null>(null);
  const [earnings, setEarnings] = useState<MonthlyDoctorEarning[]>([]);
  const [month, setMonth] = useState<string>("all");
  const [doctors, setDoctors] = useState<PracticeDoctor[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const isOwner = !!practice && !!user && practice.owner_id === user.id;
  const isManager = isOwner || myMember?.role === "practice_admin";

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate("/login"); return; }
      setUser(session.user);
      setChecking(false);
    })();
  }, [navigate]);

  const loadData = useCallback(async () => {
    if (!practice) return;
    const [{ data: bank }, { data: earn }, { data: docs }] = await Promise.all([
      supabase.rpc("get_practice_banking", { _practice_id: practice.id }),
      supabase.rpc("practice_monthly_doctor_earnings", { _practice_id: practice.id }),
      supabase.from("doctors").select("profile_id, title, practice_approval_status, license_number").eq("practice_id", practice.id),
    ]);
    setBanking((Array.isArray(bank) ? bank[0] : bank) as Banking | null);
    setEarnings((earn || []) as MonthlyDoctorEarning[]);
    const rows = (docs || []) as PracticeDoctor[];
    if (rows.length) {
      const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", rows.map((r) => r.profile_id));
      const byId = new Map((profiles || []).map((p) => [p.id, p.full_name]));
      rows.forEach((r) => { r.full_name = formatDoctorName(r.title, byId.get(r.profile_id)); });
    }
    setDoctors(rows);
  }, [practice]);

  useEffect(() => { loadData(); }, [loadData]);

  const review = async (doctorId: string, approve: boolean) => {
    setBusyId(doctorId);
    const { error } = await supabase.rpc("practice_review_doctor", { _doctor_id: doctorId, _approve: approve });
    setBusyId(null);
    if (error) { toast.error(error.message); return; }
    toast.success(approve ? "Doctor approved — their new card bookings are paid to the practice" : "Doctor removed from practice payouts");
    loadData();
  };

  if (checking || practiceLoading) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }

  if (!practice) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="container mx-auto flex-1 px-4 py-12">
          <Card className="mx-auto max-w-xl">
            <CardHeader>
              <CardTitle>No practice yet</CardTitle>
              <CardDescription>Register a practice or ask a practice owner to add you to theirs.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button onClick={() => navigate("/practice/setup")}>Register a practice</Button>
            </CardContent>
          </Card>
        </main>
        <Footer />
      </div>
    );
  }

  const months = earningMonths(earnings);
  const shown = earningsForMonth(earnings, month);
  const totals = earningTotals(shown);
  const currency = shown[0]?.currency || "ZAR";
  const money = (v: number) => formatCurrency(v, currency);
  const exportCsv = () => downloadCsv(
    earningsCsv(shown),
    `practice-earnings-${month === "all" ? "all-months" : month.slice(0, 7)}.csv`,
  );
  const pendingDoctors = doctors.filter((d) => d.practice_approval_status !== "approved");

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="container mx-auto flex-1 space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">{practice.practice_name}</h1>
            <p className="text-sm text-muted-foreground">Practice #{practice.practice_number}</p>
          </div>
          <Button variant="outline" onClick={() => navigate("/practice/team")}>Manage team</Button>
        </div>

        {isManager && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base"><Wallet className="h-4 w-4 text-primary" /> Payout status</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3 text-sm">
              <Badge variant={banking?.paystack_subaccount_code ? "default" : "outline"}>
                {banking?.paystack_subaccount_code ? "Active — payout account linked" : "Not linked yet"}
              </Badge>
              <Badge variant={banking?.is_payout_verified ? "secondary" : "outline"}>
                {banking?.is_payout_verified ? "Verified" : "Awaiting verification"}
              </Badge>
              <span className="text-muted-foreground">
                {banking?.bank_name || "No bank"} · {banking?.account_number ? `•••• ${banking.account_number.slice(-4)}` : "—"}
              </span>
            </CardContent>
          </Card>
        )}

        {isManager && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base"><Users className="h-4 w-4 text-primary" /> Doctors</CardTitle>
              <CardDescription>A doctor is paid by this practice only after you approve them here. Until then, and after you remove them, their bookings are paid to their own account.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {doctors.length === 0 && <p className="text-sm text-muted-foreground">No doctors have joined yet.</p>}
              {doctors.map((d) => (
                <div
                  key={d.profile_id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm ${d.practice_approval_status !== "approved" ? "border-primary/40 bg-primary/5" : "border-border"}`}
                >
                  <div>
                    <div className="font-medium">{formatDoctorName(undefined, d.full_name)}</div>
                    <div className="text-xs text-muted-foreground">HPCSA {d.license_number || "—"}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={d.practice_approval_status === "approved" ? "default" : "outline"}>
                      {d.practice_approval_status === "approved" ? "Approved" : "Pending"}
                    </Badge>
                    {d.profile_id === practice.owner_id ? (
                      <Badge variant="secondary">Owner</Badge>
                    ) : d.practice_approval_status === "approved" ? (
                      <Button size="sm" variant="outline" disabled={busyId === d.profile_id} onClick={() => review(d.profile_id, false)}>Remove</Button>
                    ) : (
                      <>
                        <Button size="sm" disabled={busyId === d.profile_id} onClick={() => review(d.profile_id, true)}>Approve</Button>
                        <Button size="sm" variant="outline" disabled={busyId === d.profile_id} onClick={() => review(d.profile_id, false)}>Reject</Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
              {pendingDoctors.length > 0 && (
                <p className="text-xs text-muted-foreground">{pendingDoctors.length} doctor(s) awaiting your approval.</p>
              )}
            </CardContent>
          </Card>
        )}

        {isManager ? (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base"><Building2 className="h-4 w-4 text-primary" /> Earnings per doctor</CardTitle>
                  <CardDescription>Card payments paid into the practice account, per doctor and month, so you can pay each doctor. Doctors who have left stay listed for the months they worked.</CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={month} onValueChange={setMonth}>
                    <SelectTrigger className="w-[180px]" aria-label="Month"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All months</SelectItem>
                      {months.map(m => <SelectItem key={m} value={m}>{monthLabel(m)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button variant="outline" onClick={exportCsv} disabled={shown.length === 0}>
                    <Download className="mr-2 h-4 w-4" />Export CSV
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                {[["Consultations", String(totals.consultations)], ["Consultation fees", money(totals.gross)], ["Paid to practice", money(totals.net)]].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-border p-3">
                    <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
                    <div className="text-lg font-semibold">{value}</div>
                  </div>
                ))}
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead>Doctor</TableHead>
                    <TableHead className="text-right">Consultations</TableHead>
                    <TableHead className="text-right">Consultation fees</TableHead>
                    <TableHead className="text-right">Platform fees</TableHead>
                    <TableHead className="text-right">Paid to practice</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((e) => (
                    <TableRow key={`${e.month}-${e.doctor_id}-${e.currency}`}>
                      <TableCell>{monthLabel(e.month)}</TableCell>
                      <TableCell>
                        {formatDoctorName(e.doctor_title, e.doctor_name)}
                        {e.hpcsa_number && <div className="text-xs text-muted-foreground">HPCSA {e.hpcsa_number}</div>}
                      </TableCell>
                      <TableCell className="text-right">{e.consultations}</TableCell>
                      <TableCell className="text-right">{formatCurrency(Number(e.gross), e.currency)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(Number(e.platform_fee), e.currency)}</TableCell>
                      <TableCell className="text-right font-medium">{formatCurrency(Number(e.net), e.currency)}</TableCell>
                    </TableRow>
                  ))}
                  {shown.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No paid consultations for this period yet.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Your earnings</CardTitle>
              <CardDescription>This practice pays you. See your consultation earnings in your doctor dashboard under Earnings &amp; Payouts.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline"><Link to="/doctor-dashboard?tab=earnings">Open Earnings &amp; Payouts</Link></Button>
            </CardContent>
          </Card>
        )}
      </main>
      <Footer />
    </div>
  );
};

export default PracticeDashboard;

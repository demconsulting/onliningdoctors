import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Loader2, Building2, Search, ShieldCheck, Mail, Clock } from "lucide-react";
import { toast } from "sonner";
import type { User } from "@supabase/supabase-js";
import { Link } from "react-router-dom";
import BankSelect from "@/components/banking/BankSelect";
import { getSouthAfricanBank } from "@/lib/southAfricanBanks";
import { payoutSummaryKey, usePayoutSummary } from "@/hooks/usePayoutSummary";
import { isPaidByPractice, paidByLabel } from "@/lib/payoutTarget";

interface Props { user: User }

interface DoctorRow {
  bhf_number: string | null;
  bank_name: string | null;
  account_name: string | null;
  account_number: string | null;
  paystack_subaccount_code: string | null;
  is_payout_verified: boolean | null;
}

interface PracticeOption {
  id: string;
  practice_name: string;
  practice_number: string;
  bhf_number: string | null;
}

const PracticeStructureCard = ({ user }: Props) => {
  const queryClient = useQueryClient();
  const { data: payout, isLoading: payoutLoading } = usePayoutSummary(user.id);
  const [doctor, setDoctor] = useState<DoctorRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [bank, setBank] = useState({ bank_name: "", account_name: "", account_number: "", bhf_number: "" });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PracticeOption[]>([]);
  const [searching, setSearching] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("doctors")
      .select("bhf_number, bank_name, account_name, account_number, paystack_subaccount_code, is_payout_verified")
      .eq("profile_id", user.id)
      .maybeSingle();
    const row = (data as DoctorRow | null) ?? null;
    setDoctor(row);
    if (row) {
      setBank({
        bank_name: row.bank_name || "",
        account_name: row.account_name || "",
        account_number: row.account_number || "",
        bhf_number: row.bhf_number || "",
      });
    }
    setLoading(false);
  }, [user.id]);

  useEffect(() => { load(); }, [load]);

  const refresh = async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: payoutSummaryKey(user.id) }), load()]);
  };

  const searchPractices = async () => {
    if (query.trim().length < 2) return;
    setSearching(true);
    // Strip PostgREST filter syntax characters so typed text can't alter the filter
    const safe = query.trim().replace(/[%,()*.:\\"']/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    if (safe.length < 2) { setSearching(false); return; }
    const { data } = await supabase
      .from("practices")
      .select("id, practice_name, practice_number, bhf_number")
      .eq("status", "approved")
      .or(`practice_name.ilike.%${safe}%,practice_number.ilike.%${safe}%`)
      .limit(10);
    setResults((data || []) as PracticeOption[]);
    setSearching(false);
  };

  const saveBank = async () => {
    if (!getSouthAfricanBank(bank.bank_name) || !bank.account_name.trim() || !bank.account_number.trim()) {
      toast.error("Bank name, account holder and account number are required");
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from("doctors")
      .update({
        bank_name: getSouthAfricanBank(bank.bank_name)!.name,
        account_name: bank.account_name.trim(),
        account_number: bank.account_number.trim(),
        bhf_number: bank.bhf_number.trim() || null,
      })
      .eq("profile_id", user.id);
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Saved — an admin will approve your payout account");
    refresh();
  };

  const run = async (action: () => PromiseLike<{ error: { message: string } | null }>, success: string) => {
    setSaving(true);
    const { error } = await action();
    setSaving(false);
    if (error) { toast.error(error.message); return false; }
    toast.success(success);
    await refresh();
    return true;
  };

  const joinPractice = (practiceId: string) =>
    run(() => supabase.rpc("request_join_practice", { _practice_id: practiceId }), "Request sent — the practice owner must approve you");
  const leavePractice = (message: string) => run(() => supabase.rpc("leave_practice"), message);
  const respond = (memberId: string, accept: boolean) =>
    run(() => supabase.rpc("respond_practice_invite", { _member_id: memberId, _accept: accept }),
      accept ? "You joined the practice — new card bookings are paid to the practice" : "Invitation declined");

  if (loading || payoutLoading) {
    return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  }

  const practicePaid = isPaidByPractice(payout);
  const invites = payout?.invites ?? [];

  return (
    <div className="space-y-4">
      {invites.map(invite => (
        <Card key={invite.member_id} className="border-primary/40 bg-primary/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-start gap-3">
              <Mail className="mt-0.5 h-5 w-5 text-primary" />
              <div>
                <div className="font-semibold">{invite.practice_name} invited you to join</div>
                <p className="text-xs text-muted-foreground">If you accept, new card bookings are paid to the practice and the practice pays you. Earlier payments are not affected.</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" disabled={saving} onClick={() => respond(invite.member_id, true)}>Accept</Button>
              <Button size="sm" variant="outline" disabled={saving} onClick={() => respond(invite.member_id, false)}>Decline</Button>
            </div>
          </CardContent>
        </Card>
      ))}

      {practicePaid ? (
        <Card>
          <CardHeader>
            <CardTitle className="font-display flex items-center gap-2"><Building2 className="h-5 w-5 text-primary" /> {paidByLabel(payout)}</CardTitle>
            <CardDescription>
              {payout?.is_owner
                ? "You own this practice. Patients' card payments go into the practice's bank account."
                : "Patients' card payments go straight to the practice, and the practice pays you. You don't need bank details here."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            {!payout?.is_ready && <Badge variant="outline">The practice's payout account is not active yet — card bookings are paused</Badge>}
            {payout?.is_owner ? (
              <>
                <Button asChild variant="outline"><Link to="/practice/settings">My Practice &amp; Medical Aid</Link></Button>
                <Button asChild variant="outline"><Link to="/practice/dashboard">Practice Team &amp; Earnings</Link></Button>
              </>
            ) : (
              <AlertDialog>
                <AlertDialogTrigger asChild><Button variant="outline" disabled={saving}>Leave practice</Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Leave {payout?.practice_name}?</AlertDialogTitle>
                    <AlertDialogDescription>
                      New bookings will be paid into your own payout account. Consultations already paid stay with the practice.
                      {!payout?.own_payout_ready && " You don't have your own payout account yet, so patients can't pay you by card until you add your bank details and they are approved."}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Stay</AlertDialogCancel>
                    <AlertDialogAction onClick={() => leavePractice("You left the practice")}>Leave practice</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="font-display">Your payout account</CardTitle>
              <CardDescription>Patients' card payments settle straight into this bank account.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!payout?.own_payout_ready && (
                <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
                  Patients can't pay you by card until your bank details are saved and approved.
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="bank_name">Bank name</Label>
                  <BankSelect id="bank_name" value={bank.bank_name} onChange={name => setBank({ ...bank, bank_name: name })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="account_name">Account holder</Label>
                  <Input id="account_name" value={bank.account_name} onChange={(e) => setBank({ ...bank, account_name: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="account_number">Account number</Label>
                  <Input id="account_number" value={bank.account_number} onChange={(e) => setBank({ ...bank, account_number: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bhf_number">BHF practice number (optional)</Label>
                  <Input id="bhf_number" value={bank.bhf_number} onChange={(e) => setBank({ ...bank, bhf_number: e.target.value })} placeholder="Required only for medical aid claims" />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={saveBank} disabled={saving}>
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save banking details
                </Button>
                <Badge variant={doctor?.paystack_subaccount_code ? "default" : "outline"}>
                  {doctor?.paystack_subaccount_code ? "Payout account active" : "Awaiting admin approval"}
                </Badge>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-display">Practice</CardTitle>
              <CardDescription>Join a practice to be paid by it instead. The practice then receives your card payments and pays you.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button asChild variant="outline"><Link to="/practice/settings"><Building2 className="mr-2 h-4 w-4" />My Practice &amp; Medical Aid</Link></Button>
              {payout?.pending_practice_id ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">
                  <div>
                    <div className="font-medium">{payout.pending_practice_name || "Your practice"}</div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" />
                      {payout.pending_reason === "practice_review"
                        ? "The practice is waiting for admin approval."
                        : "Waiting for the practice owner to approve you."}
                      {" "}Until then you are still paid into your own account.
                    </div>
                  </div>
                  {!payout.is_owner && (
                    <Button size="sm" variant="outline" disabled={saving} onClick={() => leavePractice("Request withdrawn")}>Withdraw request</Button>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex gap-2">
                    <Input
                      aria-label="Search approved practices"
                      placeholder="Search approved practices by name or number"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); searchPractices(); } }}
                    />
                    <Button type="button" variant="outline" aria-label="Search" onClick={searchPractices} disabled={searching}>
                      {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                    </Button>
                  </div>
                  <div className="space-y-2">
                    {results.map((p) => (
                      <div key={p.id} className="flex items-center justify-between rounded-md border border-border p-3 text-sm">
                        <div>
                          <div className="font-medium">{p.practice_name}</div>
                          <div className="text-xs text-muted-foreground">
                            Practice #{p.practice_number}{p.bhf_number ? ` · BHF ${p.bhf_number}` : ""}
                          </div>
                        </div>
                        <Button size="sm" onClick={() => joinPractice(p.id)} disabled={saving}>Request to join</Button>
                      </div>
                    ))}
                  </div>
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <ShieldCheck className="h-3.5 w-3.5" /> You keep being paid into your own account until the practice owner approves you.
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};

export default PracticeStructureCard;

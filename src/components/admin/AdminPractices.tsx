import { formatDoctorName } from "@/lib/doctorName";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Check, X, Building2, MapPin, Phone, Mail, ShieldCheck, ShieldX, Eye, Landmark } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { functionErrorMessage } from "@/lib/functionError";
import { HPCSA_FORMAT_MESSAGE, isValidHpcsaNumber } from "@/lib/hpcsa";
import { useQuery } from "@tanstack/react-query";
import BankSelect from "@/components/banking/BankSelect";
import { maskedAccount, practiceFollowUp } from "@/lib/practiceFollowUp";
import { getSouthAfricanBank } from "@/lib/southAfricanBanks";

type PracticeStatus = "pending_admin_approval" | "approved" | "rejected";

interface Practice {
  id: string;
  owner_id: string;
  practice_name: string;
  practice_number: string;
  bhf_number: string | null;
  owner_doctor_name: string;
  owner_hpcsa_number: string;
  email: string;
  phone: string;
  address: string;
  bank_name: string | null;
  account_name: string | null;
  account_number: string | null;
  paystack_subaccount_code: string | null;
  is_payout_verified: boolean;
  photo_urls: string[] | null;
  status: PracticeStatus | string;
  rejection_reason: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

const statusBadge = (status: PracticeStatus | string) => {
  switch (status) {
    case "pending_admin_approval":
      return <Badge variant="outline" className="gap-1"><ShieldCheck className="h-3 w-3" /> Pending Approval</Badge>;
    case "approved":
      return <Badge className="gap-1 bg-green-600 text-white border-0"><Check className="h-3 w-3" /> Approved</Badge>;
    case "rejected":
      return <Badge variant="destructive" className="gap-1"><ShieldX className="h-3 w-3" /> Rejected</Badge>;
    default:
      return <Badge variant="secondary">{status}</Badge>;
  }
};

const AdminPractices = () => {
  const [practices, setPractices] = useState<Practice[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<string | null>(null);
  const [selected, setSelected] = useState<Practice | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [showRejectDialog, setShowRejectDialog] = useState(false);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [bankCode, setBankCode] = useState("");
  const [bank, setBank] = useState({ bank_name: "", account_name: "", account_number: "" });
  const [creatingSubaccount, setCreatingSubaccount] = useState(false);
  const { toast } = useToast();
  const ownerIds = [...new Set(practices.map(practice => practice.owner_id))].sort();
  const { data: ownerDoctors = [], isLoading: ownersLoading, error: ownersError } = useQuery({
    queryKey: ["admin-practice-owner-comparison", ownerIds],
    enabled: ownerIds.length > 0,
    queryFn: async () => {
      const rows: { profile_id: string; license_number: string | null; bank_name: string | null; account_number: string | null }[] = [];
      for (let index = 0; index < ownerIds.length; index += 100) {
        const { data, error } = await supabase.from("doctors").select("profile_id, license_number, bank_name, account_number").in("profile_id", ownerIds.slice(index, index + 100));
        if (error) throw error;
        rows.push(...(data || []));
      }
      return rows;
    },
  });
  const followUps = practiceFollowUp(practices, ownerDoctors);
  const differences = followUps.filter(row => row.hpcsaMismatch || row.bankMismatch || !row.doctor);

  // Generate signed URLs for the selected practice's photos (private bucket)
  useEffect(() => {
    setPhotoUrls([]);
    setBankCode("");
    setBank({
      bank_name: selected?.bank_name ?? "",
      account_name: selected?.account_name ?? "",
      account_number: selected?.account_number ?? "",
    });
    if (!selected?.photo_urls?.length) return;
    (async () => {
      const { data, error } = await supabase.storage
        .from("practice-photos")
        .createSignedUrls(selected.photo_urls!, 3600);
      if (!error && data) {
        setPhotoUrls(data.map((d) => d.signedUrl).filter(Boolean));
      }
    })();
  }, [selected]);

  const createSubaccount = async (practice: Practice, bankCodeOverride?: string) => {
    const draftBank = selected?.id === practice.id ? bank : practice;
    const bankDetails = {
      bank_name: getSouthAfricanBank(draftBank.bank_name)?.name || "",
      account_name: draftBank.account_name?.trim() || "",
      account_number: draftBank.account_number?.trim() || "",
    };
    if (!bankDetails.bank_name || !bankDetails.account_name || !bankDetails.account_number) {
      toast({
        variant: "destructive",
        title: "Bank details missing",
        description: "Select the correct bank, account holder name and account number for this practice, then create the payout account.",
      });
      return false;
    }
    setCreatingSubaccount(true);
    const { data, error } = await supabase.functions.invoke("create-practice-subaccount", {
      body: {
        practice_id: practice.id,
        ...bankDetails,
        sync_bank_details: true,
        ...(bankCodeOverride ? { bank_code: bankCodeOverride } : {}),
      },
    });
    setCreatingSubaccount(false);
    if (error || data?.error) {
      const message = await functionErrorMessage(error, data);
      toast({ variant: "destructive", title: "Payout account not created", description: message });
      return false;
    }
      toast({
      title: data?.already_exists ? "Payout account already linked" : data?.updated ? "Payout account updated" : "Payout account created",
      description: `Paystack confirmed account holder ${data?.account_name || bankDetails.account_name}. Subaccount ${data?.subaccount_code} is linked to ${practice.practice_name}.`,
    });
    fetchPractices();
    return true;
  };

  const fetchPractices = async () => {
    setLoading(true);
    const rows: Practice[] = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await supabase.from("practices").select("*").order("created_at", { ascending: false }).order("id").range(start, start + 499);
      if (error) {
        toast({ variant: "destructive", title: "Failed to load practices", description: error.message });
        setLoading(false);
        return;
      }
      rows.push(...((data || []) as Practice[]));
      if (!data || data.length < 500) break;
    }
    setPractices(rows);
    setLoading(false);
  };

  useEffect(() => { fetchPractices(); }, []);

  const handleApprove = async (practice: Practice) => {
    if (!isValidHpcsaNumber(practice.owner_hpcsa_number)) {
      toast({ variant: "destructive", title: "Invalid HPCSA format", description: HPCSA_FORMAT_MESSAGE });
      return;
    }
    setProcessing(practice.id);
    const { error } = await supabase.rpc("admin_review_practice", {
      _practice_id: practice.id,
      _approve: true,
    });
    if (error) {
      setProcessing(null);
      toast({ variant: "destructive", title: "Approval failed", description: error.message });
      return;
    }
    toast({ title: "Practice approved", description: `${practice.practice_name} is now approved.` });
    // Automatically create the Paystack payout subaccount
    await createSubaccount({ ...practice, status: "approved" }, selected?.id === practice.id ? bankCode || undefined : undefined);
    setProcessing(null);
    setSelected(null);
  };

  const openReject = (practice: Practice) => {
    setSelected(practice);
    setRejectReason("");
    setShowRejectDialog(true);
  };

  const handleReject = async () => {
    if (!selected) return;
    const reason = rejectReason.trim();
    if (!reason) {
      toast({ variant: "destructive", title: "Please provide a rejection reason" });
      return;
    }
    setProcessing(selected.id);
    const { error } = await supabase.rpc("admin_review_practice", {
      _practice_id: selected.id,
      _approve: false,
      _reason: reason,
    });
    setProcessing(null);
    setShowRejectDialog(false);
    if (error) {
      toast({ variant: "destructive", title: "Rejection failed", description: error.message });
      return;
    }
    toast({ title: "Practice rejected", description: `${selected.practice_name} has been rejected.` });
    setSelected(null);
    setRejectReason("");
    fetchPractices();
  };

  const pending = practices.filter((p) => p.status === "pending_admin_approval");
  const approved = practices.filter((p) => p.status === "approved");
  const rejected = practices.filter((p) => p.status === "rejected");

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  const renderPracticeCard = (practice: Practice) => (
    <Card key={practice.id} className="mb-4">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-base flex items-center gap-2">
              <Building2 className="h-4 w-4 text-primary" />
              {practice.practice_name}
              {(practice as any).is_demo && <Badge variant="outline" className="border-blue-600 text-blue-600">DEMO</Badge>}
            </CardTitle>
            <div className="text-sm text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
              <span className="flex items-center gap-1"><MapPin className="h-3 w-3" /> {practice.address || "No address"}</span>
              <span className="flex items-center gap-1"><Mail className="h-3 w-3" /> {practice.email}</span>
              <span className="flex items-center gap-1"><Phone className="h-3 w-3" /> {practice.phone || "—"}</span>
            </div>
            {!!followUps.find(row => row.practice.id === practice.id)?.duplicateEmails.length && <p role="alert" className="text-sm font-medium text-destructive">Duplicate practice email — also used by {followUps.find(row => row.practice.id === practice.id)!.duplicateEmails.join(", ")}. Confirm with the owners.</p>}
          </div>
          <div className="flex items-center gap-2">
            {statusBadge(practice.status)}
            <Button size="sm" variant="outline" onClick={() => setSelected(practice)}>
              <Eye className="h-3.5 w-3.5 mr-1" /> View
            </Button>
            {practice.status === "pending_admin_approval" && (
              <>
                <Button size="sm" onClick={() => handleApprove(practice)} disabled={processing === practice.id || !isValidHpcsaNumber(practice.owner_hpcsa_number)} title={!isValidHpcsaNumber(practice.owner_hpcsa_number) ? HPCSA_FORMAT_MESSAGE : "Approve practice"}>
                  {processing === practice.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5 mr-1" />}
                  Approve
                </Button>
                <Button size="sm" variant="destructive" onClick={() => openReject(practice)} disabled={processing === practice.id}>
                  <X className="h-3.5 w-3.5 mr-1" /> Reject
                </Button>
              </>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div>
            <span className="text-muted-foreground block text-xs uppercase tracking-wide">Practice / BHF Number</span>
            {practice.practice_number}{practice.bhf_number ? ` — BHF ${practice.bhf_number}` : ""}
          </div>
          <div>
            <span className="text-muted-foreground block text-xs uppercase tracking-wide">Owner / HPCSA</span>
            {formatDoctorName(undefined, practice.owner_doctor_name)} — {practice.owner_hpcsa_number || "—"}
            {!isValidHpcsaNumber(practice.owner_hpcsa_number) && (
              <p className="mt-1 text-xs font-medium text-destructive">Invalid HPCSA format. {HPCSA_FORMAT_MESSAGE}</p>
            )}
          </div>
          <div>
            <span className="text-muted-foreground block text-xs uppercase tracking-wide">Payout</span>
            {practice.is_payout_verified ? (
              <Badge variant="outline" className="gap-1 text-green-600 border-green-200"><Check className="h-3 w-3" /> Verified</Badge>
            ) : (
              <Badge variant="outline" className="gap-1"><Landmark className="h-3 w-3" /> Not verified</Badge>
            )}
          </div>
          <div>
            <span className="text-muted-foreground block text-xs uppercase tracking-wide">Bank</span>
            {practice.bank_name || "—"}
          </div>
        </div>
        {practice.status === "rejected" && practice.rejection_reason && (
          <div className="mt-3 text-sm text-destructive bg-destructive/10 rounded-md p-2">
            <strong>Rejection reason:</strong> {practice.rejection_reason}
          </div>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-semibold">Practice Approvals</h2>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Badge variant="outline">{pending.length} pending</Badge>
          <Badge className="bg-green-600 text-white border-0">{approved.length} approved</Badge>
          <Badge variant="destructive">{rejected.length} rejected</Badge>
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-lg">Owner record mismatches — admin follow-up</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="text-muted-foreground">Compare practice details with the owner’s doctor record. A separate practice bank account may be intentional; review before correcting. No saved details are changed automatically.</p>
          {ownersLoading ? <p>Loading owner records…</p> : ownersError ? <p role="alert" className="text-destructive">Unable to compare owner records. Please reload and try again.</p> : !differences.length ? <p>No owner HPCSA or bank mismatches found.</p> : differences.map(row => <div key={row.practice.id} className="space-y-2 rounded-md border border-border p-3">
            <div className="flex items-center justify-between gap-3"><p className="font-semibold">{row.practice.practice_name}</p><Button variant="outline" size="sm" onClick={() => setSelected(row.practice)}>Review practice</Button></div>
            {!row.doctor && <p className="text-destructive">Owner doctor record not available for comparison.</p>}
            {row.hpcsaMismatch && <p className="text-destructive">HPCSA mismatch — practice: {row.practice.owner_hpcsa_number || "Missing"}; owner doctor: {row.doctor?.license_number || "Missing"}.</p>}
            {row.bankMismatch && <p>Bank details differ — practice: {row.practice.bank_name || "Missing"}, {maskedAccount(row.practice.account_number)}; owner doctor: {row.doctor?.bank_name || "Missing"}, {maskedAccount(row.doctor?.account_number || null)}.</p>}
          </div>)}
        </CardContent>
      </Card>

      {pending.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Pending Approval</h3>
          <div>{pending.map(renderPracticeCard)}</div>
        </section>
      )}

      {approved.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Approved</h3>
          <div>{approved.map(renderPracticeCard)}</div>
        </section>
      )}

      {rejected.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">Rejected</h3>
          <div>{rejected.map(renderPracticeCard)}</div>
        </section>
      )}

      {practices.length === 0 && (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            No practices have been registered yet.
          </CardContent>
        </Card>
      )}

      <Dialog open={!!selected && !showRejectDialog} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" />
              {selected?.practice_name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-muted-foreground text-xs uppercase">Practice Number</Label>
                <p>{selected?.practice_number}</p>
              </div>
              <div>
                <Label className="text-muted-foreground text-xs uppercase">Status</Label>
                <div className="mt-1">{selected && statusBadge(selected.status)}</div>
              </div>
              <div>
                <Label className="text-muted-foreground text-xs uppercase">BHF Number</Label>
                <p>{selected?.bhf_number || "—"}</p>
              </div>
              <div>
                <Label className="text-muted-foreground text-xs uppercase">Owner</Label>
                <p>{formatDoctorName(undefined, selected?.owner_doctor_name)}</p>
              </div>
              <div>
                <Label className="text-muted-foreground text-xs uppercase">HPCSA Number</Label>
                <p>{selected?.owner_hpcsa_number || "—"}</p>
                {selected && !isValidHpcsaNumber(selected.owner_hpcsa_number) && (
                  <p className="mt-1 text-xs font-medium text-destructive">Invalid HPCSA format. {HPCSA_FORMAT_MESSAGE}</p>
                )}
              </div>
              <div>
                <Label className="text-muted-foreground text-xs uppercase">Email</Label>
                <p>{selected?.email}</p>
              </div>
              <div>
                <Label className="text-muted-foreground text-xs uppercase">Phone</Label>
                <p>{selected?.phone || "—"}</p>
              </div>
            </div>
            <div>
              <Label className="text-muted-foreground text-xs uppercase">Address</Label>
              <p>{selected?.address || "—"}</p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-muted-foreground text-xs uppercase">Bank Name</Label>
                <BankSelect value={bank.bank_name} onChange={name => setBank({ ...bank, bank_name: name })} />
              </div>
              <div>
                <Label className="text-muted-foreground text-xs uppercase">Account Name</Label>
                <Input
                  className="h-8 text-sm"
                  placeholder="Account holder name"
                  value={bank.account_name}
                  onChange={(e) => setBank({ ...bank, account_name: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-muted-foreground text-xs uppercase">Account Number</Label>
                <Input
                  className="h-8 text-sm"
                  placeholder="Account number"
                  value={bank.account_number}
                  onChange={(e) => setBank({ ...bank, account_number: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-muted-foreground text-xs uppercase">Paystack Subaccount</Label>
                <p className="font-mono text-xs">{selected?.paystack_subaccount_code || "—"}</p>
              </div>
            </div>
            {selected && (selected.photo_urls?.length ?? 0) > 0 && (
              <div>
                <Label className="text-muted-foreground text-xs uppercase">Verification Photos</Label>
                {photoUrls.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {photoUrls.map((url) => (
                      <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                        <img src={url} alt="Practice verification" className="h-20 w-20 rounded-md border object-cover hover:opacity-80 transition-opacity" />
                      </a>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-muted-foreground flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" /> Loading photos…</p>
                )}
              </div>
            )}
            {selected?.status === "approved" && !selected?.is_payout_verified && (
              <div className="rounded-md border p-3 space-y-2">
                <p className="font-medium">{selected?.paystack_subaccount_code ? "Payout account needs attention" : "Payout account not created yet"}</p>
                <p className="text-muted-foreground text-xs">
                  The bank code is matched automatically from the bank name. If matching fails, paste the Paystack bank code below and retry.
                </p>
                <div className="flex items-center gap-2">
                  <Input
                    placeholder="Bank code (optional)"
                    value={bankCode}
                    onChange={(e) => setBankCode(e.target.value)}
                    className="h-8 text-sm max-w-[180px]"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={creatingSubaccount}
                    onClick={() => selected && createSubaccount(selected, bankCode || undefined)}
                  >
                    {creatingSubaccount ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Landmark className="h-3.5 w-3.5 mr-1" />}
                    {selected?.paystack_subaccount_code ? "Retry / update payout account" : "Create payout account"}
                  </Button>
                </div>
              </div>
            )}
            {selected?.rejection_reason && (
              <div className="text-destructive bg-destructive/10 rounded-md p-3">
                <strong>Rejection reason:</strong> {selected.rejection_reason}
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            {selected?.status === "pending_admin_approval" && (
              <>
                <Button variant="outline" onClick={() => openReject(selected)} disabled={processing === selected?.id}>
                  Reject
                </Button>
                <Button onClick={() => handleApprove(selected)} disabled={processing === selected?.id || !isValidHpcsaNumber(selected.owner_hpcsa_number)} title={!isValidHpcsaNumber(selected.owner_hpcsa_number) ? HPCSA_FORMAT_MESSAGE : "Approve practice"}>
                  {processing === selected?.id ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Check className="h-4 w-4 mr-1" />}
                  Approve Practice
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showRejectDialog} onOpenChange={setShowRejectDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Practice</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              You are rejecting <strong>{selected?.practice_name}</strong>. The owner will see this reason.
            </p>
            <Textarea
              placeholder="Reason for rejection..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={4}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRejectDialog(false)}>Cancel</Button>
            <Button variant="destructive" onClick={handleReject} disabled={processing === selected?.id}>
              {processing === selected?.id ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
              Confirm Rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminPractices;

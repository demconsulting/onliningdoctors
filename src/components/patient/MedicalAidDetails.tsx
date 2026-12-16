import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Save, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  MEDICAL_AID_CONSENT_TEXT, sameSchemeForm, consentTimestamp, emptyMedicalAidForm, validateMedicalAidForm, type MedicalAidForm,
} from "@/lib/medicalAid";

const db = supabase as any;

const STATUS_TONE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  unverified: "secondary", verified: "default", failed: "destructive", expired: "outline",
};

const toForm = (row: any): MedicalAidForm => row ? {
  scheme_name: row.scheme_name || "", plan: row.plan || "", membership_number: row.membership_number || "",
  dependent_code: row.dependent_code || "", is_main_member: row.is_main_member ?? true,
  main_member_name: row.main_member_name || "", main_member_id_number: row.main_member_id_number || "",
  main_member_dob: row.main_member_dob || "", consent_to_share_with_scheme: !!row.consent_to_share_with_scheme,
} : emptyMedicalAidForm();

export const MedicalAidFields = ({ form, setForm, schemes, idPrefix, sameScheme = false }: {
  form: MedicalAidForm; setForm: (f: MedicalAidForm) => void; schemes: string[]; idPrefix: string; sameScheme?: boolean;
}) => {
  const set = (patch: Partial<MedicalAidForm>) => setForm({ ...form, ...patch });
  const options = form.scheme_name && !schemes.includes(form.scheme_name) ? [form.scheme_name, ...schemes] : schemes;
  return (
    <div className="space-y-3">
      {sameScheme ? (
        <>
          <div className="rounded-md bg-muted p-3 text-sm">
            <p className="font-medium">{form.scheme_name}{form.plan ? ` · ${form.plan}` : ""}</p>
            <p className="text-muted-foreground">Membership number: {form.membership_number}</p>
          </div>
          <div><Label htmlFor={`${idPrefix}-code`}>Dependant code *</Label><Input id={`${idPrefix}-code`} value={form.dependent_code} maxLength={20} onChange={(e) => set({ dependent_code: e.target.value })} /></div>
        </>
      ) : (<>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${idPrefix}-scheme`}>Medical scheme *</Label>
          <Select value={form.scheme_name} onValueChange={(v) => set({ scheme_name: v })}>
            <SelectTrigger id={`${idPrefix}-scheme`}><SelectValue placeholder="Select scheme" /></SelectTrigger>
            <SelectContent>{options.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label htmlFor={`${idPrefix}-plan`}>Plan</Label><Input id={`${idPrefix}-plan`} value={form.plan} maxLength={80} onChange={(e) => set({ plan: e.target.value })} /></div>
        <div><Label htmlFor={`${idPrefix}-membership_number`}>Membership number *</Label><Input id={`${idPrefix}-membership_number`} value={form.membership_number} maxLength={40} onChange={(e) => set({ membership_number: e.target.value })} /></div>
        <div><Label htmlFor={`${idPrefix}-dependent_code`}>Dependant code</Label><Input id={`${idPrefix}-dependent_code`} value={form.dependent_code} maxLength={20} onChange={(e) => set({ dependent_code: e.target.value })} /></div>
      </div>
      <div className="flex items-center gap-2">
        <Switch id={`${idPrefix}-main`} checked={form.is_main_member} onCheckedChange={(v) => set({ is_main_member: v })} />
        <Label htmlFor={`${idPrefix}-main`}>This person is the main member</Label>
      </div>
      {!form.is_main_member && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div><Label htmlFor={`${idPrefix}-main_member_name`}>Main member name *</Label><Input id={`${idPrefix}-main_member_name`} value={form.main_member_name} maxLength={120} onChange={(e) => set({ main_member_name: e.target.value })} /></div>
          <div><Label htmlFor={`${idPrefix}-main_member_id_number`}>Main member ID number *</Label><Input id={`${idPrefix}-main_member_id_number`} value={form.main_member_id_number} maxLength={20} onChange={(e) => set({ main_member_id_number: e.target.value })} /></div>
          <div><Label htmlFor={`${idPrefix}-main_member_dob`}>Main member date of birth *</Label><Input id={`${idPrefix}-main_member_dob`} type="date" value={form.main_member_dob} onChange={(e) => set({ main_member_dob: e.target.value })} /></div>
        </div>
      )}
      </>)}
      <div className="flex items-start gap-2 rounded-md border border-border p-3">
        <Checkbox id={`${idPrefix}-consent`} checked={form.consent_to_share_with_scheme}
          onCheckedChange={(v) => set({ consent_to_share_with_scheme: v === true })} />
        <Label htmlFor={`${idPrefix}-consent`} className="text-sm font-normal leading-snug">{MEDICAL_AID_CONSENT_TEXT} *</Label>
      </div>
    </div>
  );
};

export const useMedicalSchemes = () => {
  const [schemes, setSchemes] = useState<string[]>([]);
  useEffect(() => {
    db.from("medical_schemes").select("name").eq("is_active", true).order("name")
      .then(({ data }: any) => setSchemes((data || []).map((s: any) => s.name)));
  }, []);
  return schemes;
};

/** Upsert the saved row for the patient (dependentId null) or a dependant. */
export async function saveMedicalAid(patientId: string, dependentId: string | null, form: MedicalAidForm, existing: any, sameScheme = existing?.same_as_main_member ?? false) {
  const payload = {
    patient_id: patientId, dependent_id: dependentId, same_as_main_member: sameScheme,
    scheme_name: form.scheme_name.trim(), plan: form.plan.trim() || null,
    membership_number: form.membership_number.trim(), dependent_code: form.dependent_code.trim() || null,
    is_main_member: form.is_main_member,
    main_member_name: form.is_main_member ? null : form.main_member_name.trim(),
    main_member_id_number: form.is_main_member ? null : form.main_member_id_number.trim(),
    main_member_dob: form.is_main_member ? null : form.main_member_dob || null,
    consent_to_share_with_scheme: form.consent_to_share_with_scheme,
    consent_given_at: consentTimestamp(form.consent_to_share_with_scheme, existing?.consent_given_at),
  };
  return existing?.id
    ? db.from("patient_medical_aid").update(payload).eq("id", existing.id).select().single()
    : db.from("patient_medical_aid").insert(payload).select().single();
}

export const MedicalAidSection = ({ title, patientId, dependentId, row, schemes, onSaved, mainRow, member = { full_name: "", id_number: "", date_of_birth: "" } }: any) => {
  const { toast } = useToast();
  const [form, setForm] = useState<MedicalAidForm>(toForm(row));
  const [saving, setSaving] = useState(false);
  const [sameScheme, setSameScheme] = useState<boolean>(() => !!dependentId && !!mainRow && (row ? !!row.same_as_main_member : true));
  const [ownForm, setOwnForm] = useState<MedicalAidForm>(toForm(row));
  useEffect(() => { setForm(toForm(row)); setOwnForm(toForm(row)); }, [row]);
  const copying = sameScheme && !!mainRow;
  const effectiveForm = copying ? sameSchemeForm(mainRow, member, form.dependent_code, form.consent_to_share_with_scheme) : form;
  const toggleScheme = (checked: boolean) => {
    if (checked) setOwnForm(form);
    else setForm({ ...ownForm, dependent_code: form.dependent_code, consent_to_share_with_scheme: form.consent_to_share_with_scheme });
    setSameScheme(checked);
  };

  const save = async () => {
    const err = validateMedicalAidForm(effectiveForm, copying);
    if (err) { toast({ variant: "destructive", title: err }); return; }
    setSaving(true);
    const { error } = await saveMedicalAid(patientId, dependentId, effectiveForm, row, copying);
    setSaving(false);
    if (error) { toast({ variant: "destructive", title: "Could not save", description: error.message }); return; }
    toast({ title: "Medical aid details saved" });
    onSaved();
  };
  const remove = async () => {
    if (!row?.id) return;
    const { error } = await db.from("patient_medical_aid").delete().eq("id", row.id);
    if (error) { toast({ variant: "destructive", title: "Could not remove", description: error.message }); return; }
    onSaved();
  };
  const status = row?.verification_status || "unverified";

  return (
    <Card data-testid={`medical-aid-${dependentId || "self"}`}>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-lg">{title}</CardTitle>
          {row && <Badge variant={STATUS_TONE[status]} className="capitalize">{status}</Badge>}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {dependentId && (
          <div className="flex items-center gap-2">
            <Checkbox id={`${dependentId}-same-scheme`} checked={copying} disabled={!mainRow} onCheckedChange={(v) => toggleScheme(v === true)} />
            <Label htmlFor={`${dependentId}-same-scheme`}>Same scheme as main member</Label>
          </div>
        )}
        {dependentId && !mainRow && <p className="text-sm text-muted-foreground">Save your medical aid first to use the same scheme.</p>}
        <MedicalAidFields form={effectiveForm} setForm={(next) => setForm(next)} schemes={schemes} idPrefix={dependentId || "self"} sameScheme={copying} />
        <div className="flex gap-2">
          <Button onClick={save} disabled={saving} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
          </Button>
          {row && <Button variant="ghost" onClick={remove} className="gap-2"><Trash2 className="h-4 w-4" /> Remove</Button>}
        </div>
      </CardContent>
    </Card>
  );
};

const MedicalAidDetails = ({ user }: { user: User }) => {
  const schemes = useMedicalSchemes();
  const [rows, setRows] = useState<any[]>([]);
  const [dependents, setDependents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [member, setMember] = useState<any>({ full_name: "", id_number: "", date_of_birth: "" });

  const load = async () => {
    const [{ data: r }, { data: d }, { data: profile }, { data: identity }] = await Promise.all([
      db.from("patient_medical_aid").select("*").eq("patient_id", user.id),
      supabase.from("dependents").select("id, full_name, relationship").eq("guardian_id", user.id).order("full_name"),
      supabase.from("profiles").select("full_name, date_of_birth").eq("id", user.id).maybeSingle(),
      supabase.rpc("get_my_identity"),
    ]);
    setRows(r || []); setDependents(d || []); setMember({ ...profile, id_number: identity?.[0]?.id_number || "" }); setLoading(false);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [user.id]);

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-4">
      <CardDescription>
        Save your medical aid details once so they're ready when you book a medical aid consultation. Details stay unverified until checked with your scheme.
      </CardDescription>
      <MedicalAidSection title="My medical aid" patientId={user.id} dependentId={null}
        row={rows.find((r) => !r.dependent_id)} schemes={schemes} onSaved={load} />
      {dependents.map((d) => (
        <MedicalAidSection key={d.id} title={`${d.full_name} (${d.relationship})`} patientId={user.id} dependentId={d.id}
          row={rows.find((r) => r.dependent_id === d.id)} mainRow={rows.find((r) => !r.dependent_id)} member={member} schemes={schemes} onSaved={load} />
      ))}
    </div>
  );
};

export default MedicalAidDetails;

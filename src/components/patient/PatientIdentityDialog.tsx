import { useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Clock, FileUp, Loader2, ShieldCheck, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { countryCodeToName } from "@/data/countryMappings";
import { uploadFile } from "@/lib/fileUpload";
import {
  canSubmitIdentity,
  normalizeIdentityCountry,
  normalizeIdentityDetails,
  validateIdentityDetails,
  type IdentityStatus,
  type IdentityType,
} from "@/lib/patientIdentity";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import FilePreview from "@/components/shared/FilePreview";
import { useToast } from "@/hooks/use-toast";

interface PatientIdentityDialogProps {
  user: User;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmitted: () => void;
}

const countries = Object.entries(countryCodeToName)
  .sort(([a], [b]) => a === "ZA" ? -1 : b === "ZA" ? 1 : a.localeCompare(b));

const PatientIdentityDialog = ({ user, open, onOpenChange, onSubmitted }: PatientIdentityDialogProps) => {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<IdentityStatus>("not_uploaded");
  const [idType, setIdType] = useState<IdentityType>("national_id");
  const [countryCode, setCountryCode] = useState("ZA");
  const [idNumber, setIdNumber] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setFile(null);

    Promise.all([
      supabase.rpc("get_my_identity"),
      supabase.rpc("get_patient_id_verification_status", { _user: user.id }),
    ]).then(([identityResult, statusResult]) => {
      if (cancelled) return;
      const identity = Array.isArray(identityResult.data) ? identityResult.data[0] : identityResult.data;
      if (identity?.id_type === "national_id" || identity?.id_type === "passport") setIdType(identity.id_type);
      setCountryCode(normalizeIdentityCountry(identity?.id_country_code) || "ZA");
      setIdNumber("");
      setStatus((statusResult.data as IdentityStatus) || "not_uploaded");
      setLoading(false);
    });

    return () => { cancelled = true; };
  }, [open, user.id]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (!canSubmitIdentity(status)) return;

    const details = normalizeIdentityDetails({ idType, countryCode, idNumber });
    const validationError = validateIdentityDetails(details);
    if (validationError) {
      setError(validationError);
      return;
    }
    if (!file) {
      setError("Upload your ID or passport document.");
      return;
    }

    setSubmitting(true);
    let uploadedPath = "";
    try {
      const safeName = file.name.replace(/[^\w.\-]/g, "_");
      const uploaded = await uploadFile({
        bucket: "patient-documents",
        path: `${user.id}/identity/${Date.now()}_${safeName}`,
        file,
        profile: "doctor_id",
      });
      uploadedPath = uploaded.path;

      const { data: submission, error: requestError } = await supabase.functions.invoke("privacy-data", {
        body: { action: "submit_identity",
          identity: { id_type: details.idType, id_country_code: details.countryCode, id_number: details.idNumber },
          file_name: uploaded.fileName, file_path: uploaded.path, mime_type: uploaded.mimeType, file_size: uploaded.size,
        },
      });
      const submissionError = requestError || (submission?.error ? new Error(submission.error) : null);

      if (submissionError) {
        await supabase.storage.from("patient-documents").remove([uploaded.path]);
        throw submissionError;
      }

      setStatus("pending");
      setFile(null);
      onSubmitted();
      onOpenChange(false);
      toast({
        title: "Identity submitted",
        description: "Your ID is under review. We’ll notify you when verification is complete.",
      });
    } catch (submissionError: any) {
      setError(submissionError?.message || "Your identity could not be submitted. Please try again.");
    } finally {
      setSubmitting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !submitting && onOpenChange(nextOpen)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            <ShieldCheck className="h-5 w-5 text-primary" /> Verify your identity
          </DialogTitle>
          <DialogDescription>
            Enter your ID details and upload a clear photo or PDF. Your document is stored privately and reviewed by an administrator.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-10" role="status" aria-label="Loading identity details">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        ) : !canSubmitIdentity(status) ? (
          <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/30 p-4">
            {status === "pending" ? <Clock className="mt-0.5 h-5 w-5 text-primary" /> : <ShieldCheck className="mt-0.5 h-5 w-5 text-primary" />}
            <div>
              <p className="font-medium text-foreground">{status === "pending" ? "Under review" : "Identity verified"}</p>
              <p className="text-sm text-muted-foreground">
                {status === "pending"
                  ? "Your ID has been submitted. You don’t need to upload it again."
                  : "Your identity verification is complete."}
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="identity-type">ID type</Label>
                <Select value={idType} onValueChange={(value) => setIdType(value as IdentityType)}>
                  <SelectTrigger id="identity-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="national_id">National ID</SelectItem>
                    <SelectItem value="passport">Passport</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="identity-country">Issuing country</Label>
                <Select value={countryCode} onValueChange={setCountryCode}>
                  <SelectTrigger id="identity-country"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {countries.map(([code, name]) => (
                      <SelectItem key={code} value={code}>{name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="identity-number">ID or passport number</Label>
              <Input
                id="identity-number"
                value={idNumber}
                onChange={(event) => setIdNumber(event.target.value)}
                maxLength={64}
                autoComplete="off"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="identity-document">ID document upload</Label>
              <Input
                ref={fileRef}
                id="identity-document"
                type="file"
                className="hidden"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(event) => {
                  setFile(event.target.files?.[0] || null);
                  setError("");
                }}
              />
              {file ? (
                <FilePreview file={file} onClear={() => setFile(null)} />
              ) : (
                <Button type="button" variant="outline" className="w-full gap-2 border-dashed py-8" onClick={() => fileRef.current?.click()}>
                  <FileUp className="h-5 w-5" /> Choose ID document
                </Button>
              )}
              <p className="text-xs text-muted-foreground">PDF, JPG or PNG. Maximum 5MB.</p>
            </div>

            {status === "rejected" && (
              <p className="text-sm text-destructive">Your previous submission was rejected. Check the document and submit it again.</p>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>Cancel</Button>
              <Button type="submit" className="gap-2" disabled={submitting}>
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {submitting ? "Submitting…" : "Submit for review"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default PatientIdentityDialog;

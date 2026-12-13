import { formatAppTime } from "@/lib/datetime";
import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FileText, Upload, Trash2, Loader2, Download, Tag } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { User } from "@supabase/supabase-js";
import { uploadFile, UPLOAD_PROFILES } from "@/lib/fileUpload";
import FilePreview from "@/components/shared/FilePreview";
import {
  MEDICAL_DOCUMENT_TYPES,
  medicalDocumentsOnly,
  patientDocumentTypeLabel,
} from "@/lib/patientDocuments";

interface DocumentUploadProps {
  user: User;
}

const DocumentUpload = ({ user }: DocumentUploadProps) => {
  const [documents, setDocuments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [selectedType, setSelectedType] = useState(MEDICAL_DOCUMENT_TYPES[0].value);
  const [pending, setPending] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const selectedConfig = MEDICAL_DOCUMENT_TYPES.find((type) => type.value === selectedType) ?? MEDICAL_DOCUMENT_TYPES[0];
  const profileCfg = UPLOAD_PROFILES[selectedConfig.profile];

  const fetchDocs = async () => {
    const { data } = await supabase
      .from("patient_documents")
      .select("*")
      .eq("patient_id", user.id)
      .order("created_at", { ascending: false });
    if (data) setDocuments(medicalDocumentsOnly(data));
    setLoading(false);
  };

  useEffect(() => { fetchDocs(); }, [user.id]);

  const handleFilePick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) setPending(file);
  };

  const handleConfirmUpload = async () => {
    if (!pending) return;
    setUploading(true);
    try {
      const safeName = pending.name.replace(/[^\w.\-]/g, "_");
      const { path, size, mimeType, fileName } = await uploadFile({
        bucket: "patient-documents",
        path: `${user.id}/${Date.now()}_${safeName}`,
        file: pending,
        profile: selectedConfig.profile,
        onOptimizing: () => toast({ title: "Optimising image before upload..." }),
      });

      const { error: dbError } = await supabase.from("patient_documents").insert({
        patient_id: user.id,
        file_name: fileName,
        file_path: path,
        mime_type: mimeType,
        file_size: size,
        document_type: selectedType,
      });

      if (dbError) {
        await supabase.storage.from("patient-documents").remove([path]);
        toast({ variant: "destructive", title: "Error saving record", description: dbError.message });
      } else {
        toast({ title: "Medical document uploaded" });
        setPending(null);
        fetchDocs();
      }
    } catch (error: any) {
      toast({ variant: "destructive", title: "Upload failed", description: error.message });
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  const handleDownload = async (document: any) => {
    const { data, error } = await supabase.storage
      .from("patient-documents")
      .createSignedUrl(document.file_path, 60);

    if (error || !data?.signedUrl) {
      toast({ variant: "destructive", title: "Error", description: "Could not generate download link" });
      return;
    }
    window.open(data.signedUrl, "_blank");
  };

  const handleDelete = async (document: any) => {
    await supabase.storage.from("patient-documents").remove([document.file_path]);
    const { error } = await supabase.from("patient_documents").delete().eq("id", document.id);
    if (error) {
      toast({ variant: "destructive", title: "Error", description: error.message });
    } else {
      toast({ title: "Document deleted" });
      fetchDocs();
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const acceptAttr = profileCfg.extensions.map((extension) => "." + extension).join(",");

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2 font-display">
            <FileText className="h-5 w-5 text-primary" /> Medical Documents
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">Keep lab results, referrals, imaging and prescriptions together.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={selectedType} onValueChange={(value) => { setSelectedType(value); setPending(null); }}>
            <SelectTrigger className="w-[190px]" aria-label="Medical document type">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              {MEDICAL_DOCUMENT_TYPES.map((type) => (
                <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input ref={fileRef} type="file" className="hidden" accept={acceptAttr} onChange={handleFilePick} />
          <Button size="sm" variant="outline" className="gap-2" onClick={() => fileRef.current?.click()} disabled={uploading}>
            <Upload className="h-4 w-4" /> Choose
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-xs text-muted-foreground">
          Allowed: {profileCfg.extensions.join(", ").toUpperCase()} · Max {(profileCfg.maxBytes / 1024 / 1024).toFixed(0)}MB
        </p>

        {pending && (
          <div className="mb-4 space-y-2">
            <FilePreview file={pending} onClear={() => setPending(null)} />
            <Button size="sm" className="gap-2" onClick={handleConfirmUpload} disabled={uploading}>
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Upload Medical Document
            </Button>
          </div>
        )}

        {documents.length === 0 ? (
          <div className="py-10 text-center text-muted-foreground">
            <FileText className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
            <p>No medical documents uploaded</p>
            <p className="text-sm">Choose a document type above to add your first medical file.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {documents.map((document) => (
              <div key={document.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3">
                <div className="flex items-center gap-3 overflow-hidden">
                  <FileText className="h-5 w-5 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-foreground">{document.file_name}</p>
                      {document.document_type && document.document_type !== "other" && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                          <Tag className="h-3 w-3" />
                          {patientDocumentTypeLabel(document.document_type)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatSize(document.file_size || 0)} · {formatAppTime(new Date(document.created_at), "MMM d, yyyy")}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleDownload(document)} aria-label={`Download ${document.file_name}`}>
                    <Download className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleDelete(document)} aria-label={`Delete ${document.file_name}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default DocumentUpload;

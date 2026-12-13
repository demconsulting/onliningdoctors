import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ShieldCheck, ShieldAlert, Clock, XCircle, Loader2 } from "lucide-react";
import type { User } from "@supabase/supabase-js";
import type { IdentityStatus } from "@/lib/patientIdentity";

interface Props {
  user: User;
  onVerifyIdentity: () => void;
  refreshKey?: number;
}

const IdentityVerificationCard = ({ user, onVerifyIdentity, refreshKey = 0 }: Props) => {
  const [status, setStatus] = useState<IdentityStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus(null);
    (async () => {
      const { data } = await supabase.rpc("get_patient_id_verification_status", { _user: user.id });
      if (!cancelled) setStatus((data as IdentityStatus) || "not_uploaded");
    })();
    return () => { cancelled = true; };
  }, [user.id, refreshKey]);

  if (status === null) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Checking identity verification…
        </CardContent>
      </Card>
    );
  }

  const cfg: Record<IdentityStatus, { icon: typeof ShieldCheck; label: string; tone: string; help: string; cta?: string }> = {
    verified: {
      icon: ShieldCheck,
      label: "Verified",
      tone: "text-primary bg-primary/10",
      help: "Your identity has been verified.",
    },
    pending: {
      icon: Clock,
      label: "Under review",
      tone: "text-primary bg-primary/10",
      help: "Your ID has been submitted. You don’t need to upload it again.",
    },
    rejected: {
      icon: XCircle,
      label: "Action needed",
      tone: "text-destructive bg-destructive/10",
      help: "Your previous ID was rejected. Submit a clearer ID or passport.",
      cta: "Submit again",
    },
    not_uploaded: {
      icon: ShieldAlert,
      label: "Required",
      tone: "text-destructive bg-destructive/10",
      help: "Verify your identity to book consultations and receive prescriptions.",
      cta: "Verify your identity",
    },
  };
  const current = cfg[status];
  const Icon = current.icon;

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${current.tone}`}>
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold text-foreground">Identity verification</p>
            <p className="text-xs text-muted-foreground">
              Status: <span className="font-medium text-foreground">{current.label}</span> — {current.help}
            </p>
          </div>
        </div>
        {current.cta && (
          <Button size="sm" onClick={onVerifyIdentity}>{current.cta}</Button>
        )}
      </CardContent>
    </Card>
  );
};

export default IdentityVerificationCard;

import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { CreditCard, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

type Method = "both" | "medical_aid_only" | "card_only";

const AcceptedPaymentMethodsCard = ({ userId }: { userId: string }) => {
  const { toast } = useToast();
  const [method, setMethod] = useState<Method | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from("doctors").select("accepted_payment_method").eq("profile_id", userId).maybeSingle()
      .then(({ data }) => setMethod(((data as any)?.accepted_payment_method as Method) || "both"));
  }, [userId]);

  const save = async (value: Method) => {
    const previous = method;
    setMethod(value);
    setSaving(true);
    const { error } = await supabase.from("doctors").update({ accepted_payment_method: value } as any).eq("profile_id", userId);
    setSaving(false);
    if (error) {
      setMethod(previous);
      toast({ variant: "destructive", title: "Could not save", description: error.message });
    } else toast({ title: "Accepted payment methods saved" });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 font-display"><CreditCard className="h-5 w-5 text-primary" /> Accepted payment methods</CardTitle>
        <CardDescription>Patients only see the payment options you accept. Medical aid is offered once you have at least one active scheme below.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <Label htmlFor="accepted-payment-methods">How patients may pay you</Label>
        <div className="flex items-center gap-3">
          <Select value={method ?? undefined} onValueChange={(v) => save(v as Method)} disabled={method === null || saving}>
            <SelectTrigger id="accepted-payment-methods" className="max-w-md"><SelectValue placeholder="Loading…" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="both">Both — Medical Aid &amp; Card Payments</SelectItem>
              <SelectItem value="medical_aid_only">Medical Aid only</SelectItem>
              <SelectItem value="card_only">Card Payments only</SelectItem>
            </SelectContent>
          </Select>
          {saving && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
        </div>
      </CardContent>
    </Card>
  );
};

export default AcceptedPaymentMethodsCard;

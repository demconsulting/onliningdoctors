import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

const AcceptingBookingsCard = ({ userId }: { userId: string }) => {
  const { toast } = useToast();
  const [accepting, setAccepting] = useState<boolean | null>(null);

  useEffect(() => {
    supabase.from("doctors").select("is_available").eq("profile_id", userId).maybeSingle()
      .then(({ data }) => setAccepting(!!(data as any)?.is_available));
  }, [userId]);

  const toggle = async (value: boolean) => {
    setAccepting(value);
    const { error } = await supabase.from("doctors").update({ is_available: value } as any).eq("profile_id", userId);
    if (error) {
      setAccepting(!value);
      toast({ variant: "destructive", title: "Could not update", description: error.message });
    } else {
      toast({ title: value ? "Accepting bookings" : "Not accepting bookings", description: value ? "Patients can book the times below." : "Patients cannot book you until you switch this back on." });
    }
  };

  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-4 p-5">
        <div>
          <Label htmlFor="accepting-bookings" className="font-display text-base font-semibold">Accepting bookings</Label>
          <p className="text-sm text-muted-foreground">Switch off to pause new bookings without changing your weekly hours.</p>
        </div>
        <Switch id="accepting-bookings" checked={!!accepting} disabled={accepting === null} onCheckedChange={toggle} />
      </CardContent>
    </Card>
  );
};

export default AcceptingBookingsCard;

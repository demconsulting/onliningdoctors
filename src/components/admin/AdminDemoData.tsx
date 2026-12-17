import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { loadDemoRecords, type DemoRecords } from "@/lib/demoRecords";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FlaskConical, Loader2, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const AdminDemoData = () => {
  const [demo, setDemo] = useState<DemoRecords | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const { toast } = useToast();

  const load = useCallback(async () => {
    try {
      setDemo(await loadDemoRecords());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load demo records");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const clear = async () => {
    setClearing(true);
    const { data, error: clearError } = await (supabase.rpc as any)("admin_clear_demo_transactions");
    setClearing(false);
    setConfirmOpen(false);
    if (clearError) {
      toast({ variant: "destructive", title: "Nothing was deleted", description: clearError.message });
      return;
    }
    const removed = (data ?? {}) as Record<string, number>;
    toast({
      title: "Demo transactions cleared",
      description: `${removed.appointments ?? 0} appointments, ${removed.payments ?? 0} payments and ${removed.notifications ?? 0} notifications deleted.`,
    });
    load();
  };

  if (error) return <p className="py-10 text-center text-sm text-destructive">{error}</p>;
  if (!demo) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  const { counts } = demo;
  const nothingToClear = counts.appointments + counts.payments + counts.notifications === 0;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 font-display">
            <FlaskConical className="h-5 w-5 text-primary" /> Demo Data
          </CardTitle>
          <CardDescription>
            Demo and test records are hidden from the public directory and left out of financial reports, payouts,
            fee history, recruitment and referral statistics. They never get a Paystack payout account or a real payout.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: "Demo appointments", value: counts.appointments },
              { label: "Demo payments", value: counts.payments },
              { label: "Demo notifications", value: counts.notifications },
            ].map((tile) => (
              <div key={tile.label} className="rounded-lg border border-border p-4">
                <p className="text-2xl font-semibold text-foreground">{tile.value}</p>
                <p className="text-sm text-muted-foreground">{tile.label}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Clearing deletes demo appointments, payments and notifications. Demo users and practices are kept.
            </p>
            <Button variant="destructive" className="gap-2" disabled={nothingToClear} onClick={() => setConfirmOpen(true)}>
              <Trash2 className="h-4 w-4" /> Clear demo transactions
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="font-display text-base">Demo practices ({demo.practices.length})</CardTitle></CardHeader>
        <CardContent>
          {demo.practices.length === 0 ? <p className="text-sm text-muted-foreground">No practices are marked as demo.</p> : (
            <ul className="divide-y divide-border">
              {demo.practices.map((practice) => (
                <li key={practice.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="text-foreground">{practice.name || "Unnamed practice"}</span>
                  <Badge variant="outline" className="border-blue-600 text-blue-600">DEMO</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="font-display text-base">Demo and test users ({demo.users.length})</CardTitle></CardHeader>
        <CardContent>
          {demo.users.length === 0 ? <p className="text-sm text-muted-foreground">No users are marked as demo or test.</p> : (
            <ul className="divide-y divide-border">
              {demo.users.map((user) => (
                <li key={user.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="text-foreground">
                    {user.full_name || "Unnamed"} <span className="text-muted-foreground">· {user.email || "no email"}</span>
                  </span>
                  <span className="flex gap-2">
                    <Badge variant="secondary">{user.is_doctor ? "Doctor" : "Patient"}</Badge>
                    {user.flag === "demo"
                      ? <Badge variant="outline" className="border-blue-600 text-blue-600">DEMO</Badge>
                      : <Badge variant="outline" className="border-amber-600 text-amber-600">TEST</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear demo transactions?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes {counts.appointments} demo appointments (with their notes, messages, prescriptions
              and reviews), {counts.payments} demo payments and {counts.notifications} notifications sent to demo users.
              Demo users, demo practices and all real records are kept. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>Keep them</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={clearing}
              onClick={(event) => { event.preventDefault(); clear(); }}
            >
              {clearing ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete demo transactions"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AdminDemoData;

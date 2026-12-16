import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { appDateKey, formatAppTime } from "@/lib/datetime";
import { fetchDoctorSlots, type DoctorSlot } from "@/lib/doctorSlots";
import { REFUND_NOTICE_HOURS } from "@/lib/appointmentRules";

interface RescheduleDialogProps {
  appointment: { id: string; doctor_id: string; scheduled_at: string } | null;
  doctorName: string;
  onClose: () => void;
  onRescheduled: () => void;
}

const RescheduleDialog = ({ appointment, doctorName, onClose, onRescheduled }: RescheduleDialogProps) => {
  const [slots, setSlots] = useState<DoctorSlot[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const [start, setStart] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (!appointment) return;
    let cancelled = false;
    setSlots(null); setLoadFailed(false); setDay(null); setStart(null);
    fetchDoctorSlots(appointment.doctor_id)
      .then(list => {
        if (cancelled) return;
        const open = list.filter(s => Date.parse(s.start_at) !== Date.parse(appointment.scheduled_at));
        setSlots(open);
        setDay(open.length ? appDateKey(open[0].start_at) : null);
      })
      .catch(() => { if (!cancelled) setLoadFailed(true); });
    return () => { cancelled = true; };
  }, [appointment?.id]);

  const days = useMemo(() => Array.from(new Set((slots || []).map(s => appDateKey(s.start_at)))), [slots]);
  const times = (slots || []).filter(s => appDateKey(s.start_at) === day);

  const save = async () => {
    if (!appointment || !start) return;
    setSaving(true);
    const { error } = await supabase.rpc("reschedule_appointment", { _appointment_id: appointment.id, _new_start: start });
    setSaving(false);
    if (error) {
      toast({ variant: "destructive", title: "Could not reschedule", description: error.message });
      return;
    }
    toast({ title: "Appointment rescheduled", description: `${formatAppTime(start, "EEE d MMM yyyy, HH:mm")} SAST` });
    onRescheduled();
  };

  return (
    <Dialog open={!!appointment} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reschedule appointment</DialogTitle>
          <DialogDescription>
            {appointment && <>Currently {formatAppTime(appointment.scheduled_at, "EEE d MMM yyyy, HH:mm")} SAST with {doctorName}. </>}
            Rescheduling is free up to {REFUND_NOTICE_HOURS} hours before the start. Times are in South African time (SAST).
          </DialogDescription>
        </DialogHeader>
        {loadFailed ? (
          <p className="text-sm text-destructive">Unable to load available times. Please try again.</p>
        ) : slots === null ? (
          <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
        ) : !slots.length ? (
          <p className="text-sm text-muted-foreground">{doctorName} has no other free times in the next two weeks.</p>
        ) : (
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-medium text-foreground">New date</p>
              <div className="flex flex-wrap gap-2">
                {days.map(key => {
                  const sample = slots.find(s => appDateKey(s.start_at) === key)!;
                  return (
                    <Button key={key} type="button" size="sm" variant={day === key ? "default" : "outline"} aria-pressed={day === key}
                      onClick={() => { setDay(key); setStart(null); }}>
                      {formatAppTime(sample.start_at, "EEE d MMM")}
                    </Button>
                  );
                })}
              </div>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-foreground">New time</p>
              <div className="grid grid-cols-4 gap-2">
                {times.map(slot => (
                  <Button key={slot.start_at} type="button" size="sm" variant={start === slot.start_at ? "default" : "outline"}
                    aria-pressed={start === slot.start_at} onClick={() => setStart(slot.start_at)}>
                    {formatAppTime(slot.start_at, "HH:mm")}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Keep current time</Button>
          <Button onClick={save} disabled={!start || saving}>
            {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Confirm new time
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default RescheduleDialog;

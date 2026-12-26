import { formatDoctorName } from "@/lib/doctorName";
import { appDateKey, appRelativeDay, formatAppTime } from "@/lib/datetime";
import { useEffect, useMemo, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Loader2, CalendarClock, User as UserIcon, ShieldCheck, CreditCard, HeartPulse, Clock } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { formatCurrency, getCurrencyCode } from "@/lib/currency";
import { format, addDays, isSameDay } from "date-fns";
import { cn } from "@/lib/utils";
import type { Doctor } from "./DoctorCardNew";
import { fetchDoctorSlots, type DoctorSlot } from "@/lib/doctorSlots";
import { bookingOptionsFromDoctor } from "@/lib/bookingOptions";
import { functionErrorMessage } from "@/lib/functionError";
import ConsentCheckboxes from "@/components/patient/ConsentCheckboxes";
import BookingSummaryCard from "@/components/patient/BookingSummaryCard";
import { bookingPeople, bookingSummary } from "@/lib/bookingFlow";

interface QuickBookDrawerProps {
  doctor: Doctor | null;
  defaultAt?: string | null; // ISO string of preferred slot
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface Slot {
  startAt: Date;
  endAt: Date;
}

const DAYS_HORIZON = 15;

const QuickBookDrawer = ({ doctor, defaultAt, open, onOpenChange }: QuickBookDrawerProps) => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const isMobile = useIsMobile();

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<DoctorSlot[]>([]);
  const [slotError, setSlotError] = useState(false);
  const [dependents, setDependents] = useState<Array<{ id: string; full_name: string; relationship: string }>>([]);
  const [forWhom, setForWhom] = useState<string>("self");
  const [selectedStart, setSelectedStart] = useState<Date | null>(null);
  const [reason, setReason] = useState("");
  const [payMethod, setPayMethod] = useState<"card" | "medical_aid">("card");
  const [reservationId, setReservationId] = useState<string | null>(null);
  const [consentGranted, setConsentGranted] = useState(false);
  const handleConsentChange = useCallback((granted: boolean) => setConsentGranted(granted), []);

  // Reset state when reopening
  useEffect(() => {
    if (!open) {
      setSelectedStart(null);
      setReason("");
      setReservationId(null);
    }
  }, [open]);

  // Fetch auth + patient data when the drawer opens
  useEffect(() => {
    if (!open || !doctor) return;
    let cancelled = false;
    setCheckingAuth(true);
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!user) {
        // Preserve intent, punt to login, come back to /doctors?book=…&at=…
        const params = new URLSearchParams();
        params.set("book", doctor.profile_id);
        if (defaultAt) params.set("at", defaultAt);
        const redirect = `/doctors?${params.toString()}`;
        onOpenChange(false);
        navigate(`/login?redirect=${encodeURIComponent(redirect)}`);
        return;
      }
      setUserId(user.id);
      setUserEmail(user.email ?? null);
      setUserName((user.user_metadata?.full_name as string | undefined)?.trim() || null);
      setCheckingAuth(false);
      setLoading(true);
      setAvailableSlots([]);
      setSlotError(false);
      try {
        const [slots, depsRes] = await Promise.all([
          fetchDoctorSlots(doctor.profile_id),
          supabase.from("dependents").select("id, full_name, relationship").eq("guardian_id", user.id),
        ]);
        if (cancelled) return;
        setAvailableSlots(slots);
        setDependents(depsRes.data || []);
      } catch {
        if (!cancelled) setSlotError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }

      // Only the server-derived options may enable a payment path; medical aid needs a supported scheme.
      setPayMethod(doctor.card_payment === true ? "card" : "medical_aid");
    })();
    return () => { cancelled = true; };
  }, [open, doctor, defaultAt, navigate, onOpenChange]);

  const slots: Slot[] = useMemo(() => availableSlots.map(slot => ({
    startAt: new Date(slot.start_at), endAt: new Date(slot.end_at),
  })), [availableSlots]);

  // Preselect the requested slot (if still valid) or the earliest available
  useEffect(() => {
    if (!open || loading || !slots.length || selectedStart) return;
    if (defaultAt) {
      const target = new Date(defaultAt).getTime();
      const match = slots.find((s) => s.startAt.getTime() === target);
      if (match) { setSelectedStart(match.startAt); return; }
    }
    setSelectedStart(slots[0].startAt);
  }, [open, loading, slots, defaultAt, selectedStart]);

  // Group slots by day for rendering
  const slotsByDay = useMemo(() => {
    const map = new Map<string, Slot[]>();
    for (const s of slots) {
      const key = appDateKey(s.startAt);
      const arr = map.get(key) || [];
      arr.push(s);
      map.set(key, arr);
    }
    return Array.from(map.entries()).slice(0, DAYS_HORIZON);
  }, [slots]);

  const doctorCountry = doctor?.profile?.country ?? null;
  const currencyCode = getCurrencyCode(doctorCountry);
  const fee = doctor?.consultation_fee != null ? Number(doctor.consultation_fee) : 0;
  const booking = bookingOptionsFromDoctor(doctor);
  const allowCard = booking.card;
  const allowAid = booking.medicalAid;

  const releaseReservation = useCallback(async (id: string | null) => {
    if (!id) return;
    await (supabase as any).rpc("release_appointment_slot", { _reservation_id: id }).catch(() => null);
  }, []);

  const handleClose = useCallback(async (next: boolean) => {
    if (!next && reservationId) await releaseReservation(reservationId);
    onOpenChange(next);
  }, [reservationId, releaseReservation, onOpenChange]);

  const handleConfirm = async () => {
    if (!doctor || !userId || !selectedStart || !bookingOptionsFromDoctor(doctor).bookable) return;
    if (payMethod === "card" && !bookingOptionsFromDoctor(doctor).card) {
      toast({ variant: "destructive", title: "Card payment is not available for this doctor" });
      return;
    }
    if (payMethod === "medical_aid") {
      // Medical aid needs the doctor's approval — continue on the full booking page with this doctor and time.
      const params = new URLSearchParams();
      params.set("tab", "book");
      params.set("doctor", doctor.profile_id);
      params.set("at", selectedStart.toISOString());
      params.set("method", "medical_aid");
      navigate(`/dashboard?${params.toString()}`);
      return;
    }
    if (!consentGranted) {
      toast({ variant: "destructive", title: "Please tick the consent boxes to continue" });
      return;
    }
    try {
      if (!(window as any).__storePatientConsent) throw new Error("Please review your consent before booking.");
      await (window as any).__storePatientConsent();
    } catch (error: any) {
      toast({ variant: "destructive", title: "Consent required", description: error.message });
      return;
    }

    setSubmitting(true);
    const selectedSlot = slots.find(slot => slot.startAt.getTime() === selectedStart.getTime());
    if (!selectedSlot) { setSubmitting(false); return; }
    const slotEnd = selectedSlot.endAt;
    // 1. Reserve the slot atomically
    const { data: resId, error: resErr } = await (supabase as any).rpc("reserve_appointment_slot", {
      _doctor_id: doctor.profile_id,
      _start: selectedStart.toISOString(),
      _end: slotEnd.toISOString(),
    });
    if (resErr) {
      setSubmitting(false);
      toast({
        variant: "destructive",
        title: "This appointment time has just been booked",
        description: "Please select another available time.",
      });
      // Force slot refresh
      setAvailableSlots(await fetchDoctorSlots(doctor.profile_id).catch(() => []));
      setSelectedStart(null);
      return;
    }
    setReservationId(resId as string);

    // 2. Create the appointment (awaiting payment)
    const { data: appt, error: apptErr } = await supabase.from("appointments").insert({
      patient_id: userId,
      doctor_id: doctor.profile_id,
      dependent_id: forWhom === "self" ? null : forWhom,
      scheduled_at: selectedStart.toISOString(),
      duration_minutes: (slotEnd.getTime() - selectedStart.getTime()) / 60000,
      reason: reason.trim() || null,
      status: fee > 0 ? "awaiting_payment" : "pending",
      payment_method_type: "card",
      pricing_tier_type: "private",
    } as any).select("id").single();

    if (apptErr) {
      setSubmitting(false);
      await releaseReservation(resId as string);
      toast({ variant: "destructive", title: "Booking failed", description: apptErr.message });
      return;
    }

    // Link reservation to appointment (best-effort)
    await supabase.from("slot_reservations" as any)
      .update({ appointment_id: appt.id })
      .eq("id", resId as string)
      .then(() => null, () => null);

    // 3. If no fee, we're done.
    if (fee <= 0) {
      setSubmitting(false);
      toast({ title: "Appointment booked!" });
      onOpenChange(false);
      navigate("/dashboard");
      return;
    }

    // 4. Initialize payment (Paystack)
    const origin = window.location.origin;
    const isWebProd = /^https?:\/\//i.test(origin) && !/localhost|127\.0\.0\.1|capacitor:|file:/i.test(origin);
    const callbackBase = isWebProd ? origin : "https://doctorsonlining.com";
    try {
      const { data: payData, error: payErr } = await supabase.functions.invoke("paystack-payment", {
        body: {
          action: "initialize",
          appointment_id: appt.id,
          currency: currencyCode,
          email: userEmail,
          doctor_id: doctor.profile_id,
          callback_url: `${callbackBase}/dashboard`,
          consultation_type: "private",
          payment_method: "card",
          transaction_type: "card_consultation",
        },
      });
      if (payErr || (payData as any)?.error) {
        setSubmitting(false);
        await releaseReservation(resId as string);
        toast({ variant: "destructive", title: "Payment failed to start", description: await functionErrorMessage(payErr, payData) });
        return;
      }
      if ((payData as any)?.authorization_url) {
        window.location.href = (payData as any).authorization_url;
        return;
      }
    } catch (err: any) {
      setSubmitting(false);
      await releaseReservation(resId as string);
      toast({ variant: "destructive", title: "Payment error", description: err.message || "Unexpected error" });
    }
  };

  if (!doctor) return null;
  const name = doctor.profile?.full_name || "Doctor";
  const displayName = formatDoctorName(doctor.title, name);

  const summaryLabel = selectedStart
    ? `${appRelativeDay(selectedStart)}, ${formatAppTime(selectedStart, "HH:mm")}`
    : null;
  const people = bookingPeople(dependents);
  const patientLabel = forWhom === "self" ? userName || "You" : people.find((p) => p.value === forWhom)?.label ?? "You";

  return (
    <Sheet open={open} onOpenChange={handleClose}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className={cn(
          "flex flex-col p-0 gap-0",
          isMobile ? "h-[92vh] rounded-t-2xl" : "w-full sm:max-w-md"
        )}
      >
        <SheetHeader className="p-5 pb-3 border-b">
          <SheetTitle className="flex items-center gap-3 text-left">
            {doctor.profile?.avatar_url ? (
              <img src={doctor.profile.avatar_url} alt={displayName} className="h-12 w-12 rounded-full object-cover ring-1 ring-border" />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
                <UserIcon className="h-6 w-6 text-primary" />
              </div>
            )}
            <div className="min-w-0">
              <p className="font-display text-base font-semibold truncate">{displayName}</p>
              <p className="text-xs font-normal text-muted-foreground truncate">{doctor.specialty?.name}</p>
            </div>
          </SheetTitle>
          <SheetDescription className="text-left">
            {fee > 0 ? (
              <span className="text-foreground font-medium">{formatCurrency(fee, doctorCountry)} · Online video consultation</span>
            ) : (
              <span>Online video consultation</span>
            )}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {checkingAuth || loading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : !booking.bookable ? (
            <div className="rounded-lg border border-border bg-muted/30 p-6 text-center">
              <CalendarClock className="mx-auto mb-2 h-8 w-8 text-muted-foreground/40" />
              <p className="text-sm font-medium">Coming soon</p>
              <p className="text-sm text-muted-foreground">This doctor has not enabled an online booking payment method yet.</p>
            </div>
          ) : slots.length === 0 ? (
            <div className="rounded-lg border border-border bg-muted/30 p-6 text-center">
              <CalendarClock className="mx-auto mb-2 h-8 w-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">
                {slotError ? "Unable to load availability. Please close and retry." : `No appointments currently available in the next ${DAYS_HORIZON} days.`}
              </p>
            </div>
          ) : (
            <>
              {people.length > 1 && (
                <div className="space-y-2">
                  <Label id="quick-book-who">Who is this consultation for?</Label>
                  <div role="radiogroup" aria-labelledby="quick-book-who" className="flex flex-wrap gap-2">
                    {people.map((person) => (
                      <button
                        key={person.value}
                        type="button"
                        role="radio"
                        aria-checked={forWhom === person.value}
                        onClick={() => setForWhom(person.value)}
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                          forWhom === person.value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:border-primary/40"
                        )}
                      >
                        {person.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Choose a time</Label>
                  {summaryLabel && (
                    <Badge variant="secondary" className="gap-1">
                      <Clock className="h-3 w-3" /> {summaryLabel}
                    </Badge>
                  )}
                </div>
                <div className="space-y-3">
                  {slotsByDay.map(([dayKey, daySlots]) => {
                    const label = appRelativeDay(daySlots[0].startAt);
                    return (
                      <div key={dayKey}>
                        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
                        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                          {daySlots.slice(0, 12).map((s) => {
                            const active = selectedStart?.getTime() === s.startAt.getTime();
                            return (
                              <Button
                                key={s.startAt.toISOString()}
                                type="button"
                                size="sm"
                                variant={active ? "default" : "outline"}
                                className={cn("text-xs", active && "ring-2 ring-primary ring-offset-1")}
                                onClick={() => setSelectedStart(s.startAt)}
                              >
                                {formatAppTime(s.startAt, "HH:mm")}
                              </Button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {(allowCard && allowAid) && (
                <div className="space-y-2">
                  <Label>Payment method</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPayMethod("card")}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border p-3 text-left text-sm transition-colors",
                        payMethod === "card" ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:border-primary/40"
                      )}
                    >
                      <CreditCard className="h-4 w-4 text-primary" />
                      <span className="font-medium">Card</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayMethod("medical_aid")}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border p-3 text-left text-sm transition-colors",
                        payMethod === "medical_aid" ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:border-primary/40"
                      )}
                    >
                      <HeartPulse className="h-4 w-4 text-primary" />
                      <span className="font-medium">Medical Aid</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label className="flex items-center justify-between">
                  <span>Briefly tell the doctor what you need help with</span>
                  <span className="text-xs font-normal text-muted-foreground">Optional</span>
                </Label>
                <Textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder="e.g. Persistent headache for 3 days"
                />
              </div>

              <div className="space-y-2">
                <Label>Summary</Label>
                <BookingSummaryCard
                  doctorName={displayName}
                  patientName={patientLabel}
                  startAt={selectedStart}
                  summary={payMethod === "card" ? bookingSummary({ method: "card", privateFee: fee, payoutReady: booking.payoutReady }) : null}
                  doctorCountry={doctorCountry}
                />
                {payMethod === "medical_aid" && (
                  <p className="text-xs text-muted-foreground">Your medical aid details and the amount you pay are confirmed on the next step.</p>
                )}
              </div>

              {payMethod === "card" && userId && (
                <ConsentCheckboxes userId={userId} onConsentGiven={handleConsentChange} />
              )}

              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5" /> Secure booking · POPIA compliant · Slot held for 5 minutes
              </p>
            </>
          )}
        </div>

        {!checkingAuth && !loading && booking.bookable && slots.length > 0 && (
          <div className="sticky bottom-0 border-t bg-background/95 backdrop-blur p-4">
            <Button
              className="w-full gradient-primary border-0 text-primary-foreground"
              size="lg"
              disabled={!selectedStart || submitting || (payMethod === "card" && !consentGranted)}
              onClick={handleConfirm}
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : payMethod === "medical_aid" ? (
                "Continue with Medical Aid"
              ) : fee > 0 ? (
                <>Pay {formatCurrency(fee, doctorCountry)}</>
              ) : (
                "Confirm booking"
              )}
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default QuickBookDrawer;

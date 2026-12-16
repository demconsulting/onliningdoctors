import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { User as SupaUser } from "@supabase/supabase-js";
import { AlertCircle, Calendar, CalendarClock, Clock, FileText, Loader2, Pencil, Star, Video } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import ReviewForm from "@/components/reviews/ReviewForm";
import DocumentSharingToggle from "@/components/patient/DocumentSharingToggle";
import RescheduleDialog from "@/components/patient/RescheduleDialog";
import { loadAppointmentDisplay } from "@/lib/appointmentDisplay";
import { appointmentStatus, cancellationReasonText, cancelledByLabel, statusBadgeClass } from "@/lib/appointmentStatus";
import {
  JOIN_OPENS_MINUTES_BEFORE, NO_SHOW_REPORT_HOURS, REFUND_NOTICE_HOURS, REFUND_RULE_TEXT,
  canJoinCall, canReportDoctorNoShow, canReschedule, hasPaid, isIncompleteBooking, isUpcoming,
  paymentStatuses, qualifiesForFullRefund,
} from "@/lib/appointmentRules";
import { formatCurrency } from "@/lib/currency";
import { formatAppTime } from "@/lib/datetime";

const PrescriptionView = lazy(() => import("@/components/doctor/PrescriptionView"));

interface AppointmentListProps {
  user: SupaUser;
}

type Filter = "all" | "upcoming" | "completed" | "cancelled";

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  { value: "upcoming", label: "Upcoming" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

const UPCOMING_KEYS = ["awaiting_payment", "awaiting_confirmation", "confirmed", "in_progress"];
const CANCELLED_KEYS = ["cancelled", "refunded", "expired"];

const initials = (name: string) =>
  name.replace(/^(Dr|Prof|Mr|Mrs|Ms)\.?\s+/i, "").split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join("") || "Dr";

const AppointmentList = ({ user }: AppointmentListProps) => {
  const [appointments, setAppointments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reviewsMap, setReviewsMap] = useState<Record<string, any>>({});
  const [filter, setFilter] = useState<Filter>("all");
  const [showIncomplete, setShowIncomplete] = useState(false);
  const [now, setNow] = useState(Date.now());

  const [cancelTarget, setCancelTarget] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [noShowTarget, setNoShowTarget] = useState<any | null>(null);
  const [reportingNoShow, setReportingNoShow] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<any | null>(null);
  const [reviewTarget, setReviewTarget] = useState<any | null>(null);
  const [summaryTarget, setSummaryTarget] = useState<any | null>(null);
  const [summary, setSummary] = useState<{ loading: boolean; text: string }>({ loading: false, text: "" });
  const { toast } = useToast();

  const fetchAppointments = async () => {
    setLoadError(null);

    // Include appointments booked by the patient and any booked for their dependants.
    const { data: deps } = await supabase.from("dependents").select("id").eq("guardian_id", user.id);
    const dependentIds = (deps || []).map((d: any) => d.id);

    let query = supabase
      .from("appointments")
      .select("*, payment:payments(amount, currency, status, payment_method, paid_at), dependent:dependents!appointments_dependent_id_fkey(full_name, relationship)")
      .order("scheduled_at", { ascending: false });
    query = dependentIds.length
      ? query.or(`patient_id.eq.${user.id},dependent_id.in.(${dependentIds.join(",")})`)
      : query.eq("patient_id", user.id);

    const [aptRes, reviewRes] = await Promise.all([
      query,
      supabase.from("reviews")
        .select("id, appointment_id, rating, comment, doctor_clear_helpful, doctor_professional, would_recommend, created_at")
        .eq("patient_id", user.id),
    ]);

    if (aptRes.error) {
      setLoadError("Unable to load appointments. Please try again.");
    } else if (aptRes.data) {
      try {
        const ids = aptRes.data.map(a => a.id);
        const [displayed, rxRes, evidenceRes] = await Promise.all([
          loadAppointmentDisplay(aptRes.data),
          ids.length ? supabase.from("prescriptions").select("id, appointment_id").in("appointment_id", ids) : Promise.resolve({ data: [], error: null }),
          ids.length ? supabase.rpc("get_patient_appointment_evidence", { _appointment_ids: ids.slice(0, 1000) }) : Promise.resolve({ data: [], error: null }),
        ]);
        if (rxRes.error) throw rxRes.error;
        if (evidenceRes.error) throw evidenceRes.error;
        const prescriptionMap = new Map((rxRes.data || []).map((rx: any) => [rx.appointment_id, rx.id]));
        const evidenceMap = new Map((evidenceRes.data || []).map((e: any) => [e.appointment_id, e]));
        setAppointments(displayed.map(a => {
          const evidence: any = evidenceMap.get(a.id);
          return {
            ...a,
            prescriptionId: prescriptionMap.get(a.id),
            hasNotes: !!evidence?.has_notes,
            hasPrescription: !!evidence?.has_prescription || prescriptionMap.has(a.id),
          };
        }));
      } catch {
        setLoadError("Unable to load appointment details. Please try again.");
      }
    }
    if (reviewRes.data) {
      const map: Record<string, any> = {};
      reviewRes.data.forEach((r: any) => { map[r.appointment_id] = r; });
      setReviewsMap(map);
    }
    setLoading(false);
  };

  useEffect(() => { fetchAppointments(); }, [user.id]);

  // Keeps "Join call" and the status labels in step with the clock.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!summaryTarget) return;
    let cancelled = false;
    setSummary({ loading: true, text: "" });
    supabase.rpc("get_consultation_summary", { _appointment_id: summaryTarget.id }).then(({ data }) => {
      if (cancelled) return;
      const row = Array.isArray(data) ? data[0] : null;
      setSummary({ loading: false, text: row?.summary || "" });
    });
    return () => { cancelled = true; };
  }, [summaryTarget?.id]);

  const handleCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    const { error } = await supabase
      .from("appointments")
      .update({ status: "cancelled", cancellation_reason: cancelReason.trim() || "No reason given" })
      .eq("id", cancelTarget.id)
      .eq("patient_id", user.id);
    setCancelling(false);
    if (error) {
      toast({ variant: "destructive", title: "Could not cancel", description: error.message });
      return;
    }
    toast({ title: "Appointment cancelled" });
    setCancelTarget(null);
    setCancelReason("");
    fetchAppointments();
  };

  const handleNoShow = async () => {
    if (!noShowTarget) return;
    setReportingNoShow(true);
    const { error } = await supabase.rpc("report_doctor_no_show", { _appointment_id: noShowTarget.id });
    setReportingNoShow(false);
    if (error) {
      toast({ variant: "destructive", title: "Could not send report", description: error.message });
      return;
    }
    toast({ title: "Doctor no-show reported", description: "Our team has been notified and will review it." });
    setNoShowTarget(null);
    fetchAppointments();
  };

  const statusOf = (apt: any) => appointmentStatus(apt, { now, paymentStatus: paymentStatuses(apt) });
  const incompleteCount = appointments.filter(a => isIncompleteBooking(a, now)).length;
  const visible = appointments
    .filter(a => showIncomplete || !isIncompleteBooking(a, now))
    .filter(a => {
      const key = statusOf(a).key;
      if (filter === "upcoming") return UPCOMING_KEYS.includes(key);
      if (filter === "completed") return key === "completed";
      if (filter === "cancelled") return CANCELLED_KEYS.includes(key);
      return true;
    });

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 font-display">
            <Calendar className="h-5 w-5 text-primary" /> My Appointments
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter appointments">
              {FILTERS.map(f => (
                <Button key={f.value} size="sm" className="text-xs" aria-pressed={filter === f.value}
                  variant={filter === f.value ? "default" : "outline"} onClick={() => setFilter(f.value)}>
                  {f.label}
                </Button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Switch id="show-incomplete" checked={showIncomplete} onCheckedChange={setShowIncomplete} />
              <Label htmlFor="show-incomplete" className="text-xs text-muted-foreground">
                Show incomplete bookings{incompleteCount ? ` (${incompleteCount})` : ""}
              </Label>
            </div>
          </div>

          {loadError ? (
            <div className="py-10 text-center text-destructive">
              <AlertCircle className="mx-auto mb-3 h-10 w-10" />
              <p>{loadError}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => { setLoading(true); fetchAppointments(); }}>Retry</Button>
            </div>
          ) : visible.length === 0 ? (
            <div className="py-10 text-center text-muted-foreground">
              <Calendar className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
              <p>{filter === "all" ? "No appointments yet" : `No ${filter} appointments`}</p>
              {filter === "all" && <p className="text-sm">Book your first appointment with a doctor</p>}
            </div>
          ) : (
            <ul className="space-y-3">
              {visible.map(apt => {
                const status = statusOf(apt);
                const doctorName = apt.doctor?.full_name || "Doctor";
                const payments = Array.isArray(apt.payment) ? apt.payment : apt.payment ? [apt.payment] : [];
                const pay = payments.find((p: any) => p?.status === "success" || p?.status === "refunded") ?? payments[0];
                const upcoming = isUpcoming(apt, now);
                const joinable = canJoinCall(apt, now);
                const online = apt.appointment_type !== "offline";
                const review = reviewsMap[apt.id];
                const canReview = apt.status === "completed" && !review;
                const canEditReview = review && Date.now() - new Date(review.created_at).getTime() < 24 * 3600000;
                const bookAgain = `/dashboard?tab=book&doctor=${apt.doctor_id}`;

                return (
                  <li key={apt.id} data-testid="appointment-card" className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex items-start gap-3">
                        <Avatar className="h-12 w-12">
                          {apt.doctor?.avatar_url && <AvatarImage src={apt.doctor.avatar_url} alt={`Photo of ${doctorName}`} className="object-cover" />}
                          <AvatarFallback className="bg-primary/10 text-sm font-medium text-primary">{initials(doctorName)}</AvatarFallback>
                        </Avatar>
                        <div>
                          <p className="font-medium text-foreground">{doctorName}</p>
                          {apt.dependent && (
                            <p className="mt-0.5 text-xs text-primary">For: {apt.dependent.full_name} ({apt.dependent.relationship})</p>
                          )}
                          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1"><Calendar className="h-3 w-3" />{formatAppTime(apt.scheduled_at, "EEE d MMM yyyy")}</span>
                            <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{formatAppTime(apt.scheduled_at, "HH:mm")} SAST</span>
                            <span>{apt.duration_minutes} min</span>
                            <span>{online ? "Video call" : "In person"}</span>
                            {pay?.amount && <span className="font-medium text-foreground">{formatCurrency(pay.amount, apt.doctor?.country)}</span>}
                          </div>
                          {apt.reason && <p className="mt-1 text-xs text-muted-foreground">{apt.reason}</p>}
                        </div>
                      </div>
                      <Badge variant="outline" className={`w-fit shrink-0 ${statusBadgeClass(status.tone)}`}>{status.label}</Badge>
                    </div>

                    {apt.status === "cancelled" && (
                      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                        <span>
                          <span className="font-medium text-foreground">{cancelledByLabel(apt, "patient", doctorName)}</span>
                          {" — "}Reason: {cancellationReasonText(apt)}
                        </span>
                      </p>
                    )}

                    {status.key === "awaiting_payment" && (
                      <div className="flex flex-wrap gap-2">
                        <Button asChild size="sm"><Link to={bookAgain}>Complete payment</Link></Button>
                        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => { setCancelTarget(apt); setCancelReason(""); }}>Cancel</Button>
                      </div>
                    )}

                    {(upcoming || joinable) && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {joinable && (
                            <Button asChild size="sm" className="gap-1">
                              <Link to={`/call/${apt.id}`}><Video className="h-3.5 w-3.5" /> Join call</Link>
                            </Button>
                          )}
                          {upcoming && canReschedule(apt, now) && (
                            <Button variant="outline" size="sm" className="gap-1" onClick={() => setRescheduleTarget(apt)}>
                              <CalendarClock className="h-3.5 w-3.5" /> Reschedule
                            </Button>
                          )}
                          {upcoming && (
                            <Button variant="ghost" size="sm" className="text-destructive" onClick={() => { setCancelTarget(apt); setCancelReason(""); }}>
                              Cancel
                            </Button>
                          )}
                        </div>
                        {upcoming && (
                          <p className="text-xs text-muted-foreground">
                            {apt.status === "confirmed" && online && !joinable && `Join call opens ${JOIN_OPENS_MINUTES_BEFORE} minutes before the start. `}
                            {REFUND_RULE_TEXT}
                            {!canReschedule(apt, now) && online && ` Rescheduling closed ${REFUND_NOTICE_HOURS} hours before the start.`}
                          </p>
                        )}
                      </div>
                    )}

                    {status.key === "completed" && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" size="sm" className="gap-1" onClick={() => setSummaryTarget(apt)}>
                          <FileText className="h-3.5 w-3.5" /> View summary
                        </Button>
                        {apt.prescriptionId && (
                          <Suspense fallback={null}>
                            <PrescriptionView appointmentId={apt.id} prescriptionId={apt.prescriptionId} viewAs="patient" triggerLabel="View prescription" />
                          </Suspense>
                        )}
                        {canReview && (
                          <Button variant="outline" size="sm" className="gap-1" onClick={() => setReviewTarget(apt)}>
                            <Star className="h-3.5 w-3.5" /> Leave a review
                          </Button>
                        )}
                        <Button asChild variant="outline" size="sm"><Link to={bookAgain}>Book follow-up</Link></Button>
                      </div>
                    )}

                    {status.key !== "completed" && apt.prescriptionId && (
                      <Suspense fallback={null}>
                        <PrescriptionView appointmentId={apt.id} prescriptionId={apt.prescriptionId} viewAs="patient" triggerLabel="View prescription" />
                      </Suspense>
                    )}

                    {review && (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="flex items-center gap-0.5" aria-label={`Your review: ${review.rating} out of 5`}>
                          {[1, 2, 3, 4, 5].map(s => (
                            <Star key={s} className={`h-3 w-3 ${review.rating >= s ? "fill-warning text-warning" : "text-muted-foreground/20"}`} />
                          ))}
                        </span>
                        <span>You reviewed this appointment</span>
                        {canEditReview && (
                          <Button variant="ghost" size="sm" className="h-6 gap-1 text-xs" onClick={() => setReviewTarget(apt)}>
                            <Pencil className="h-3 w-3" /> Edit
                          </Button>
                        )}
                      </div>
                    )}

                    {canReportDoctorNoShow(apt, apt, now) && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="ghost" size="sm" className="text-xs text-destructive" onClick={() => setNoShowTarget(apt)}>
                          <AlertCircle className="mr-1 h-3.5 w-3.5" /> Report doctor no-show
                        </Button>
                        <span className="text-xs text-muted-foreground">Available for {NO_SHOW_REPORT_HOURS} hours after the appointment.</span>
                      </div>
                    )}

                    {["pending", "confirmed", "completed"].includes(apt.status) && status.key !== "missed" && status.key !== "expired" && (
                      <DocumentSharingToggle patientId={user.id} doctorId={apt.doctor_id} appointmentId={apt.id} doctorName={doctorName} />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Cancel */}
      <Dialog open={!!cancelTarget} onOpenChange={open => { if (!open) { setCancelTarget(null); setCancelReason(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel appointment</DialogTitle>
            <DialogDescription>
              {cancelTarget && !hasPaid(cancelTarget)
                ? "No payment has been taken for this booking."
                : cancelTarget && qualifiesForFullRefund(cancelTarget, now)
                  ? `You are cancelling ${REFUND_NOTICE_HOURS} hours or more before the start, so you qualify for a full refund. Our team reviews it and returns it to your original payment method within 5–10 business days.`
                  : `Your appointment starts in less than ${REFUND_NOTICE_HOURS} hours, so no refund is due if you cancel now.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="cancel-reason">Reason for cancelling</Label>
            <Textarea id="cancel-reason" value={cancelReason} onChange={e => setCancelReason(e.target.value)}
              placeholder="e.g. Schedule conflict, feeling better..." rows={3} maxLength={500} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setCancelTarget(null); setCancelReason(""); }}>Keep appointment</Button>
            <Button variant="destructive" onClick={handleCancel} disabled={cancelling}>
              {cancelling && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Cancel appointment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Doctor no-show */}
      <Dialog open={!!noShowTarget} onOpenChange={open => { if (!open) setNoShowTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report doctor no-show</DialogTitle>
            <DialogDescription>
              Confirm that the doctor did not join this appointment. Our team will review the report and the doctor will be notified.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNoShowTarget(null)}>Go back</Button>
            <Button variant="destructive" disabled={reportingNoShow} onClick={handleNoShow}>
              {reportingNoShow && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Report no-show
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Consultation summary */}
      <Dialog open={!!summaryTarget} onOpenChange={open => { if (!open) setSummaryTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Consultation summary</DialogTitle>
            <DialogDescription>
              {summaryTarget && `${summaryTarget.doctor?.full_name || "Doctor"} · ${formatAppTime(summaryTarget.scheduled_at, "EEE d MMM yyyy, HH:mm")} SAST`}
            </DialogDescription>
          </DialogHeader>
          {summary.loading ? (
            <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
          ) : summary.text ? (
            <p className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap text-sm text-foreground">{summary.text}</p>
          ) : (
            <p className="text-sm text-muted-foreground">Your doctor has not shared a summary for this consultation yet.</p>
          )}
        </DialogContent>
      </Dialog>

      {/* Review */}
      <Dialog open={!!reviewTarget} onOpenChange={open => { if (!open) setReviewTarget(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{reviewTarget && reviewsMap[reviewTarget.id] ? "Edit your review" : "Leave a review"}</DialogTitle>
            <DialogDescription>One review per appointment. It is shown without your name.</DialogDescription>
          </DialogHeader>
          {reviewTarget && (
            <ReviewForm user={user} appointmentId={reviewTarget.id} doctorId={reviewTarget.doctor_id}
              existingReview={reviewsMap[reviewTarget.id]}
              onSubmitted={() => { setReviewTarget(null); fetchAppointments(); }} />
          )}
        </DialogContent>
      </Dialog>

      <RescheduleDialog appointment={rescheduleTarget} doctorName={rescheduleTarget?.doctor?.full_name || "the doctor"}
        onClose={() => setRescheduleTarget(null)}
        onRescheduled={() => { setRescheduleTarget(null); fetchAppointments(); }} />
    </>
  );
};

export default AppointmentList;

import { availabilityAwareCompletion } from "@/lib/availabilityValidation";
import { appDateKey, formatAppTime, zonedTimeToUtc } from "@/lib/datetime";
import { loadAppointmentDisplay } from "@/lib/appointmentDisplay";
import { appointmentStatus, statusBadgeClass } from "@/lib/appointmentStatus";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Calendar, Clock, DollarSign, TrendingUp, ArrowRight, ListChecks } from "lucide-react";
import { addDays, startOfMonth } from "date-fns";
import type { User } from "@supabase/supabase-js";
import { formatCurrency } from "@/lib/currency";
import { useToast } from "@/hooks/use-toast";
import FoundingBenefitsCard from "@/components/doctor/FoundingBenefitsCard";
import FoundingApplicationDialog from "@/components/doctor/FoundingApplicationDialog";
import { DEFAULT_FOUNDING_LABEL, useFoundingSlots } from "@/hooks/useFoundingSlots";
import { Crown } from "lucide-react";
import { resolveFeeSettings } from "@/lib/feeCalculator";
import { PROFILE_COLUMNS } from "@/lib/profileColumns";
import { bookingOptionsFromRpc, type BookingOptions } from "@/lib/bookingOptions";
import DoctorGoLiveChecklist from "@/components/doctor/DoctorGoLiveChecklist";

interface Props {
  user: User;
  doctorCountry: string | null;
  onNavigateTab: (tab: string) => void;
}

const DoctorOverview = ({ user, doctorCountry, onNavigateTab }: Props) => {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [monthlyEarnings, setMonthlyEarnings] = useState(0);
  const [profile, setProfile] = useState<any>(null);
  const [doctor, setDoctor] = useState<any>(null);
  const [hasAvailability, setHasAvailability] = useState(false);
  const [hasPricing, setHasPricing] = useState(false);
  const [bookingOptions, setBookingOptions] = useState<BookingOptions | null>(null);
  const [foundingPlan, setFoundingPlan] = useState<any>(null);
  const [foundingApp, setFoundingApp] = useState<any>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const { slots, refresh: refreshSlots } = useFoundingSlots();


  useEffect(() => {
    const load = async () => {
      const monthStart = startOfMonth(new Date()).toISOString();
      const [profRes, docRes, apptRes, payRes, availRes, optionsRes] = await Promise.all([
        supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", user.id).single(),
        supabase.from("doctors").select("*").eq("profile_id", user.id).single(),
        supabase.from("appointments")
          .select("id, doctor_id, scheduled_at, status, duration_minutes")
          .eq("doctor_id", user.id)
          .gte("scheduled_at", zonedTimeToUtc(appDateKey(new Date()), "00:00").toISOString())
          .in("status", ["pending", "confirmed"])
          .order("scheduled_at", { ascending: true })
          .limit(50),
        supabase.from("payments" as any)
          .select("amount, doctor_amount, created_at, status")
          .eq("doctor_id", user.id)
          .eq("status", "success")
          .gte("created_at", monthStart),
        supabase.from("doctor_availability").select("id").eq("doctor_id", user.id).eq("is_available", true).limit(1),
        supabase.rpc("get_doctor_booking_options" as any, { _doctor_id: user.id }).maybeSingle(),
      ]);
      setBookingOptions(bookingOptionsFromRpc(optionsRes.data as any));

      if (profRes.data) setProfile(profRes.data);
      if (docRes.data) setDoctor(docRes.data);
      if (apptRes.data) {
        // Names come from the appointment-scoped lookup; fall back to the bare rows if it fails.
        setAppointments(await loadAppointmentDisplay(apptRes.data).catch(() => apptRes.data));
      }
      if (payRes.data) {
        const total = payRes.data.reduce((sum: number, p: any) => sum + (Number(p.doctor_amount) || Number(p.amount) || 0), 0);
        setMonthlyEarnings(total);
      }
      setHasAvailability(!!availRes.data?.length);
      setHasPricing(!!(docRes.data as any)?.consultation_fee);

      // Founding doctor extras
      const doc: any = docRes.data;
      if (doc?.is_founding_doctor && doc?.founding_pricing_plan_id) {
        setFoundingPlan(await resolveFeeSettings(user.id));
      }
      const { data: appRow } = await supabase.from("founding_doctor_applications" as any)
        .select("status, created_at").eq("doctor_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      setFoundingApp(appRow);

      setLoading(false);
    };
    load();
  }, [user.id]);

  const todayKey = appDateKey(new Date());
  const today = useMemo(() => appointments.filter(a => appDateKey(a.scheduled_at) === todayKey), [appointments, todayKey]);
  const upcoming7 = useMemo(() => {
    const cutoff = addDays(new Date(), 7);
    return appointments.filter(a => appDateKey(a.scheduled_at) !== todayKey && new Date(a.scheduled_at) <= cutoff);
  }, [appointments, todayKey]);

  const completion = useMemo(() => {
    if (!profile || !doctor) return { pct: 0, missing: [] as { label: string; tab: string }[] };
    const checks: { ok: boolean; label: string; tab: string; first?: boolean }[] = [
      { ok: !!profile.full_name, label: "Add your full name", tab: "profile" },
      { ok: !!profile.avatar_url, label: "Upload a profile photo", tab: "profile" },
      { ok: !!profile.phone, label: "Add a phone number", tab: "profile" },
      { ok: !!doctor.specialty_id, label: "Choose your specialty", tab: "profile" },
      { ok: !!doctor.license_number, label: "Add your HPCSA Registration Number", tab: "profile" },
      { ok: hasPricing, label: "Set your consultation fee", tab: "schedule" },
      { ok: hasAvailability, label: "Set your availability", tab: "schedule", first: true },
      { ok: !!doctor.bio, label: "Write a short bio (optional)", tab: "profile" },
      { ok: (doctor.languages?.length ?? 0) > 0, label: "Add languages you speak (optional)", tab: "profile" },
      { ok: !!doctor.education, label: "Add qualifications (optional)", tab: "profile" },
    ];
    const done = checks.filter(c => c.ok).length;
    return {
      pct: availabilityAwareCompletion(done, checks.length, hasAvailability),
      missing: checks.filter(c => !c.ok).sort((a, b) => Number(!!b.first) - Number(!!a.first)).slice(0, 3).map(({ label, tab }) => ({ label, tab })),
    };
  }, [profile, doctor, hasAvailability, hasPricing]);

  if (loading) {
    return <div className="h-40 animate-pulse rounded-lg bg-muted" />;
  }


  return (
    <div className="space-y-6">
      {doctor?.is_founding_doctor && <FoundingBenefitsCard doctor={doctor} plan={foundingPlan} />}

      {!doctor?.is_founding_doctor && slots && (
        <Card className="border-primary/30 bg-gradient-to-r from-primary/5 to-accent/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-primary/15 p-2"><Crown className="h-5 w-5 text-primary" /></div>
              <div>
                <p className="font-semibold">
                  {foundingApp?.status === "pending" ? "Founding application under review" :
                   foundingApp?.status === "waitlist" ? "You're on the founding waitlist" :
                   (slots.program_label || DEFAULT_FOUNDING_LABEL)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {foundingApp?.status === "pending" ? "We'll notify you once a decision is made." :
                   `${slots.remaining} of ${slots.max_slots} founding positions remaining — locked-in pricing & premium perks.`}
                </p>
              </div>
            </div>
            {(!foundingApp || foundingApp.status === "rejected") && (
              <Button onClick={() => setApplyOpen(true)} disabled={!slots.applications_open && slots.remaining > 0}>
                Apply now
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <FoundingApplicationDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        userId={user.id}
        onSubmitted={() => { refreshSlots(); }}
      />

      {/* Stat cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={<Calendar className="h-5 w-5" />}
          label="Today's Appointments"
          value={today.length.toString()}
          hint={today[0] ? `Next at ${formatAppTime(new Date(today[0].scheduled_at), "h:mm a")}` : "Nothing today"}
        />
        <StatCard
          icon={<Clock className="h-5 w-5" />}
          label="Next 7 days"
          value={upcoming7.length.toString()}
          hint={upcoming7[0] ? `Next on ${formatAppTime(upcoming7[0].scheduled_at, "EEE d MMM")}` : "Calendar clear"}
        />
        <StatCard
          icon={<TrendingUp className="h-5 w-5" />}
          label="This Month's Earnings"
          value={formatCurrency(monthlyEarnings, doctorCountry)}
          hint="Successful payments only"
        />
        <StatCard
          icon={<DollarSign className="h-5 w-5" />}
          label="Profile Completion"
          value={`${completion.pct}%`}
          hint={completion.pct === 100 ? "All set" : "Add a few details"}
        />
      </div>

      {bookingOptions && (
        <DoctorGoLiveChecklist
          doctor={doctor}
          options={bookingOptions}
          hasAvailability={hasAvailability}
          hasPricing={hasPricing}
          onNavigateTab={onNavigateTab}
        />
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="font-display text-lg">Today and upcoming</CardTitle>
            <Button size="sm" variant="outline" onClick={() => onNavigateTab("appointments")}>All appointments</Button>
          </CardHeader>
          <CardContent className="space-y-5">
            <AppointmentGroup title="Today" empty="No appointments today." items={today} />
            <AppointmentGroup title="Next 7 days" empty="Nothing booked for the next 7 days." items={upcoming7} />
          </CardContent>
        </Card>

        {/* Profile completion */}
        <Card>
          <CardHeader>
            <CardTitle className="font-display text-lg flex items-center gap-2">
              <ListChecks className="h-5 w-5 text-primary" /> Complete your profile
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Progress</span>
                <span className="font-semibold">{completion.pct}%</span>
              </div>
              <Progress value={completion.pct} className="h-2" />
            </div>
            {completion.missing.length === 0 ? (
              <p className="text-sm text-muted-foreground">Your profile looks great.</p>
            ) : (
              <ul className="space-y-2">
                {completion.missing.map((m, i) => (
                  <li key={i}>
                    <button
                      onClick={() => onNavigateTab(m.tab)}
                      className="flex w-full items-center justify-between rounded-md border p-2.5 text-left text-sm hover:bg-muted/50 transition-colors"
                    >
                      <span>{m.label}</span>
                      <ArrowRight className="h-4 w-4 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

const StatCard = ({ icon, label, value, hint }: { icon: React.ReactNode; label: string; value: string; hint?: string }) => (
  <Card>
    <CardContent className="p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="mt-2 font-display text-2xl font-bold">{value}</p>
          {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
        </div>
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">{icon}</div>
      </div>
    </CardContent>
  </Card>
);

const AppointmentGroup = ({ title, empty, items }: { title: string; empty: string; items: any[] }) => (
  <section aria-label={title}>
    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
    {items.length === 0 ? (
      <p className="text-sm text-muted-foreground">{empty}</p>
    ) : (
      <ul className="space-y-2">
        {items.map(a => {
          const shown = appointmentStatus(a);
          return (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
              <div>
                <p className="font-medium">{a.displayDependentName || a.patient?.full_name || "Patient"}</p>
                <p className="text-xs text-muted-foreground">{formatAppTime(a.scheduled_at, "EEE d MMM, HH:mm")} SAST · {a.duration_minutes || 30} min</p>
              </div>
              <Badge variant="outline" className={statusBadgeClass(shown.tone)}>{shown.label}</Badge>
            </li>
          );
        })}
      </ul>
    )}
  </section>
);

export default DoctorOverview;

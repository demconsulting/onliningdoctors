import { formatDoctorName } from "@/lib/doctorName";
import { formatAppTime, toZonedWallClock, APP_TIME_ZONE_LABEL } from "@/lib/datetime";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";

import { Calendar, Loader2, Star, MapPin, ExternalLink, Coins, Clock, Search, Check } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { User } from "@supabase/supabase-js";
import SuggestionChips from "@/components/shared/SuggestionChips";
import ConsentCheckboxes from "@/components/patient/ConsentCheckboxes";
import { getCurrencySymbol, formatCurrency, getCurrencyCode } from "@/lib/currency";
import BookingSummaryCard from "@/components/patient/BookingSummaryCard";
import { bookableSpecialties, bookingPeople, bookingSummary } from "@/lib/bookingFlow";
import { format, isBefore, startOfDay } from "date-fns";
import { fetchDoctorSlots, slotsOnDate, type DoctorSlot } from "@/lib/doctorSlots";
import { cn } from "@/lib/utils";
import MedicalAidPanel, { type ActiveMedicalAidRequest } from "@/components/patient/MedicalAidPanel";
import { bookingOptionsFromDoctor } from "@/lib/bookingOptions";
import { functionErrorMessage } from "@/lib/functionError";
import { medicalAidPaymentRoute } from "@/lib/medicalAidPayment";

interface BookAppointmentProps {
  user: User;
  onBooked?: () => void;
  preselectDoctorId?: string | null;
  /** ISO start of a slot the patient already picked elsewhere (e.g. the doctors list). */
  preselectAt?: string | null;
  preselectMethod?: string | null;
}


const COMMON_REASONS = [
  "General check-up", "Flu / Cold symptoms", "Headache / Migraine",
  "Skin condition", "Stomach / Digestive issues", "Back / Joint pain",
  "Follow-up consultation", "Prescription refill", "Mental health concern",
  "Chronic disease management", "Lab results review", "Second opinion"
];

function formatSlotTime(t: string) {
  const [h, m] = t.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

const withProfile = (d: any) => ({
  ...d,
  profile: { id: d.profile_id, full_name: d.full_name, avatar_url: d.avatar_url, city: d.city, country: d.country },
});

const chipClass = (active: boolean) => cn(
  "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
  active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground hover:border-primary/40",
);

const BookAppointment = ({ user, onBooked, preselectDoctorId, preselectAt, preselectMethod }: BookAppointmentProps) => {
  const [doctors, setDoctors] = useState<any[]>([]);
  const [dependents, setDependents] = useState<any[]>([]);
  const [forWhom, setForWhom] = useState<string>("self"); // "self" or dependent id
  const [selectedSpecialty, setSelectedSpecialty] = useState(""); // "" = all specialties
  const [selectedDoctor, setSelectedDoctor] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [time, setTime] = useState("");
  const [paymentMethodType, setPaymentMethodType] = useState<"card" | "medical_aid">("card");
  const [doctorTiers, setDoctorTiers] = useState<any[]>([]);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingDoctors, setLoadingDoctors] = useState(true);
  const [availability, setAvailability] = useState<DoctorSlot[]>([]);
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [hasUnpaidAppointments, setHasUnpaidAppointments] = useState(false);
  const [checkingUnpaid, setCheckingUnpaid] = useState(true);
  const [consentGranted, setConsentGranted] = useState(false);
  const preselectApplied = useRef(false);
  const preselectAtApplied = useRef(false);
  const { toast } = useToast();


  // Load dependents
  useEffect(() => {
    supabase.from("dependents").select("id, full_name, relationship").eq("guardian_id", user.id).then(({ data }) => {
      if (data) setDependents(data);
    });
  }, [user.id]);

  const handleConsentChange = useCallback((granted: boolean) => {
    setConsentGranted(granted);
  }, []);

  // Check for unpaid appointments - block booking if any exist
  useEffect(() => {
    setCheckingUnpaid(true);
    supabase
      .from("appointments")
      .select("id")
      .eq("patient_id", user.id)
      .eq("status", "awaiting_payment")
      .limit(1)
      .then(({ data }) => {
        setHasUnpaidAppointments((data?.length ?? 0) > 0);
        setCheckingUnpaid(false);
      });
  }, [user.id]);

  // Load every bookable doctor once; the specialty is only an optional filter.
  // A doctor opened from their profile is always included so they can be preselected.
  useEffect(() => {
    let cancelled = false;
    setLoadingDoctors(true);
    (async () => {
      const { data } = await (supabase.rpc("list_public_doctors") as any).eq("is_available", true);
      let rows: any[] = (data as any[]) || [];
      let preselectedFound = !preselectDoctorId || rows.some(d => d.profile_id === preselectDoctorId);
      if (preselectDoctorId && !preselectedFound) {
        const { data: one } = await (supabase.rpc("list_public_doctors") as any).eq("profile_id", preselectDoctorId).maybeSingle();
        if (one) { rows = [one, ...rows]; preselectedFound = true; }
      }
      if (cancelled) return;
      const bookable = rows.map(withProfile).filter(d => bookingOptionsFromDoctor(d).bookable);
      setDoctors(bookable);
      setLoadingDoctors(false);
      if (preselectDoctorId && !preselectApplied.current) {
        preselectApplied.current = true;
        if (bookable.some(d => d.profile_id === preselectDoctorId)) {
          setSelectedDoctor(preselectDoctorId);
        } else if (preselectedFound) {
          toast({ title: "Booking coming soon", description: "This doctor has not enabled an online booking payment method yet." });
        } else {
          toast({ variant: "destructive", title: "Doctor unavailable", description: "This doctor is no longer available for booking. Please choose another doctor." });
        }
      }
    })();
    return () => { cancelled = true; };
  }, [preselectDoctorId, toast]);

  // Fetch doctor availability when doctor is selected
  const [availabilityError, setAvailabilityError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setAvailability([]);
    setAvailabilityError(false);
    setSelectedDate(undefined);
    setTime("");
    if (!selectedDoctor) { setLoadingAvailability(false); return; }
    setLoadingAvailability(true);
    fetchDoctorSlots(selectedDoctor).then(slots => {
      if (!cancelled) setAvailability(slots);
    }).catch(() => {
      if (!cancelled) setAvailabilityError(true);
    }).finally(() => {
      if (!cancelled) setLoadingAvailability(false);
    });
    return () => { cancelled = true; };
  }, [selectedDoctor]);


  // Load doctor's pricing tiers and default the payment method when a doctor is selected
  useEffect(() => {
    if (!selectedDoctor) { setDoctorTiers([]); return; }
    supabase.from("doctor_pricing_tiers").select("*").eq("doctor_id", selectedDoctor).eq("is_active", true)
      .then(({ data }) => setDoctorTiers(data || []));
    const options = bookingOptionsFromDoctor(doctors.find(d => d.profile_id === selectedDoctor));
    const wantsMedicalAid = preselectMethod === "medical_aid" && selectedDoctor === preselectDoctorId && options.medicalAid;
    setPaymentMethodType(options.card && !wantsMedicalAid ? "card" : "medical_aid");
  }, [selectedDoctor, doctors, preselectMethod, preselectDoctorId]);

  const [activeMedicalAid, setActiveMedicalAid] = useState<ActiveMedicalAidRequest | null>(null);
  // Reset medical-aid state when doctor or method changes
  useEffect(() => { setActiveMedicalAid(null); }, [selectedDoctor, paymentMethodType]);

  // Open on the first day with a slot, or on the slot the patient already picked.
  useEffect(() => {
    if (!availability.length || selectedDate) return;
    const wanted = !preselectAtApplied.current && preselectAt && selectedDoctor === preselectDoctorId
      ? availability.find(slot => Date.parse(slot.start_at) === Date.parse(preselectAt))
      : undefined;
    preselectAtApplied.current = true;
    setSelectedDate(startOfDay(toZonedWallClock((wanted ?? availability[0]).start_at)));
    if (wanted) setTime(formatAppTime(wanted.start_at, "HH:mm"));
  }, [availability, selectedDate, preselectAt, preselectDoctorId, selectedDoctor]);

  const isDateDisabled = (date: Date) => isBefore(date, startOfDay(new Date())) || !slotsOnDate(availability, date).length;
  const timeSlots = useMemo(() => selectedDate
    ? slotsOnDate(availability, selectedDate).map(slot => formatAppTime(slot.start_at, "HH:mm"))
    : [], [availability, selectedDate]);

  const specialtyOptions = useMemo(() => bookableSpecialties(doctors), [doctors]);
  const people = useMemo(() => bookingPeople(dependents), [dependents]);

  const specialtyDoctors = doctors.filter(d => !selectedSpecialty || d.specialty_id === selectedSpecialty);
  const countries = [...new Set(specialtyDoctors.map(d => d.profile?.country).filter(Boolean))].sort();
  const cities = [...new Set(specialtyDoctors.map(d => d.profile?.city).filter(Boolean))].sort();

  const filteredDoctors = specialtyDoctors.filter(d => {
    const name = d.profile?.full_name?.toLowerCase() || "";
    const matchSearch = !searchQuery || name.includes(searchQuery.toLowerCase()) || d.specialty?.name?.toLowerCase().includes(searchQuery.toLowerCase());
    const matchCountry = !countryFilter || d.profile?.country === countryFilter;
    const matchCity = !cityFilter || d.profile?.city === cityFilter;
    return matchSearch && matchCountry && matchCity;
  });

  // Everything the Summary step shows, derived from the current choices.
  const currentDoctor = doctors.find(d => d.profile_id === selectedDoctor);
  const currentOptions = bookingOptionsFromDoctor(currentDoctor);
  const currentCountry = currentDoctor?.profile?.country || "";
  const currentPrivateFee = currentDoctor?.consultation_fee != null
    ? Number(currentDoctor.consultation_fee)
    : Number((doctorTiers.find((t: any) => t.tier_type === "private") || doctorTiers[0])?.price ?? 0);
  const currentSlot = selectedDate && time
    ? slotsOnDate(availability, selectedDate).find(slot => formatAppTime(slot.start_at, "HH:mm") === time)
    : undefined;
  const methodReady = paymentMethodType === "card" ? currentOptions.card : currentOptions.medicalAid && !!activeMedicalAid;
  const summary = bookingSummary({ method: paymentMethodType, privateFee: currentPrivateFee, medicalAid: activeMedicalAid, payoutReady: currentOptions.payoutReady });
  // The summary names the patient, so "Myself" stays a single choice in step 1.
  const patientLabel = forWhom === "self"
    ? (user.user_metadata?.full_name as string | undefined)?.trim() || "You"
    : people.find(p => p.value === forWhom)?.label ?? "You";

  const selectSpecialty = (id: string) => {
    setSelectedSpecialty(id);
    setCountryFilter(""); setCityFilter("");
    if (id && currentDoctor && currentDoctor.specialty_id !== id) setSelectedDoctor("");
  };

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDoctor || !selectedDate || !time || !consentGranted) {
      toast({ variant: "destructive", title: "Please fill all required fields and provide consent" });
      return;
    }

    // Enforce the server-derived payment methods, including payout readiness.
    const selectedDocCheck = doctors.find(d => d.profile_id === selectedDoctor);
    const bookingOptions = bookingOptionsFromDoctor(selectedDocCheck);
    if (!bookingOptions.bookable) {
      toast({ variant: "destructive", title: "Booking coming soon", description: "This doctor has not enabled an online booking payment method yet." });
      return;
    }
    if (paymentMethodType === "card" && !bookingOptions.card) {
      toast({ variant: "destructive", title: "Card payments unavailable", description: "Choose medical aid if offered, or contact the practice." });
      return;
    }
    if (paymentMethodType === "medical_aid" && !bookingOptions.medicalAid) {
      toast({ variant: "destructive", title: "Medical Aid unavailable", description: "This doctor is not currently configured for medical aid bookings." });
      return;
    }
    if (paymentMethodType === "medical_aid" && !activeMedicalAid) {
      toast({ variant: "destructive", title: "Medical aid not approved yet", description: "You can confirm this booking once the doctor approves your medical aid request." });
      return;
    }

    try {
      if (!(window as any).__storePatientConsent) throw new Error("Please review your consent before booking.");
      await (window as any).__storePatientConsent();
    } catch (error: any) {
      toast({ variant: "destructive", title: "Consent required", description: error.message });
      return;
    }

    const selectedDoc = doctors.find(d => d.profile_id === selectedDoctor);
    const chosenSlot = slotsOnDate(availability, selectedDate).find(slot => formatAppTime(slot.start_at, "HH:mm") === time);
    if (!chosenSlot) return;
    const scheduledAt = chosenSlot.start_at;
    const slotDuration = (Date.parse(chosenSlot.end_at) - Date.parse(chosenSlot.start_at)) / 60000;

    setLoading(true);

    const isMedicalAid = paymentMethodType === "medical_aid";
    const cardTier = doctorTiers.find((t: any) => t.tier_type === "private") || doctorTiers[0];
    // Source of truth for what the patient pays = the doctor's listed consultation_fee shown in the UI.
    // Fall back to the private pricing tier only if the doctor has no listed fee.
    const privateFee = selectedDoc?.consultation_fee != null ? Number(selectedDoc.consultation_fee) : (cardTier ? Number(cardTier.price) : 0);
    const fee = isMedicalAid
      ? (activeMedicalAid?.status === "private_requested" ? privateFee : Number(activeMedicalAid?.copayment_amount ?? 0))
      : privateFee;
    const tierType = isMedicalAid ? "medical_aid" : "private";
    // Without a subaccount, medical-aid co-payments/private conversions are paid to the practice directly.
    const medicalAidRoute = medicalAidPaymentRoute({
      status: activeMedicalAid?.status,
      copaymentAmount: activeMedicalAid?.copayment_amount,
      privateFee,
      payoutAccountActive: bookingOptions.payoutReady,
    });
    const payDirectlyToPractice = isMedicalAid && medicalAidRoute === "practice";
    const needsPayment = isMedicalAid ? medicalAidRoute === "card" : fee > 0;

    const { data: apptData, error } = await supabase.from("appointments").insert({
      patient_id: user.id,
      doctor_id: selectedDoctor,
      dependent_id: forWhom === "self" ? null : forWhom,
      scheduled_at: scheduledAt,
      duration_minutes: slotDuration,
      reason: reason.trim() || null,
      status: needsPayment ? "awaiting_payment" : "pending",
      payment_method_type: paymentMethodType,
      pricing_tier_type: tierType,
      pricing_tier_id: isMedicalAid ? null : (cardTier?.id || null),
      medical_aid_request_id: isMedicalAid ? activeMedicalAid?.id || null : null,
    } as any).select("id").single();

    if (error) {
      setLoading(false);
      toast({ variant: "destructive", title: "Booking failed", description: error.message });
      return;
    }

    if (needsPayment) {
      const { data: configData } = await supabase
        .from("site_content")
        .select("value")
        .eq("key", "paystack_config")
        .maybeSingle();

      const payConfig = configData?.value as Record<string, unknown> | null;
      const timing = (payConfig?.payment_timing as string) || "at_booking";

      if (timing === "at_booking") {
        // Derive currency from the doctor's registered country
        const doctorCountry = selectedDoc?.profile?.country || "";
        const currency = getCurrencyCode(doctorCountry);
        // Use production URL for payment callback so Paystack never redirects
        // back to a Capacitor/localhost origin (causes ERR_CONNECTION_REFUSED
        // on Android WebView). Web users are redirected to production too —
        // the dashboard reads the ?reference param and verifies the payment.
        const origin = window.location.origin;
        const isWebProd = /^https?:\/\//i.test(origin) && !/localhost|127\.0\.0\.1|capacitor:|file:/i.test(origin);
        const callbackBase = isWebProd ? origin : "https://doctorsonlining.com";
        const callbackUrl = `${callbackBase}/dashboard`;

        try {
          const { data: payData, error: payError } = await supabase.functions.invoke(
            "paystack-payment",
            {
              body: {
                action: "initialize",
                appointment_id: apptData.id,
                currency,
                email: user.email,
                doctor_id: selectedDoctor,
                callback_url: callbackUrl,
                consultation_type: tierType,
                payment_method: paymentMethodType,
                medical_aid_request_id: isMedicalAid ? activeMedicalAid?.id || null : null,
                transaction_type: paymentMethodType === "medical_aid"
                  ? (activeMedicalAid?.status === "private_requested" ? "medical_aid_private_conversion" : "medical_aid_consultation")
                  : "card_consultation",
              },
            }
          );

          if (payError || payData?.error) {
            setLoading(false);
            toast({
              variant: "destructive",
              title: "Payment initialization failed",
              description: await functionErrorMessage(payError, payData),
            });
            return;
          }

          if (payData?.authorization_url) {
            toast({ title: "Redirecting to payment..." });
            window.location.href = payData.authorization_url;
            return;
          }
        } catch (err: any) {
          setLoading(false);
          toast({
            variant: "destructive",
            title: "Payment error",
            description: err.message || "An unexpected error occurred",
          });
          return;
        }
      }
    }

    // Send confirmation emails (free / no-payment bookings)
    supabase.functions.invoke("send-booking-email", {
      body: { appointment_id: apptData.id, kind: "booking_confirmation" },
    }).catch((err) => console.error("Email send failed:", err));

    setLoading(false);
    toast({
      title: "Appointment booked!",
      description: payDirectlyToPractice
        ? `${activeMedicalAid?.status === "private_requested" ? "Pay the consultation fee" : "Pay the co-payment"} directly to the practice.`
        : `With ${formatDoctorName(selectedDoc?.title, selectedDoc?.profile?.full_name)} on ${format(selectedDate, "yyyy-MM-dd")}`,
    });
    setSelectedDoctor("");
    setSelectedDate(undefined);
    setTime("");
    setReason("");
    onBooked?.();
  };

  if (checkingUnpaid) {
    return (
      <Card>
        <CardContent className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </CardContent>
      </Card>
    );
  }

  const cancelUnpaidAppointments = async () => {
    setLoading(true);
    try {
      const { data: unpaid } = await supabase
        .from("appointments")
        .select("id")
        .eq("patient_id", user.id)
        .eq("status", "awaiting_payment");

      if (unpaid && unpaid.length > 0) {
        for (const appt of unpaid) {
          await supabase
            .from("appointments")
            .update({ status: "cancelled", cancellation_reason: "Incomplete booking cancelled by patient" })
            .eq("id", appt.id);
        }
      }
      setHasUnpaidAppointments(false);
      toast({ title: "Incomplete bookings cancelled", description: "You can now start a new booking." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Error", description: err.message });
    } finally {
      setLoading(false);
    }
  };

  if (hasUnpaidAppointments) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 font-display">
            <Calendar className="h-5 w-5 text-primary" /> Book Appointment
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center gap-4 py-10 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10">
              <Coins className="h-8 w-8 text-destructive" />
            </div>
            <h3 className="text-lg font-semibold text-foreground">Incomplete Booking Found</h3>
            <p className="max-w-md text-sm text-muted-foreground">
              You have an incomplete booking awaiting payment. Cancel it to start a new booking, or complete the payment.
            </p>
            <Button onClick={cancelUnpaidAppointments} disabled={loading} variant="destructive">
              {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Cancel & Start Over
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }


  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 font-display">
          <Calendar className="h-5 w-5 text-primary" /> Book Appointment
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleBook} className="space-y-6">
          {/* Step 1: Who is this for? Each person is listed once. */}
          <div className="space-y-2 rounded-md border border-primary/20 bg-primary/5 p-3">
            <Label id="book-step-who">1. Who is this consultation for?</Label>
            <div role="radiogroup" aria-labelledby="book-step-who" className="flex flex-wrap gap-2">
              {people.map(person => (
                <button key={person.value} type="button" role="radio" aria-checked={forWhom === person.value}
                  onClick={() => setForWhom(person.value)} className={chipClass(forWhom === person.value)}>
                  {person.label}
                </button>
              ))}
            </div>
            {people.length === 1 && (
              <p className="text-xs text-muted-foreground">
                Want to book for a family member? Add them in the <strong>Family</strong> tab first.
              </p>
            )}
          </div>

          {/* Step 2: Doctor, with an optional specialty filter */}
          <div className="space-y-3">
            <Label id="book-step-doctor">2. Choose a doctor</Label>

            {loadingDoctors ? (
              <div className="flex justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              </div>
            ) : doctors.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4">No doctors are available for booking right now. Please check again soon.</p>
            ) : (
              <>
                {specialtyOptions.length > 1 && (
                  <div role="radiogroup" aria-label="Filter by specialty" className="flex flex-wrap gap-2">
                    <button type="button" role="radio" aria-checked={!selectedSpecialty} onClick={() => selectSpecialty("")} className={chipClass(!selectedSpecialty)}>
                      All specialties
                    </button>
                    {specialtyOptions.map(s => (
                      <button key={s.id} type="button" role="radio" aria-checked={selectedSpecialty === s.id}
                        onClick={() => selectSpecialty(s.id)} className={chipClass(selectedSpecialty === s.id)}>
                        {s.name}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder="Search by name..."
                      aria-label="Search doctors by name"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-10"
                    />
                  </div>
                  {countries.length > 1 && (
                    <Select value={countryFilter} onValueChange={(v) => { setCountryFilter(v === "all" ? "" : v); setCityFilter(""); }}>
                      <SelectTrigger className="w-full sm:w-40">
                        <SelectValue placeholder="Country" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Countries</SelectItem>
                        {countries.map(c => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  {cities.length > 1 && (
                    <Select value={cityFilter} onValueChange={(v) => setCityFilter(v === "all" ? "" : v)}>
                      <SelectTrigger className="w-full sm:w-40">
                        <SelectValue placeholder="City" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Cities</SelectItem>
                        {cities.map(c => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                <div className="max-h-72 space-y-2 overflow-y-auto rounded-md border border-border p-2">
                  {filteredDoctors.length === 0 ? (
                    <p className="py-4 text-center text-sm text-muted-foreground">No doctors match your filters.</p>
                  ) : (
                    filteredDoctors.map(doc => {
                      const name = doc.profile?.full_name || "Doctor";
                      const initials = name.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase();
                      const isSelected = selectedDoctor === doc.profile_id;
                      const docCountry = doc.profile?.country || "";
                      return (
                        <div
                          key={doc.profile_id}
                          role="radio"
                          aria-checked={isSelected}
                          tabIndex={0}
                          data-testid={`book-doctor-${doc.profile_id}`}
                          onClick={() => setSelectedDoctor(doc.profile_id)}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedDoctor(doc.profile_id); } }}
                          className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                            isSelected
                              ? "border-primary bg-primary/5 ring-1 ring-primary"
                              : "border-border hover:border-primary/40 hover:bg-muted/30"
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            {doc.profile?.avatar_url ? (
                              <img src={doc.profile.avatar_url} alt={name} className="h-10 w-10 rounded-full object-cover ring-1 ring-border" />
                            ) : (
                              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 ring-1 ring-border">
                                <span className="text-xs font-bold text-primary">{initials}</span>
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-semibold text-foreground truncate">{formatDoctorName(doc.title, name)}</p>
                                {isSelected && <Check className="h-4 w-4 text-primary shrink-0" />}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                {doc.specialty?.name && <span>{doc.specialty.name}</span>}
                                {doc.profile?.city && (
                                  <span className="flex items-center gap-0.5"><MapPin className="h-3 w-3" /> {doc.profile.city}{doc.profile.country ? `, ${doc.profile.country}` : ""}</span>
                                )}
                                {(doc.rating ?? 0) > 0 && (
                                  <span className="flex items-center gap-0.5"><Star className="h-3 w-3 fill-warning text-warning" /> {Number(doc.rating).toFixed(1)} ({doc.total_reviews ?? 0})</span>
                                )}
                                {doc.consultation_fee != null && (
                                  <span className="flex items-center gap-0.5"><Coins className="h-3 w-3" /> {formatCurrency(doc.consultation_fee, docCountry)}</span>
                                )}
                                {(doc.experience_years ?? 0) > 0 && (
                                  <span className="flex items-center gap-0.5"><Clock className="h-3 w-3" /> {doc.experience_years} yrs</span>
                                )}
                              </div>
                              {doc.bio && <p className="mt-1 text-xs text-muted-foreground line-clamp-1">{doc.bio}</p>}
                            </div>
                          </div>
                          {isSelected && (
                            <div className="mt-2 pt-2 border-t border-border">
                              <Link to={`/doctors/${doc.slug || doc.profile_id}`} target="_blank" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                                View full profile <ExternalLink className="h-3 w-3" />
                              </Link>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>

          {/* Step 3: Date & time — availability-aware */}
          {selectedDoctor && (
            <div className="space-y-4">
              <Label>3. Date &amp; time</Label>
              {loadingAvailability ? (
                <div className="flex items-center justify-center gap-2 py-6">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  <span className="text-sm text-muted-foreground">Loading availability...</span>
                </div>
              ) : availability.length === 0 ? (
                <div className="rounded-lg border border-border bg-muted/30 p-4 text-center">
                  <p className="text-sm text-muted-foreground">{availabilityError ? "Unable to load availability. Please select the doctor again to retry." : "No available appointments in the next 15 days. Please choose another doctor or check again later."}</p>
                </div>
              ) : (
                <div className="flex flex-col gap-4 sm:flex-row">
                  <div className="rounded-lg border border-border p-1">
                    <CalendarComponent
                      mode="single"
                      selected={selectedDate}
                      onSelect={(d) => { setSelectedDate(d); setTime(""); }}
                      disabled={isDateDisabled}
                      fromDate={new Date()}
                      className={cn("p-3 pointer-events-auto")}
                    />
                  </div>

                  <div className="flex-1 space-y-2">
                    {selectedDate ? (
                      <>
                        <p className="text-sm font-medium text-foreground">
                          Available slots for <span className="text-primary">{format(selectedDate, "EEE, MMM d")}</span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Times shown in {APP_TIME_ZONE_LABEL}
                        </p>
                        {timeSlots.length === 0 ? (
                          <p className="text-sm text-muted-foreground">No time slots available for this day.</p>
                        ) : (
                          <div className="grid grid-cols-3 gap-2 max-h-56 overflow-y-auto pt-2">
                            {timeSlots.map((slot, idx) => {
                              const isFirst = idx === 0;
                              const [h] = slot.split(":").map(Number);
                              const isPopular = h >= 16; // 4 PM onwards
                              return (
                                <div key={slot} className="relative">
                                  <Button
                                    type="button"
                                    variant={time === slot ? "default" : "outline"}
                                    size="sm"
                                    onClick={() => setTime(slot)}
                                    className={cn("text-xs w-full", time === slot && "ring-2 ring-primary ring-offset-1")}
                                  >
                                    {formatSlotTime(slot)}
                                  </Button>
                                  {isFirst && (
                                    <div className="absolute -top-2 -right-1 bg-primary text-primary-foreground text-xs font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap">
                                      Next
                                    </div>
                                  )}
                                  {isPopular && !isFirst && (
                                    <div className="absolute -top-2 -right-1 bg-warning text-warning-foreground text-xs font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap">
                                      Popular
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-border p-6">
                        <p className="text-sm text-muted-foreground text-center">
                          ← Select a highlighted date to see available time slots
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 4: Payment method — only after a slot is chosen */}
          {selectedDoctor && currentSlot && (
            <div className="space-y-3">
              <Label id="book-step-payment">4. Payment method</Label>
              <div role="radiogroup" aria-labelledby="book-step-payment" className={cn("grid gap-2", currentOptions.card && currentOptions.medicalAid ? "sm:grid-cols-2" : "sm:grid-cols-1")}>
                {currentOptions.card && (
                  <button type="button" role="radio" aria-checked={paymentMethodType === "card"} onClick={() => setPaymentMethodType("card")}
                    className={cn("text-left rounded-lg border p-3 transition-colors", paymentMethodType === "card" ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:border-primary/40")}>
                    <p className="font-semibold text-sm">Card Payment</p>
                    <p className="text-xs text-muted-foreground">Pay now with card. Instant confirmation.</p>
                  </button>
                )}
                {/* Offered only when the doctor has at least one supported scheme set up. */}
                {currentOptions.medicalAid && (
                  <button type="button" role="radio" aria-checked={paymentMethodType === "medical_aid"} onClick={() => setPaymentMethodType("medical_aid")}
                    className={cn("text-left rounded-lg border p-3 transition-colors", paymentMethodType === "medical_aid" ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:border-primary/40")}>
                    <p className="font-semibold text-sm">Medical Aid</p>
                    <p className="text-xs text-muted-foreground">Submit your medical aid details for the doctor to approve.</p>
                  </button>
                )}
              </div>

              {paymentMethodType === "medical_aid" && currentOptions.medicalAid && (
                <MedicalAidPanel
                  patientId={user.id}
                  doctorId={selectedDoctor}
                  dependentId={forWhom === "self" ? null : forWhom}
                  currencySymbol={getCurrencySymbol(currentCountry || "South Africa")}
                  doctorCountry={currentCountry}
                  onActiveRequestChange={setActiveMedicalAid}
                />
              )}
            </div>
          )}

          {/* Step 5: Summary, consent and payment */}
          {selectedDoctor && currentSlot && methodReady && (
            <div className="space-y-4">
              <Label>5. Summary</Label>
              <div className="space-y-2">
                <Label className="flex items-center justify-between text-sm font-normal text-muted-foreground">
                  <span>Reason for visit</span><span className="text-xs">Optional</span>
                </Label>
                <SuggestionChips
                  suggestions={COMMON_REASONS}
                  onSelect={(v) => setReason((prev) => {
                    if (prev.toLowerCase().includes(v.toLowerCase())) return prev;
                    return prev ? `${prev}, ${v}` : v;
                  })}
                  activeValues={reason.split(",").map(s => s.trim()).filter(Boolean)}
                  label="Quick select a common reason"
                />
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Or describe your symptoms..." maxLength={500} />
              </div>
              <BookingSummaryCard
                doctorName={formatDoctorName(currentDoctor?.title, currentDoctor?.profile?.full_name)}
                patientName={patientLabel}
                startAt={currentSlot.start_at}
                summary={summary}
                doctorCountry={currentCountry}
              />
              <ConsentCheckboxes userId={user.id} onConsentGiven={handleConsentChange} />
              <Button type="submit" disabled={loading || !consentGranted} className="w-full gap-2 gradient-primary border-0 text-primary-foreground sm:w-auto">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calendar className="h-4 w-4" />}
                {summary.payTo === "online" ? `Pay ${formatCurrency(summary.total, currentCountry)}` : "Confirm booking"}
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
};

export default BookAppointment;

import { formatDoctorName } from "@/lib/doctorName";
import { useEffect, useState, lazy, Suspense } from "react";
import { hasDoctorAccount } from "@/lib/doctorAccount";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, LayoutDashboard, Calendar, Clock, Stethoscope, WalletCards, ShieldCheck, FileText, Users, MoreHorizontal } from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { usePayoutSummary } from "@/hooks/usePayoutSummary";
import { earningsViews } from "@/lib/payoutTarget";
import DoctorProfile from "@/components/doctor/DoctorProfile";
import AvailabilityManager from "@/components/doctor/AvailabilityManager";
import PricingTiers from "@/components/doctor/PricingTiers";
import DoctorAppointments from "@/components/doctor/DoctorAppointments";
import DoctorOverview from "@/components/doctor/DoctorOverview";
// Lazy-load heavy / less-frequented tabs
const DoctorBilling = lazy(() => import("@/components/doctor/DoctorBilling"));
const DoctorWellnessPlus = lazy(() => import("@/components/doctor/DoctorWellnessPlus"));
const DoctorWallet = lazy(() => import("@/components/doctor/DoctorWallet"));
const DoctorPrescriptions = lazy(() => import("@/components/doctor/DoctorPrescriptions"));
const PrescriptionTemplates = lazy(() => import("@/components/doctor/PrescriptionTemplates"));
const DoctorMedicalAids = lazy(() => import("@/components/doctor/DoctorMedicalAids"));
const DoctorMedicalAidRequests = lazy(() => import("@/components/doctor/DoctorMedicalAidRequests"));
const PracticeCalendar = lazy(() => import("@/components/calendar/PracticeCalendar"));
const DoctorProfileChanges = lazy(() => import("@/components/doctor/DoctorProfileChanges"));
const AssignedPatients = lazy(() => import("@/components/doctor/AssignedPatients"));
const PracticePatients = lazy(() => import("@/components/doctor/PracticePatients"));
const ReferralCenter = lazy(() => import("@/components/referrals/ReferralCenter"));
const DoctorPracticeServices = lazy(() => import("@/components/doctor/DoctorPracticeServices"));
import PracticeDashboardCard from "@/components/doctor/PracticeDashboardCard";
const PracticeStructureCard = lazy(() => import("@/components/doctor/PracticeStructureCard"));
import { attachPendingReferral } from "@/lib/referral";
import SectionToggle from "@/components/doctor/SectionToggle";
import AcceptingBookingsCard from "@/components/doctor/AcceptingBookingsCard";
import AcceptedPaymentMethodsCard from "@/components/doctor/AcceptedPaymentMethodsCard";
import { DOCTOR_TABS, resolveDoctorTab, type DoctorTabId } from "@/lib/doctorDashboardTabs";

const TAB_ICONS: Record<DoctorTabId, typeof Calendar> = {
  today: LayoutDashboard, appointments: Calendar, patients: Users, prescriptions: FileText, schedule: Clock,
  earnings: WalletCards, "medical-aid": ShieldCheck, profile: Stethoscope, more: MoreHorizontal,
};

const TabFallback = () => (
  <div className="flex items-center justify-center py-12" role="status" aria-label="Loading">
    <Loader2 className="h-6 w-6 animate-spin text-primary" />
  </div>
);

const DoctorDashboard = () => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isDoctor, setIsDoctor] = useState(false);
  const [params, setParams] = useSearchParams();
  const [doctorDisplayName, setDoctorDisplayName] = useState("Doctor");
  const [doctorCountry, setDoctorCountry] = useState<string | null>(null);
  const navigate = useNavigate();
  const { data: payout } = usePayoutSummary(user?.id);

  useEffect(() => {
    const checkAuth = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate("/login"); return; }

      setUser(session.user);

      // Check doctor role
      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", session.user.id)
        .eq("role", "doctor");

      if (!(await hasDoctorAccount(session.user.id, roles))) {
        navigate("/dashboard"); // Redirect patients to patient dashboard
        return;
      }

      // Ensure doctor record exists
      const { data: doctorRecord } = await supabase
        .from("doctors")
        .select("id, title")
        .eq("profile_id", session.user.id)
        .single();

      if (!doctorRecord) {
        // Auto-create doctor record
        await supabase.from("doctors").insert({ profile_id: session.user.id });
      }

      // Fetch doctor's country from profile
      const { data: profileData } = await supabase
        .from("profiles")
        .select("country, full_name")
        .eq("id", session.user.id)
        .single();

      setDoctorDisplayName(formatDoctorName(doctorRecord?.title, profileData?.full_name));
      if (profileData?.country) {
        setDoctorCountry(profileData.country);
      }

      setIsDoctor(true);
      setLoading(false);
      void attachPendingReferral();
    };

    checkAuth();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) navigate("/login");
    });

    return () => subscription.unsubscribe();
  }, [navigate]);

  if (loading || !user || !isDoctor) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const { tab: activeTab, view: legacyView } = resolveDoctorTab(params.get("tab"));
  const view = params.get("view") || legacyView;
  // Old tab names (from saved links and older buttons) still land on the right tab.
  const go = (tab: string, nextView?: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    const target = resolveDoctorTab(tab);
    next.set("tab", target.tab);
    const v = nextView ?? target.view;
    if (v) next.set("view", v); else next.delete("view");
    return next;
  });
  const setView = (value: string) => go(activeTab, value);
  const pick = (allowed: string[]) => (view && allowed.includes(view) ? view : allowed[0]);

  const appointmentsView = pick(["list", "calendar"]);
  const patientsView = pick(["online", "in-person"]);
  const prescriptionsView = pick(["history", "templates"]);
  const earningsOptions = earningsViews(payout);
  const earningsView = pick(earningsOptions.map(o => o.value));
  const profileView = pick(["details", "changes", "practice"]);
  const moreView = pick(["referrals", "services", "wellness"]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="container mx-auto flex-1 px-4 py-8">
        <div className="mb-6">
          <h1 className="font-display text-3xl font-bold text-foreground">Doctor Dashboard</h1>
          <p className="text-muted-foreground">Welcome back, {doctorDisplayName}</p>
        </div>

        <Tabs value={activeTab} onValueChange={(tab) => go(tab)} className="space-y-6">
          <TabsList className="flex h-auto flex-wrap gap-1 p-1">
            {DOCTOR_TABS.map(({ id, label }) => {
              const Icon = TAB_ICONS[id];
              return (
                <TabsTrigger key={id} value={id} className="gap-1.5">
                  <Icon className="h-4 w-4" /> {label}
                </TabsTrigger>
              );
            })}
          </TabsList>

          <TabsContent value="today">
            <DoctorOverview user={user} doctorCountry={doctorCountry} onNavigateTab={go} />
          </TabsContent>

          <TabsContent value="appointments" className="space-y-4">
            <SectionToggle label="Appointments view" value={appointmentsView} onChange={setView}
              options={[{ value: "list", label: "List" }, { value: "calendar", label: "Calendar" }]} />
            {appointmentsView === "list" ? (
              <DoctorAppointments user={user} />
            ) : (
              <Suspense fallback={<TabFallback />}>
                <PracticeCalendar user={user} doctorId={user.id} canManage />
              </Suspense>
            )}
          </TabsContent>

          <TabsContent value="patients" className="space-y-4">
            <SectionToggle label="Patient type" value={patientsView} onChange={setView}
              options={[{ value: "online", label: "Online" }, { value: "in-person", label: "In-person" }]} />
            <p className="text-sm text-muted-foreground">
              {patientsView === "online"
                ? "Online patients have a Doctors Onlining account and have been assigned to you. You can open the health details they shared."
                : "In-person patients are people you see at your practice. You add them yourself, and they may not have an online account."}
            </p>
            <Suspense fallback={<TabFallback />}>
              {patientsView === "online" ? <AssignedPatients user={user} /> : <PracticePatients user={user} />}
            </Suspense>
          </TabsContent>

          <TabsContent value="prescriptions" className="space-y-4">
            <SectionToggle label="Prescriptions view" value={prescriptionsView} onChange={setView}
              options={[{ value: "history", label: "History" }, { value: "templates", label: "Templates" }]} />
            <Suspense fallback={<TabFallback />}>
              {prescriptionsView === "history" ? <DoctorPrescriptions user={user} /> : <PrescriptionTemplates user={user} />}
            </Suspense>
          </TabsContent>

          <TabsContent value="schedule" className="space-y-6">
            <AcceptingBookingsCard userId={user.id} />
            <AvailabilityManager user={user} />
            <PricingTiers user={user} doctorCountry={doctorCountry} scope="fees" />
          </TabsContent>

          <TabsContent value="earnings" className="space-y-4">
            <SectionToggle label="Earnings and payouts view" value={earningsView} onChange={setView}
              options={earningsOptions} />
            <Suspense fallback={<TabFallback />}>
              {earningsView === "wallet" && <DoctorWallet user={user} doctorCountry={doctorCountry} />}
              {earningsView === "bank" && <DoctorBilling user={user} />}
              {earningsView === "payouts" && <PracticeStructureCard user={user} />}
            </Suspense>
          </TabsContent>

          <TabsContent value="medical-aid" className="space-y-6">
            <AcceptedPaymentMethodsCard userId={user.id} />
            <PricingTiers user={user} doctorCountry={doctorCountry} scope="medical_aid" />
            <Suspense fallback={<TabFallback />}>
              <DoctorMedicalAids user={user} />
              <DoctorMedicalAidRequests user={user} />
            </Suspense>
          </TabsContent>

          <TabsContent value="profile" className="space-y-4">
            <SectionToggle label="Profile view" value={profileView} onChange={setView}
              options={[{ value: "details", label: "Profile & documents" }, { value: "changes", label: "Change requests" }, { value: "practice", label: "Practice" }]} />
            {profileView === "details" && <DoctorProfile user={user} />}
            {profileView === "changes" && (
              <Suspense fallback={<TabFallback />}><DoctorProfileChanges user={user} /></Suspense>
            )}
            {profileView === "practice" && (
              <PracticeDashboardCard userId={user.id} onJoinPractice={() => go("earnings", "payouts")} />
            )}
          </TabsContent>

          <TabsContent value="more" className="space-y-4">
            <SectionToggle label="More" value={moreView} onChange={setView}
              options={[{ value: "referrals", label: "Referrals" }, { value: "services", label: "Practice Services" }, { value: "wellness", label: "Wellness+" }]} />
            <Suspense fallback={<TabFallback />}>
              {moreView === "referrals" && <ReferralCenter user={user} />}
              {moreView === "services" && <DoctorPracticeServices user={user} />}
              {moreView === "wellness" && <DoctorWellnessPlus />}
            </Suspense>
          </TabsContent>
        </Tabs>
      </main>
      <Footer />
    </div>
  );
};

export default DoctorDashboard;

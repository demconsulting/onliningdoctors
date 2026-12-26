import { formatCurrency } from "@/lib/currency";
import { lazy, Suspense, useEffect, useState, useCallback } from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, User, Calendar, FileText, HeartPulse, Users, Gift, ShieldCheck } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { User as SupaUser } from "@supabase/supabase-js";
import AppointmentList from "@/components/patient/AppointmentList";
import ReviewPromptBanner from "@/components/patient/ReviewPromptBanner";
import PracticePatientLinkPrompt from "@/components/patient/PracticePatientLinkPrompt";
import IdentityVerificationCard from "@/components/patient/IdentityVerificationCard";
import PatientIdentityDialog from "@/components/patient/PatientIdentityDialog";
import { attachPendingReferral } from "@/lib/referral";

const BookAppointment = lazy(() => import("@/components/patient/BookAppointment"));
const FamilyMembers = lazy(() => import("@/components/patient/FamilyMembers"));
const ProfileEdit = lazy(() => import("@/components/patient/ProfileEdit"));
const MedicalInfo = lazy(() => import("@/components/patient/MedicalInfo"));
const DocumentUpload = lazy(() => import("@/components/patient/DocumentUpload"));
const MedicalAidDetails = lazy(() => import("@/components/patient/MedicalAidDetails"));
const ConsentSettings = lazy(() => import("@/components/patient/ConsentSettings"));
const ReferralCenter = lazy(() => import("@/components/referrals/ReferralCenter"));

const TabFallback = () => (
  <div className="flex justify-center py-10" role="status" aria-label="Loading section">
    <Loader2 className="h-6 w-6 animate-spin text-primary" />
  </div>
);

const Dashboard = () => {
  const [user, setUser] = useState<SupaUser | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const preselectDoctorId = searchParams.get("doctor");
  const [activeTab, setActiveTab] = useState(searchParams.get("tab") || "appointments");
  const [appointmentsRefreshKey, setAppointmentsRefreshKey] = useState(0);
  // A booking link opened while the dashboard is already showing still switches to the Book tab.
  const requestedTab = searchParams.get("tab");
  useEffect(() => { if (requestedTab) setActiveTab(requestedTab); }, [requestedTab]);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [identityRefreshKey, setIdentityRefreshKey] = useState(0);

  const { toast } = useToast();

  // Verify payment on return from Paystack
  const verifyPayment = useCallback(async () => {
    const ref = searchParams.get("reference") || searchParams.get("trxref");
    if (!ref) return;

    // Clean up URL
    searchParams.delete("reference");
    searchParams.delete("trxref");
    setSearchParams(searchParams, { replace: true });

    try {
      const { data, error } = await supabase.functions.invoke("paystack-payment", {
        body: { action: "verify", reference: ref },
      });

      if (error || data?.error) {
        toast({ variant: "destructive", title: "Payment verification failed", description: data?.error || error?.message });
      } else if (data?.status === "success") {
        toast({ title: "Payment successful!", description: `${formatCurrency(data.amount, data.currency)} paid via ${data.channel}` });
        setActiveTab("appointments");
        setAppointmentsRefreshKey((k) => k + 1);

      } else {
        toast({ variant: "destructive", title: "Payment not completed", description: "Please try again or contact support." });
      }
    } catch (err: any) {
      toast({ variant: "destructive", title: "Verification error", description: err.message });
    }
  }, [searchParams, setSearchParams, toast]);

  useEffect(() => {
    const loginRedirect = () => {
      const here = `${location.pathname}${location.search}`;
      navigate(`/login?redirect=${encodeURIComponent(here)}`, { replace: true });
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) loginRedirect();
      else setUser(session.user);
      setLoading(false);
    });
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) loginRedirect();
      else setUser(session.user);
      setLoading(false);
    });
    return () => subscription.unsubscribe();
  }, [navigate, location.pathname, location.search]);

  // Verify payment & attach referral after auth is ready
  useEffect(() => {
    if (user) {
      verifyPayment();
      void attachPendingReferral();
    }
  }, [user, verifyPayment]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="container mx-auto flex-1 px-3 py-4 sm:px-4 sm:py-8">
        <div className="mb-4 sm:mb-6">
          <h1 className="font-display text-2xl font-bold text-foreground sm:text-3xl">Patient Dashboard</h1>
          <p className="truncate text-sm text-muted-foreground sm:text-base">
            Welcome back, {user.user_metadata?.full_name || user.email}
          </p>
        </div>

        <ReviewPromptBanner user={user} onSwitchToAppointments={() => setActiveTab("appointments")} />
        <PracticePatientLinkPrompt user={user} />
        <div className="mb-4 sm:mb-6">
          <IdentityVerificationCard
            user={user}
            onVerifyIdentity={() => setIdentityOpen(true)}
            refreshKey={identityRefreshKey}
          />
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4 sm:space-y-6">
          {/* Mobile: 3-col wrapping grid (2 rows) — no horizontal scroll. Desktop: single row. */}
          <TabsList className="grid h-auto w-full grid-cols-3 gap-1 sm:grid-cols-4 lg:grid-cols-9">
            <TabsTrigger value="appointments" className="gap-1.5 whitespace-nowrap">
              <Calendar className="h-4 w-4" /> <span className="truncate">Appointments</span>
            </TabsTrigger>
            <TabsTrigger value="book" className="gap-1.5 whitespace-nowrap">
              <Calendar className="h-4 w-4" /> Book
            </TabsTrigger>
            <TabsTrigger value="family" className="gap-1.5 whitespace-nowrap">
              <Users className="h-4 w-4" /> Family
            </TabsTrigger>
            <TabsTrigger value="profile" className="gap-1.5 whitespace-nowrap">
              <User className="h-4 w-4" /> Profile
            </TabsTrigger>
            <TabsTrigger value="medical" className="gap-1.5 whitespace-nowrap">
              <HeartPulse className="h-4 w-4" /> Medical
            </TabsTrigger>
            <TabsTrigger value="medical-aid" className="gap-1.5 whitespace-nowrap">
              <ShieldCheck className="h-4 w-4" /> <span className="truncate">Medical Aid</span>
            </TabsTrigger>
            <TabsTrigger value="documents" className="gap-1.5 whitespace-nowrap">
              <FileText className="h-4 w-4" /> <span className="truncate">Documents</span>
            </TabsTrigger>
            <TabsTrigger value="referrals" className="gap-1.5 whitespace-nowrap">
              <Gift className="h-4 w-4" /> Referrals
            </TabsTrigger>
            <TabsTrigger value="settings">Settings</TabsTrigger>
          </TabsList>

          <TabsContent value="appointments">
            <AppointmentList key={appointmentsRefreshKey} user={user} />
          </TabsContent>

          <TabsContent value="book">
            <Suspense fallback={<TabFallback />}>
              <BookAppointment user={user} preselectDoctorId={preselectDoctorId} preselectAt={searchParams.get("at")} preselectMethod={searchParams.get("method")} onBooked={() => setActiveTab("appointments")} />
            </Suspense>
          </TabsContent>
          <TabsContent value="family">
            <Suspense fallback={<TabFallback />}>
              <FamilyMembers user={user} />
            </Suspense>
          </TabsContent>
          <TabsContent value="profile">
            <Suspense fallback={<TabFallback />}>
              <ProfileEdit user={user} onVerifyIdentity={() => setIdentityOpen(true)} />
            </Suspense>
          </TabsContent>
          <TabsContent value="medical">
            <Suspense fallback={<TabFallback />}>
              <MedicalInfo user={user} />
            </Suspense>
          </TabsContent>
          <TabsContent value="medical-aid">
            <Suspense fallback={<TabFallback />}>
              <MedicalAidDetails user={user} />
            </Suspense>
          </TabsContent>
          <TabsContent value="documents">
            <Suspense fallback={<TabFallback />}>
              <DocumentUpload user={user} />
            </Suspense>
          </TabsContent>
          <TabsContent value="settings"><Suspense fallback={<TabFallback />}><ConsentSettings userId={user.id} /></Suspense></TabsContent>
          <TabsContent value="referrals">
            <Suspense fallback={<TabFallback />}>
              <ReferralCenter user={user} />
            </Suspense>
          </TabsContent>
        </Tabs>
      </main>
      <PatientIdentityDialog
        user={user}
        open={identityOpen}
        onOpenChange={setIdentityOpen}
        onSubmitted={() => setIdentityRefreshKey((key) => key + 1)}
      />
      <Footer />
    </div>
  );
};

export default Dashboard;

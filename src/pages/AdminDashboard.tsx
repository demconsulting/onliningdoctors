import { lazy, Suspense, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import AdminSidebar from "@/components/admin/AdminSidebar";
import { Loader2 } from "lucide-react";
import { RESOURCES } from "@/components/admin/nalavation/resourceConfig";


// Map of section key -> dynamic import factory. Used to both lazy-mount and
// to prefetch the chunk on sidebar hover so clicks feel instant.
const loaders: Record<string, () => Promise<{ default: React.ComponentType }>> = {
  "users": () => import("@/components/admin/AdminUsers"),
  "appointments": () => import("@/components/admin/AdminAppointments"),
  "reviews": () => import("@/components/admin/AdminReviews"),
  "consultation-outcomes": () => import("@/components/admin/AdminConsultationOutcomes"),
  "specialties": () => import("@/components/admin/AdminSpecialties"),
  "contacts": () => import("@/components/admin/AdminContacts"),
  "faqs": () => import("@/components/admin/AdminFaqs"),
  "hero": () => import("@/components/admin/AdminHero"),
  "stats": () => import("@/components/admin/AdminStats"),
  "audit-logs": () => import("@/components/admin/AdminAuditLogs"),
  "medical-audit": () => import("@/components/admin/AdminMedicalAuditLogs"),
  "doctor-verification": () => import("@/components/admin/AdminDoctorVerification"),
  "site-settings": () => import("@/components/admin/AdminSiteSettings"),
  "why-choose": () => import("@/components/admin/AdminWhyChoose"),
  "find-doctor": () => import("@/components/admin/AdminFindDoctor"),
  "doctor-cta": () => import("@/components/admin/AdminDoctorCTA"),
  "footer": () => import("@/components/admin/AdminFooter"),
  "branding": () => import("@/components/admin/AdminBranding"),
  "section-order": () => import("@/components/admin/AdminSectionOrder"),
  "payment-config": () => import("@/components/admin/AdminPaymentConfig"),
  "payments": () => import("@/components/admin/AdminPayments"),
  "payouts": () => import("@/components/admin/AdminPayouts"),
  "fee-history": () => import("@/components/admin/AdminFeeHistory"),
  "demo-data": () => import("@/components/admin/AdminDemoData"),
  "ai-assistant": () => import("@/components/admin/AdminAIAssistant"),
  "countries": () => import("@/components/admin/AdminCountries"),
  "legal-documents": () => import("@/components/admin/AdminLegalDocuments"),
  "consultation-categories": () => import("@/components/admin/AdminConsultationCategories"),
  "financial-settings": () => import("@/components/admin/AdminFinancialSettings"),
  "email-test": () => import("@/components/admin/AdminEmailTest"),
  "founding-doctors": () => import("@/components/admin/AdminFoundingDoctors"),
  "doctor-onboarding": () => import("@/components/admin/AdminDoctorOnboarding"),
  "storage-usage": () => import("@/components/admin/AdminStorageUsage"),
  "brand-assets": () => import("@/components/admin/AdminBrandAssets"),
  "profile-reviews": () => import("@/components/admin/AdminDoctorProfileReviews"),
  "reminder-center": () => import("@/components/admin/AdminDoctorReminderCenter"),
  "financial-management": () => import("@/components/admin/AdminFinancialManagement"),
  "practice-patients": () => import("@/components/admin/AdminPracticePatients"),
  "recruitment-crm": () => import("@/components/admin/recruitment/AdminRecruitmentCRM"),
  "referrals": () => import("@/components/admin/referrals/AdminReferralsCenter"),
  "patient-id-verification": () => import("@/components/admin/AdminPatientDocuments"),
  "practices": () => import("@/components/admin/AdminPracticesClinicians"),
  "nalavation-overview": () => import("@/components/admin/nalavation/NalavationOverview"),
  "nala-payment-config": () => import("@/components/admin/AdminPaymentConfig"),
  "nala-payments": () => import("@/components/admin/nalavation/NalavationPayments"),
  "nala-revenue": () => import("@/components/admin/nalavation/NalavationRevenue"),
};


export const prefetchAdminSection = (key: string) => {
  if (loaders[key]) { loaders[key](); return; }
  if (RESOURCES[key]) import("@/components/admin/nalavation/ResourceManager");
};

const AdminUsers = lazy(loaders["users"]);

const AdminAppointments = lazy(loaders["appointments"]);
const AdminReviews = lazy(loaders["reviews"]);
const AdminConsultationOutcomes = lazy(loaders["consultation-outcomes"]);
const AdminSpecialties = lazy(loaders["specialties"]);
const AdminContacts = lazy(loaders["contacts"]);
const AdminFaqs = lazy(loaders["faqs"]);
const AdminHero = lazy(loaders["hero"]);
const AdminStats = lazy(loaders["stats"]);
const AdminAuditLogs = lazy(loaders["audit-logs"]);
const AdminMedicalAuditLogs = lazy(loaders["medical-audit"]);
const AdminDoctorVerification = lazy(loaders["doctor-verification"]);
const AdminSiteSettings = lazy(loaders["site-settings"]);
const AdminWhyChoose = lazy(loaders["why-choose"]);
const AdminFindDoctor = lazy(loaders["find-doctor"]);
const AdminDoctorCTA = lazy(loaders["doctor-cta"]);
const AdminFooter = lazy(loaders["footer"]);
const AdminBranding = lazy(loaders["branding"]);
const AdminSectionOrder = lazy(loaders["section-order"]);
const AdminPaymentConfig = lazy(() => import("@/components/admin/AdminPaymentConfig"));
const AdminPayments = lazy(loaders["payments"]);
const AdminPayouts = lazy(loaders["payouts"]);
const AdminAIAssistant = lazy(loaders["ai-assistant"]);
const AdminCountries = lazy(loaders["countries"]);
const AdminLegalDocuments = lazy(loaders["legal-documents"]);
const AdminConsultationCategories = lazy(loaders["consultation-categories"]);
const AdminFinancialSettings = lazy(loaders["financial-settings"]);
const AdminFeeHistory = lazy(loaders["fee-history"]);
const AdminDemoData = lazy(loaders["demo-data"]);
const AdminEmailTest = lazy(loaders["email-test"]);
const AdminFoundingDoctors = lazy(loaders["founding-doctors"]);
const AdminDoctorOnboarding = lazy(loaders["doctor-onboarding"]);
const AdminStorageUsage = lazy(loaders["storage-usage"]);
const AdminBrandAssets = lazy(loaders["brand-assets"]);
const AdminDoctorProfileReviews = lazy(loaders["profile-reviews"]);
const AdminDoctorReminderCenter = lazy(loaders["reminder-center"]);
const AdminFinancialManagement = lazy(loaders["financial-management"]);
const AdminPracticePatients = lazy(loaders["practice-patients"]);
const AdminRecruitmentCRM = lazy(loaders["recruitment-crm"]);
const AdminReferralsCenter = lazy(loaders["referrals"]);
const AdminPatientDocuments = lazy(loaders["patient-id-verification"]);
const AdminPractices = lazy(loaders["practices"]);
const NalavationOverview = lazy(loaders["nalavation-overview"]);
const NalavationPayments = lazy(loaders["nala-payments"]);
const NalavationRevenue = lazy(loaders["nala-revenue"]);
const ResourceManager = lazy(() => import("@/components/admin/nalavation/ResourceManager"));



const SectionFallback = () => (
  <div className="flex justify-center py-10" role="status" aria-label="Loading admin section">
    <Loader2 className="h-6 w-6 animate-spin text-primary" />
  </div>
);

const AdminDashboard = () => {
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const initialSection = (typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("section")
    : null) || "hero";
  const [activeSection, setActiveSection] = useState(initialSection);
  const navigate = useNavigate();

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate("/login"); return; }

      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", session.user.id)
        .in("role", ["admin", "super_admin", "platform_admin"]);

      if (!roles || roles.length === 0) {
        navigate("/"); // Not admin
        return;
      }

      setIsAdmin(true);
      setLoading(false);
    };
    init();
  }, [navigate]);

  if (loading || !isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const renderSection = () => {
    if (activeSection === "nala-payment-config") return <AdminPaymentConfig context="nalavation" />;
    const resource = RESOURCES[activeSection];
    if (resource) return <ResourceManager def={resource} />;
    switch (activeSection) {

      case "section-order": return <AdminSectionOrder />;
      case "branding": return <AdminBranding />;
      case "hero": return <AdminHero />;
      case "stats": return <AdminStats />;
      case "why-choose": return <AdminWhyChoose />;
      case "find-doctor": return <AdminFindDoctor />;
      case "doctor-cta": return <AdminDoctorCTA />;
      case "footer": return <AdminFooter />;
      case "users": return <AdminUsers />;
      case "appointments": return <AdminAppointments />;
      case "reviews": return <AdminReviews />;
      case "consultation-outcomes": return <AdminConsultationOutcomes />;
      case "specialties": return <AdminSpecialties />;
      case "contacts": return <AdminContacts />;
      case "faqs": return <AdminFaqs />;
      case "consultation-categories": return <AdminConsultationCategories />;
      case "payment-config": return <AdminPaymentConfig />;
      case "financial-settings": return <AdminFinancialSettings />;
      case "payments": return <AdminPayments />;
      case "payouts": return <AdminPayouts />;
      case "fee-history": return <AdminFeeHistory />;
      case "demo-data": return <AdminDemoData />;
      case "countries": return <AdminCountries />;
      case "legal-documents": return <AdminLegalDocuments />;
      case "ai-assistant": return <AdminAIAssistant />;
      case "audit-logs": return <AdminAuditLogs />;
      case "medical-audit": return <AdminMedicalAuditLogs />;
      case "doctor-verification": return <AdminDoctorVerification />;
      case "site-settings": return <AdminSiteSettings />;
      case "email-test": return <AdminEmailTest />;
      case "founding-doctors": return <AdminFoundingDoctors />;
      case "doctor-onboarding": return <AdminDoctorOnboarding />;
      case "storage-usage": return <AdminStorageUsage />;
      case "brand-assets": return <AdminBrandAssets />;
      case "profile-reviews": return <AdminDoctorProfileReviews />;
      case "reminder-center": return <AdminDoctorReminderCenter />;
      case "financial-management": return <AdminFinancialManagement />;
      case "practice-patients": return <AdminPracticePatients />;
      case "recruitment-crm": return <AdminRecruitmentCRM />;
      case "referrals": return <AdminReferralsCenter />;
      case "patient-id-verification": return <AdminPatientDocuments />;
      case "practices": return <AdminPractices />;
      case "nalavation-overview": return <NalavationOverview />;
      case "nala-payment-config": return <AdminPaymentConfig context="nalavation" />;
      case "nala-payments": return <NalavationPayments />;
      case "nala-revenue": return <NalavationRevenue />;

      default: return <AdminHero />;

    }
  };

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full">
        <AdminSidebar activeSection={activeSection} onSectionChange={setActiveSection} />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-14 flex items-center border-b border-border px-4 bg-card/80 backdrop-blur-lg">
            <SidebarTrigger className="mr-3" />
            <h1 className="font-display text-lg font-bold text-foreground capitalize truncate">{activeSection}</h1>
          </header>
          <main className="flex-1 p-4 md:p-6 min-w-0 overflow-x-auto">
            <Suspense fallback={<SectionFallback />}>{renderSection()}</Suspense>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
};

export default AdminDashboard;

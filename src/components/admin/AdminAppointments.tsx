import { loadDoctorTitles } from "@/lib/doctorTitles";
import { formatDoctorName } from "@/lib/doctorName";
import { formatAppTime } from "@/lib/datetime";
import { appointmentStatus, cancellationReasonText, cancelledByLabel, statusBadgeClass } from "@/lib/appointmentStatus";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isDemoTransaction, loadDemoRecordsOrNone, NO_DEMO_RECORDS } from "@/lib/demoRecords";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calendar, Loader2 } from "lucide-react";
import { format } from "date-fns";

const AdminAppointments = () => {
  const [appointments, setAppointments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [demo, setDemo] = useState(NO_DEMO_RECORDS);

  useEffect(() => {
    loadDemoRecordsOrNone().then(setDemo);
    // Admin can view appointments through doctor_id or patient_id if they have those roles
    // For full admin access, we'd need a security definer function
    supabase
      .from("appointments")
      .select("*, patient:profiles!appointments_patient_id_fkey(full_name), doctor:profiles!appointments_doctor_id_fkey(full_name)")
      .order("scheduled_at", { ascending: false })
      .limit(100)
      .then(async ({ data }) => {
        if (data) {
          const titles = await loadDoctorTitles([...new Set(data.map(a => a.doctor_id))]);
          setAppointments(data.map(a => ({ ...a, doctor: { ...a.doctor, full_name: formatDoctorName(titles.get(a.doctor_id), a.doctor?.full_name) } })));
        }
        setLoading(false);
      });
  }, []);

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 font-display">
          <Calendar className="h-5 w-5 text-primary" /> Appointments ({appointments.filter((a) => !isDemoTransaction(a, demo)).length})
          {appointments.some((a) => isDemoTransaction(a, demo)) && (
            <span className="text-sm font-normal text-muted-foreground">
              + {appointments.filter((a) => isDemoTransaction(a, demo)).length} demo
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-muted-foreground">
                <th className="pb-2 pr-4">Patient</th>
                <th className="pb-2 pr-4">Doctor</th>
                <th className="pb-2 pr-4">Date</th>
                <th className="pb-2 pr-4">Status</th>
                <th className="pb-2">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {appointments.map((a) => (
                <tr key={a.id} className="text-foreground">
                  <td className="py-2 pr-4">
                    {a.patient?.full_name || "—"}
                    {isDemoTransaction(a, demo) && <Badge variant="outline" className="ml-2 border-blue-600 text-blue-600">DEMO</Badge>}
                  </td>
                  <td className="py-2 pr-4">{formatDoctorName(undefined, a.doctor?.full_name)}</td>
                  <td className="py-2 pr-4 text-muted-foreground">{formatAppTime(new Date(a.scheduled_at), "MMM d, yyyy h:mm a")}</td>
                  <td className="py-2 pr-4">
                    {(() => { const shown = appointmentStatus(a); return <Badge variant="outline" className={statusBadgeClass(shown.tone)}>{shown.label}</Badge>; })()}
                  </td>
                  <td className="py-2 text-muted-foreground text-xs max-w-64">{a.reason || "—"}{a.status === "cancelled" && <span className="block text-destructive">{cancelledByLabel(a, "staff")} — {cancellationReasonText(a)}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
};

export default AdminAppointments;

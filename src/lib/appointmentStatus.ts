// Re-export the deployed pure implementation; never duplicate status wording.
import type { AppointmentStatusTone } from "../../supabase/functions/_shared/appointmentStatus";
export * from "../../supabase/functions/_shared/appointmentStatus";

const TONE_CLASSES: Record<AppointmentStatusTone, string> = {
  warning: "bg-warning/10 text-warning border-warning/20",
  primary: "bg-primary/10 text-primary border-primary/20",
  success: "bg-success/10 text-success border-success/20",
  danger: "bg-destructive/10 text-destructive border-destructive/20",
  muted: "bg-muted text-muted-foreground border-border",
};

export const statusBadgeClass = (tone: AppointmentStatusTone) => TONE_CLASSES[tone];

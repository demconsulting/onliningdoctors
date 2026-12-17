import { supabase } from "@/integrations/supabase/client";

export type DemoUser = { id: string; full_name: string | null; email: string | null; is_doctor: boolean; flag: "demo" | "test" };
export type DemoPractice = { id: string; name: string | null; status: string | null };
export type DemoCounts = { appointments: number; payments: number; notifications: number };

export type DemoRecords = {
  users: DemoUser[];
  practices: DemoPractice[];
  userIds: Set<string>;
  doctorIds: Set<string>;
  practiceIds: Set<string>;
  counts: DemoCounts;
};

type TransactionLike = {
  patient_id?: string | null;
  doctor_id?: string | null;
  payer_id?: string | null;
  user_id?: string | null;
  payout_practice_id?: string | null;
};

export function parseDemoRecords(raw: unknown): DemoRecords {
  const data = (raw ?? {}) as Record<string, any>;
  const users: DemoUser[] = Array.isArray(data.users) ? data.users : [];
  const practices: DemoPractice[] = Array.isArray(data.practices) ? data.practices : [];
  const doctorIds: string[] = Array.isArray(data.doctor_ids) ? data.doctor_ids : [];
  return {
    users,
    practices,
    userIds: new Set(users.map(user => user.id)),
    doctorIds: new Set(doctorIds),
    practiceIds: new Set(practices.map(practice => practice.id)),
    counts: {
      appointments: Number(data.counts?.appointments ?? 0),
      payments: Number(data.counts?.payments ?? 0),
      notifications: Number(data.counts?.notifications ?? 0),
    },
  };
}

export const NO_DEMO_RECORDS = parseDemoRecords(null);

/** A doctor is demo when their own account is, or when they belong to a demo practice. */
export const isDemoDoctor = (profileId: string | null | undefined, demo: DemoRecords) =>
  !!profileId && (demo.userIds.has(profileId) || demo.doctorIds.has(profileId));

/** An appointment, payment or payout is demo when the patient, the doctor or the paid practice is. */
export function isDemoTransaction(row: TransactionLike, demo: DemoRecords) {
  const has = (id?: string | null) => !!id && demo.userIds.has(id);
  return has(row.patient_id) || has(row.payer_id) || has(row.user_id)
    || isDemoDoctor(row.doctor_id, demo)
    || (!!row.payout_practice_id && demo.practiceIds.has(row.payout_practice_id));
}

export const withoutDemo = <T extends TransactionLike>(rows: T[] | null | undefined, demo: DemoRecords) =>
  (rows ?? []).filter(row => !isDemoTransaction(row, demo));

export const withoutDemoDoctors = <T extends { profile_id?: string | null }>(rows: T[] | null | undefined, demo: DemoRecords) =>
  (rows ?? []).filter(row => !isDemoDoctor(row.profile_id, demo));

/** Admin-only. Reports use this to leave demo records out of real numbers. */
export async function loadDemoRecords(): Promise<DemoRecords> {
  const { data, error } = await (supabase.rpc as any)("admin_demo_records");
  if (error) throw new Error(error.message);
  return parseDemoRecords(data);
}

/** For report screens: a failed lookup must not blank the report, so it is logged and nothing is hidden. */
export const loadDemoRecordsOrNone = () =>
  loadDemoRecords().catch(error => {
    console.warn("Could not load demo records:", error);
    return NO_DEMO_RECORDS;
  });

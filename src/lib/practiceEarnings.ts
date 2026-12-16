import { csvCell } from "@/lib/csvCell";
import { formatDoctorName } from "@/lib/doctorName";

export interface MonthlyDoctorEarning {
  month: string; // first day of the month (SAST), yyyy-MM-dd
  doctor_id: string;
  doctor_name: string | null;
  doctor_title: string | null;
  hpcsa_number: string | null;
  consultations: number;
  gross: number;
  platform_fee: number;
  net: number;
  currency: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const monthLabel = (month: string) => {
  const [year, m] = month.split("-");
  return `${MONTHS[Number(m) - 1] ?? m} ${year}`;
};

/** Months that have earnings, newest first. */
export const earningMonths = (rows: MonthlyDoctorEarning[]) =>
  [...new Set(rows.map(r => r.month))].sort().reverse();

export const earningsForMonth = (rows: MonthlyDoctorEarning[], month: string | "all") =>
  month === "all" ? rows : rows.filter(r => r.month === month);

export function earningTotals(rows: MonthlyDoctorEarning[]) {
  return rows.reduce((acc, r) => ({
    consultations: acc.consultations + Number(r.consultations || 0),
    gross: acc.gross + Number(r.gross || 0),
    platform_fee: acc.platform_fee + Number(r.platform_fee || 0),
    net: acc.net + Number(r.net || 0),
  }), { consultations: 0, gross: 0, platform_fee: 0, net: 0 });
}

const money = (value: number) => Number(value || 0).toFixed(2);

/** One line per doctor per month, so the practice can pay each doctor. */
export function earningsCsv(rows: MonthlyDoctorEarning[]) {
  const header = ["Month", "Doctor", "HPCSA number", "Consultations", "Consultation fees", "Platform fees", "Paid to practice", "Currency"];
  const lines = rows.map(r => [
    monthLabel(r.month), formatDoctorName(r.doctor_title, r.doctor_name), r.hpcsa_number || "",
    Number(r.consultations || 0), money(r.gross), money(r.platform_fee), money(r.net), r.currency,
  ]);
  return [header, ...lines].map(line => line.map(csvCell).join(",")).join("\r\n");
}

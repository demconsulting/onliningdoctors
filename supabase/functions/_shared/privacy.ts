export const CONSENT_VERSION = "1.0";
export const CONSENT_TEXTS: Record<string, string> = {
  non_emergency_acknowledgement: "I confirm that I am seeking care for a non-emergency condition. I understand that Doctors Onlining does not provide emergency medical services and that in case of an emergency I must call 10177 or visit a healthcare facility immediately.",
  telemedicine_consent: "I consent to receiving healthcare services via telemedicine, including the electronic sharing of my health information, in accordance with South African healthcare regulations.",
  guardian_authority: "I confirm that I am authorised to act as guardian and consent to healthcare processing for this dependant.",
  adult_invitation_accepted: "I accept the invitation to link my account to this family group.",
  adult_share_records: "I consent to share my medical records, consultation notes and prescriptions with the family account holder who invited me. I understand I can revoke this from my own account at any time.",
};
export async function digestToken(value: string) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
function hex(value: ArrayBuffer) { return Array.from(new Uint8Array(value), b => b.toString(16).padStart(2, "0")).join(""); }
export function identityMessage(type: string, country: string, value: string) {
  const c = country.trim().toUpperCase();
  const code = c === "SOUTH AFRICA" ? "ZA" : c;
  return `identity:v2::${type.trim().toLowerCase()}::${code}::${value.toUpperCase().replace(/[^A-Z0-9]/g, "")}`;
}
export async function hashIdentity(type: string, country: string, value: string, pepper: string) {
  if (!pepper) throw new Error("Identity service unavailable");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(identityMessage(type, country, value))));
}
export function requestIp(headers: Headers): string | null {
  const value = headers.get("cf-connecting-ip") || headers.get("x-real-ip") || headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  // Only keep a syntactically valid address, never a supplied arbitrary string.
  if (!value || value.length > 45) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return value.split(".").every(x => +x <= 255) ? value : null;
  return /^[0-9a-f:]+$/i.test(value) && value.includes(":") ? value : null;
}
export function requestCountry(headers: Headers): string | null {
  const value = (headers.get("cf-ipcountry") || headers.get("x-country-code") || headers.get("x-vercel-ip-country") || "").toUpperCase();
  return /^[A-Z]{2}$/.test(value) && !["XX", "T1"].includes(value) ? value : null;
}
export function invitationExpired(expiresAt: string | null, now = Date.now()) {
  return !expiresAt || !Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= now;
}

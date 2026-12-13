import { countryNameToCode } from "@/data/countryMappings";

export type IdentityStatus = "not_uploaded" | "pending" | "verified" | "rejected";
export type IdentityType = "national_id" | "passport";

export interface IdentityDetails {
  idType: IdentityType;
  countryCode: string;
  idNumber: string;
}

export function normalizeIdentityCountry(value: string | null | undefined) {
  const trimmed = (value || "").trim();
  return countryNameToCode[trimmed.toLowerCase()] || trimmed.toUpperCase();
}

export function normalizeIdentityDetails(details: IdentityDetails): IdentityDetails {
  return {
    idType: details.idType,
    countryCode: normalizeIdentityCountry(details.countryCode),
    idNumber: details.idNumber.trim().toUpperCase(),
  };
}

export function validateIdentityDetails(details: IdentityDetails) {
  const normalized = normalizeIdentityDetails(details);
  if (!/^[A-Z]{2}$/.test(normalized.countryCode)) return "Select the issuing country.";
  if (normalized.idNumber.length < 4 || normalized.idNumber.length > 64) {
    return "Enter a valid ID or passport number.";
  }
  return null;
}

export function canSubmitIdentity(status: IdentityStatus) {
  return status === "not_uploaded" || status === "rejected";
}

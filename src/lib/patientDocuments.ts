import type { UploadProfileKey } from "@/lib/fileUpload";

export interface PatientDocumentType {
  value: string;
  label: string;
  profile: UploadProfileKey;
}

export const IDENTITY_DOCUMENT_TYPES = ["id_document", "passport", "id_copy"] as const;

export const MEDICAL_DOCUMENT_TYPES: PatientDocumentType[] = [
  { value: "lab_results", label: "Lab results", profile: "medical_report" },
  { value: "referral_letter", label: "Referral letter", profile: "patient_doc" },
  { value: "imaging", label: "Imaging", profile: "medical_report" },
  { value: "previous_prescription", label: "Previous prescription", profile: "patient_doc" },
  { value: "medical_aid_card", label: "Medical aid card", profile: "patient_doc" },
  { value: "vaccination_record", label: "Vaccination record", profile: "patient_doc" },
  { value: "other", label: "Other", profile: "patient_doc" },
];

const LEGACY_MEDICAL_TYPES: PatientDocumentType[] = [
  { value: "prescription", label: "Prescription", profile: "prescription" },
  { value: "medical_report", label: "Medical report", profile: "medical_report" },
  { value: "blood_results", label: "Blood results", profile: "medical_report" },
  { value: "xray_scan", label: "X-Ray / Scan", profile: "medical_report" },
  { value: "medical_record", label: "Medical record", profile: "medical_report" },
  { value: "test_result", label: "Test result", profile: "medical_report" },
];

export function isIdentityDocument(documentType: string | null | undefined) {
  return IDENTITY_DOCUMENT_TYPES.includes(documentType as (typeof IDENTITY_DOCUMENT_TYPES)[number]);
}

export function medicalDocumentsOnly<T extends { document_type?: string | null }>(documents: T[]) {
  return documents.filter((document) => !isIdentityDocument(document.document_type));
}

export function patientDocumentTypeLabel(documentType: string) {
  return [...MEDICAL_DOCUMENT_TYPES, ...LEGACY_MEDICAL_TYPES]
    .find((type) => type.value === documentType)?.label || documentType;
}

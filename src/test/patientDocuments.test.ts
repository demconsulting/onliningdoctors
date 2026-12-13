import { describe, expect, it } from "vitest";
import { MEDICAL_DOCUMENT_TYPES, medicalDocumentsOnly, patientDocumentTypeLabel } from "@/lib/patientDocuments";

describe("patient medical documents", () => {
  it("offers the requested medical document types without identity uploads", () => {
    const values = MEDICAL_DOCUMENT_TYPES.map((type) => type.value);
    expect(values).toEqual(expect.arrayContaining(["lab_results", "referral_letter", "imaging", "previous_prescription", "other"]));
    expect(values).not.toContain("id_document");
    expect(values).not.toContain("passport");
    expect(values).not.toContain("id_copy");
  });

  it("keeps existing identity documents out of the medical document list", () => {
    const documents = [
      { id: "identity", document_type: "id_document" },
      { id: "passport", document_type: "passport" },
      { id: "lab", document_type: "lab_results" },
      { id: "legacy", document_type: "medical_record" },
      { id: "uncategorised", document_type: null },
    ];
    expect(medicalDocumentsOnly(documents).map((document) => document.id)).toEqual(["lab", "legacy", "uncategorised"]);
  });

  it("continues to display labels for existing medical records", () => {
    expect(patientDocumentTypeLabel("blood_results")).toBe("Blood results");
    expect(patientDocumentTypeLabel("previous_prescription")).toBe("Previous prescription");
  });
});

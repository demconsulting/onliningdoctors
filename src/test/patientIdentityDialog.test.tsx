import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PatientIdentityDialog from "@/components/patient/PatientIdentityDialog";

const mock = vi.hoisted(() => ({
  rpc: vi.fn(),
  uploadFile: vi.fn(),
  remove: vi.fn(),
  onSubmitted: vi.fn(),
  onOpenChange: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mock.rpc,
    storage: { from: () => ({ remove: mock.remove }) },
  },
}));
vi.mock("@/lib/fileUpload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/fileUpload")>()),
  uploadFile: mock.uploadFile,
}));

const user = { id: "patient-1", email: "patient@example.com" } as any;

describe("patient identity dialog", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    mock.rpc.mockReset().mockImplementation((name: string) => {
      if (name === "get_my_identity") return Promise.resolve({ data: { id_type: "national_id", id_country_code: "South Africa", id_number: "" }, error: null });
      if (name === "get_patient_id_verification_status") return Promise.resolve({ data: "not_uploaded", error: null });
      if (name === "submit_patient_identity") return Promise.resolve({ data: "document-1", error: null });
      throw new Error(`Unexpected RPC: ${name}`);
    });
    mock.uploadFile.mockReset().mockResolvedValue({ path: "patient-1/identity/id.pdf", size: 123, mimeType: "application/pdf", fileName: "id.pdf" });
    mock.remove.mockReset().mockResolvedValue({ error: null });
    mock.onSubmitted.mockReset();
    mock.onOpenChange.mockReset();
  });

  it("submits the ID details and uploaded document through one action", async () => {
    render(<PatientIdentityDialog user={user} open onOpenChange={mock.onOpenChange} onSubmitted={mock.onSubmitted} />);

    const numberInput = await screen.findByLabelText("ID or passport number");
    fireEvent.change(numberInput, { target: { value: "  ab123456 " } });
    fireEvent.change(screen.getByLabelText("ID document upload"), { target: { files: [new File(["identity"], "id.pdf", { type: "application/pdf" })] } });
    fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));

    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith("submit_patient_identity", {
      _id_type: "national_id",
      _id_country_code: "ZA",
      _id_number: "AB123456",
      _file_name: "id.pdf",
      _file_path: "patient-1/identity/id.pdf",
      _mime_type: "application/pdf",
      _file_size: 123,
    }));
    expect(mock.uploadFile).toHaveBeenCalledWith(expect.objectContaining({ bucket: "patient-documents", profile: "doctor_id" }));
    expect(mock.onSubmitted).toHaveBeenCalledTimes(1);
    expect(mock.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows under review without another submission form", async () => {
    mock.rpc.mockImplementation((name: string) => {
      if (name === "get_my_identity") return Promise.resolve({ data: null, error: null });
      if (name === "get_patient_id_verification_status") return Promise.resolve({ data: "pending", error: null });
      return Promise.resolve({ data: null, error: null });
    });
    render(<PatientIdentityDialog user={user} open onOpenChange={mock.onOpenChange} onSubmitted={mock.onSubmitted} />);

    expect(await screen.findByText("Under review")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();
  });
});

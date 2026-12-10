import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PracticeSetup from "@/pages/PracticeSetup";

const mock = vi.hoisted(() => ({ insert: vi.fn(), refresh: vi.fn(), verified: true }));
vi.mock("@/components/layout/Navbar", () => ({ default: () => null }));
vi.mock("@/components/layout/Footer", () => ({ default: () => null }));
vi.mock("@/hooks/usePractice", () => ({ usePractice: () => ({ practice: null, loading: false, refresh: mock.refresh }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getSession: async () => ({ data: { session: { user: { id: "doctor-owner", email: "doctor@example.com" } } } }) },
  from: (table: string) => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: table === "doctors" ? {
      is_verified: mock.verified, title: "Dr.", license_number: "MP0877751", bhf_number: "0988642", physical_practice_address: "10 Medical Street",
      bank_name: "FNB", account_name: "Example Owner", account_number: "1234567890",
    } : { full_name: "Example Owner" }, error: null }), insert: mock.insert };
    return query;
  },
} }));

function open() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><PracticeSetup /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  mock.verified = true;
  mock.insert.mockReset().mockResolvedValue({ error: null });
});

describe("Verified practice registration", () => {
  it("keeps the verified owner name and HPCSA read-only", async () => {
    open();
    await waitFor(() => expect(screen.getByLabelText("Owner doctor name")).toHaveValue("Dr. Example Owner"));
    expect(screen.getByLabelText("Owner doctor name")).toHaveProperty("readOnly", true);
    expect(screen.getByLabelText("Owner HPCSA number")).toHaveValue("MP0877751");
    expect(screen.getByLabelText("Owner HPCSA number")).toHaveProperty("readOnly", true);
  });
  it("does not offer registration to an unverified doctor", async () => {
    mock.verified = false;
    open();
    await screen.findByText("Verified doctors only");
    expect(screen.queryByRole("button", { name: "Create practice" })).toBeNull();
  });
  it("submits copied bank details and uses BHF as the practice number by default", async () => {
    open();
    await screen.findByLabelText("Practice name");
    fireEvent.change(screen.getByLabelText("Practice name"), { target: { value: "Example Practice" } });
    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "0810000000" } });
    fireEvent.click(screen.getByRole("radio", { name: "Use my existing bank details" }));
    expect(screen.getByLabelText("Account number")).toHaveValue("1234567890");
    expect(screen.getByLabelText("Account number")).toHaveProperty("readOnly", true);
    fireEvent.submit(screen.getByRole("button", { name: "Create practice" }).closest("form")!);
    await waitFor(() => expect(mock.insert).toHaveBeenCalledTimes(1));
    expect(mock.insert.mock.calls[0][0][0]).toMatchObject({ owner_id: "doctor-owner", owner_doctor_name: "Dr. Example Owner", owner_hpcsa_number: "MP0877751", bhf_number: "0988642", practice_number: "0988642", bank_name: "FNB", account_number: "1234567890" });
  });
  it("clears copied details when a separate practice bank account is chosen", async () => {
    open();
    await screen.findByLabelText("Practice name");
    fireEvent.click(screen.getByRole("radio", { name: "Use my existing bank details" }));
    fireEvent.click(screen.getByRole("radio", { name: "Enter practice bank account" }));
    expect(screen.getByLabelText("Account number")).toHaveValue("");
    expect(screen.getByLabelText("Account number")).toHaveProperty("readOnly", false);
  });
});
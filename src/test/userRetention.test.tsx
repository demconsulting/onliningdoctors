import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import UserActionDialog from "@/components/admin/UserActionDialog";
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
const props = { open: true, onOpenChange: vi.fn(), targetUserId: "00000000-0000-4000-8000-000000000002", targetName: "Test Account" };
beforeEach(() => { cleanup(); invoke.mockReset(); });
describe("retention action confirmations", () => {
 it("requires a reason and explicit confirmation before anonymisation", async () => {
  invoke.mockResolvedValue({ data: { success: true } });
  render(<UserActionDialog {...props} action="anonymise" />);
  const button=screen.getByRole("button", { name: "Anonymise and deactivate", exact: true });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByPlaceholderText("Why is this action being taken?"), { target: { value: "Retention request" } });
  expect(button).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(button);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("admin-user-action", { body: expect.objectContaining({ action: "anonymise", confirmed: true }) }));
 });
 it("blocks hard deletion when an appointment exists, even with DELETE typed", async () => {
  invoke.mockResolvedValue({ data: { dependencies: { appointments: 1, payments: 0 } } });
  render(<UserActionDialog {...props} action="hard_delete" />);
  await screen.findByText(/cannot be permanently deleted/);
  fireEvent.change(screen.getByPlaceholderText("Why is this action being taken?"), { target: { value: "Retention request" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "DELETE" } });
  expect(screen.getByRole("button", { name: "Permanently delete", exact: true })).toBeDisabled();
 });
 it("fails closed if dependency lookup fails", async () => {
  invoke.mockResolvedValue({ error: new Error("Unavailable") });
  render(<UserActionDialog {...props} action="hard_delete" />);
  await waitFor(() => expect(invoke).toHaveBeenCalled());
  expect(screen.getByRole("button", { name: "Permanently delete", exact: true })).toBeDisabled();
 });
 it("requires DELETE even for an empty account", async () => {
  invoke.mockResolvedValue({ data: { dependencies: { appointments: 0, payments: 0 } } });
  render(<UserActionDialog {...props} action="hard_delete" />);
  await screen.findByText("Linked records");
  fireEvent.change(screen.getByPlaceholderText("Why is this action being taken?"), { target: { value: "Empty account" } });
  fireEvent.click(screen.getByRole("checkbox"));
  const button=screen.getByRole("button", { name: "Permanently delete", exact: true });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "DELETE" } });
  expect(button).toBeEnabled();
 });
});

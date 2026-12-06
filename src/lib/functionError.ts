import { FunctionsHttpError } from "@supabase/supabase-js";

export async function functionErrorMessage(error: unknown, payload?: unknown): Promise<string> {
  if (payload && typeof payload === "object" && "error" in payload) {
    const message = (payload as { error?: unknown }).error;
    if (typeof message === "string" && message) return message;
  }
  if (error instanceof FunctionsHttpError) {
    try {
      const body = await error.context.json();
      if (typeof body?.error === "string" && body.error) return body.error;
    } catch {
      // Fall through to the SDK message when the response is not JSON.
    }
  }
  return error instanceof Error ? error.message : "The request could not be completed.";
}

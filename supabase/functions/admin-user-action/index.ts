import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "https://esm.sh/zod@3.25.76";
import { doctorAccountUpdate, reinstatementNotification } from "./accountRestore.ts";

const input = z.object({
  action: z.enum(["view", "suspend", "unsuspend", "deactivate", "reactivate", "archive", "delete", "anonymise", "hard_delete", "permanent_test_delete"]),
  target_user_id: z.string().uuid(), reason: z.string().max(2000).optional(),
  notes: z.string().max(4000).nullable().optional(), confirmed: z.boolean().optional(),
  delete_confirmation: z.string().optional(),
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const checked = (result: { error: any }) => { if (result.error) throw result.error; };

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !key) return json({ error: "Admin account service is not configured" }, 503);
    const client = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user) return json({ error: "Unauthorized" }, 401);
    const parsed = input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Invalid request", fields: parsed.error.flatten() }, 400);
    const body = parsed.data;
    // Old clients must never retain the destructive meaning of "delete".
    const action = body.action === "delete" ? "anonymise" : body.action;
    const target = body.target_user_id;
    const service = createClient(url, key);
    const rolesResult = await service.from("user_roles").select("role").eq("user_id", user.id);
    checked(rolesResult);
    const roles = new Set((rolesResult.data || []).map(r => r.role));
    const elevated = roles.has("platform_admin") || roles.has("super_admin");
    if (!elevated && !roles.has("admin")) return json({ error: "Forbidden" }, 403);
    if (action === "permanent_test_delete") return json({ error: "Test-user deletion has been retired. Use anonymise and deactivate, or the super-admin empty-account deletion action." }, 410);
    if (action === "view") {
      const [profile, targetRoles, authUser, deps] = await Promise.all([
        service.from("profiles").select("*").eq("id", target).maybeSingle(),
        service.from("user_roles").select("role").eq("user_id", target),
        service.auth.admin.getUserById(target),
        service.rpc("user_delete_dependencies", { _user_id: target }),
      ]);
      [profile, targetRoles, authUser, deps].forEach(checked);
      return json({ profile: profile.data, roles: targetRoles.data, email: authUser.data.user?.email, dependencies: deps.data });
    }
    if (target === user.id) return json({ error: "You cannot perform this action on your own account" }, 400);
    if ((body.reason?.trim().length || 0) < 5) return json({ error: "A reason of at least 5 characters is required" }, 400);
    const destructive = ["anonymise", "hard_delete", "deactivate", "archive"].includes(action);
    if (destructive && !elevated) return json({ error: "Elevated admin access required" }, 403);
    if (destructive && !body.confirmed) return json({ error: "Confirmation required" }, 400);
    if (action === "hard_delete" && !roles.has("super_admin")) return json({ error: "Only super_admin can hard delete users" }, 403);
    const targetRolesResult = await service.from("user_roles").select("role").eq("user_id", target);
    checked(targetRolesResult);
    const targetIsDoctor = targetRolesResult.data?.some(r => r.role === "doctor") ?? false;
    if (targetRolesResult.data?.some(r => ["platform_admin", "super_admin"].includes(r.role)) && !roles.has("super_admin")) return json({ error: "Only super_admin can modify another elevated admin" }, 403);
    const before = await service.from("profiles").select("account_status").eq("id", target).maybeSingle();
    checked(before);
    if (!before.data) return json({ error: "User not found" }, 404);
    if (action === "anonymise") {
      // Ban and replace credentials first. A later database failure must never leave an anonymised account accessible.
      const authBefore = await service.auth.admin.getUserById(target);
      checked(authBefore);
      const clearedMetadata = Object.fromEntries(Object.keys(authBefore.data.user?.user_metadata || {}).map(key => [key, null]));
      const authUpdate = await service.auth.admin.updateUserById(target, {
        ban_duration: "876000h", email: `anonymised-${target}@accounts.invalid`, phone: "",
        password: crypto.randomUUID() + crypto.randomUUID(), user_metadata: clearedMetadata,
      });
      checked(authUpdate);
      const result = await service.rpc("admin_anonymise_user", { _actor: user.id, _target: target, _reason: body.reason!.trim(), _notes: body.notes || null });
      checked(result);
      return json(result.data);
    }
    if (action === "hard_delete") {
      if (body.delete_confirmation !== "DELETE") return json({ error: "Type DELETE to confirm" }, 400);
      const deps = await service.rpc("user_delete_dependencies", { _user_id: target });
      checked(deps);
      if (Object.values(deps.data || {}).some(v => Number(v) > 0)) return json({ error: "User has retained healthcare or financial records. Anonymise and deactivate instead.", dependencies: deps.data }, 409);
      checked(await service.auth.admin.updateUserById(target, { ban_duration: "876000h" }));
      checked(await service.rpc("admin_prepare_hard_delete", { _actor: user.id, _target: target, _reason: body.reason!.trim() }));
      const deletion = await service.auth.admin.deleteUser(target);
      if (deletion.error) return json({ error: "Profile removal completed, but the banned sign-in account could not be removed. The audit log records the pending deletion." }, 500);
      checked(await service.from("admin_user_action_logs").insert({ admin_user_id: user.id, target_user_id: target, action_type: "hard_delete", reason: body.reason!.trim(), previous_status: before.data.account_status, new_status: "deleted" }));
      return json({ success: true, new_status: "deleted" });
    }
    const restore = action === "unsuspend" || action === "reactivate";
    if (restore) {
      const anonymised = await service.from("admin_user_action_logs").select("id").eq("target_user_id", target).eq("action_type", "anonymise").limit(1);
      checked(anonymised);
      if (anonymised.data?.length) return json({ error: "An anonymised account cannot be reactivated" }, 409);
    }
    const status = restore ? "active" : action === "suspend" ? "suspended" : action === "archive" ? "archived" : "deactivated";
    checked(await service.auth.admin.updateUserById(target, { ban_duration: restore ? "none" : "876000h" }));
    checked(await service.from("profiles").update({ account_status: status, status: restore ? "active" : status === "suspended" ? "suspended" : "deactivated", is_suspended: !restore, suspension_reason: restore ? null : body.reason }).eq("id", target));
    checked(await service.from("doctors").update(doctorAccountUpdate(action, body.reason)).eq("profile_id", target));
    checked(await service.from("admin_user_action_logs").insert({ admin_user_id: user.id, target_user_id: target, action_type: action, reason: body.reason!.trim(), notes: body.notes || null, previous_status: before.data.account_status, new_status: status }));
    if (action === "unsuspend") {
      checked(await service.from("notifications").insert(reinstatementNotification(target, targetIsDoctor)));
    }
    return json({ success: true, new_status: status });
  } catch (err) {
    console.error("admin-user-action failed", (err as { code?: string }).code || "internal");
    return json({ error: "The account action did not complete. No clinical or financial records were deleted." }, 500);
  }
});

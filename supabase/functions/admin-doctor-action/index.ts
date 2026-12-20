import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
// Retire the legacy reject-and-delete endpoint: it bypassed record retention.
Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  return new Response(JSON.stringify({ error: "Reject-and-delete is retired. Use the audited Anonymise and deactivate action in Users." }), {
    status: 410, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});

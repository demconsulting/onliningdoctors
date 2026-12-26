import { useEffect, useState } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Users } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const CONSENT_SHARE_TEXT =
  "I consent to share my medical records, consultation notes and prescriptions with the family account holder who invited me. I understand I can revoke this from my own account at any time.";

const DependentInvite = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const token = params.get("token");

  const [loading, setLoading] = useState(true);
  const [dependent, setDependent] = useState<any>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [shareConsent, setShareConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setDependent(token && /^[a-f0-9]{64}$/.test(token) ? { invitation_status: "pending" } : null);
    setLoading(false);
  }, [token]);

  const handleAccept = async () => {
    if (!dependent) return;
    if (password.length < 8) { toast({ variant: "destructive", title: "Password must be at least 8 characters" }); return; }
    if (!email.trim()) { toast({ variant: "destructive", title: "Enter the invited email" }); return; }

    setSubmitting(true);
    try {
      const { error: signInErr } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInErr) throw signInErr;
      const { data, error } = await supabase.functions.invoke("privacy-data", { body: {
        action: "accept_invitation", token, share_records: shareConsent,
      } });
      if (error || data?.error || !data?.success) throw new Error("The invitation is expired, already used, or does not match your verified email. Ask your family member to resend it if needed.");
      toast({ title: "Invitation accepted", description: "Welcome to Doctors Onlining" });
      navigate("/dashboard");
    } catch (err: any) {
      toast({ variant: "destructive", title: "Could not accept invitation", description: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="container mx-auto flex-1 px-4 py-10">
        <div className="mx-auto max-w-md">
          {loading ? (
            <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : !dependent ? (
            <Card>
              <CardHeader><CardTitle>Invitation not found</CardTitle></CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">This invitation link is invalid or has already been used.</p>
              </CardContent>
            </Card>
          ) : dependent.invitation_status === "accepted" ? (
            <Card>
              <CardHeader><CardTitle>Already accepted</CardTitle></CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground mb-4">This invitation has already been used. Please sign in.</p>
                <Button onClick={() => navigate("/login")} className="w-full">Go to Login</Button>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 font-display">
                  <Users className="h-5 w-5 text-primary" /> Accept Family Invitation
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Sign in with the verified email account that received this invitation. Invitations expire after seven days. New here? Create an account and verify your email first, then return to this link.
                </p>
                <div className="space-y-1.5">
                  <Label>Email</Label>
                  <Input aria-label="Invited email" type="email" value={email} onChange={e => setEmail(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Password</Label>
                  <Input aria-label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </div>
                <Link to="/signup" className="text-primary underline">Create an account</Link>

                <div className="flex items-start gap-2 rounded-md border border-border p-3">
                  <Checkbox id="share" checked={shareConsent} onCheckedChange={(v) => setShareConsent(!!v)} className="mt-0.5" />
                  <Label htmlFor="share" className="cursor-pointer text-sm font-normal leading-snug">
                    {CONSENT_SHARE_TEXT}
                  </Label>
                </div>
                <Button onClick={handleAccept} disabled={submitting} className="w-full">
                  {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                  Sign in & accept invitation
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default DependentInvite;

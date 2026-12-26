import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { formatAppDateTime } from '@/lib/datetime';

export default function ConsentSettings({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const key = ['privacy-consents', userId];
  const { data, isLoading, error } = useQuery({ queryKey: key, queryFn: async () => {
    const [patient, dependent, family] = await Promise.all([
      supabase.from('patient_consents').select('id,consent_type,withdrawn_at,created_at').eq('user_id', userId),
      supabase.from('dependent_consents').select('id,dependent_id,consent_type,user_id,withdrawn_at,created_at').eq('user_id', userId),
      supabase.from('dependents').select('id,full_name,guardian_id').or(`guardian_id.eq.${userId},linked_user_id.eq.${userId}`),
    ]);
    for (const r of [patient, dependent, family]) if (r.error) throw r.error;
    return { patient: patient.data || [], dependent: dependent.data || [], family: family.data || [] };
  } });
  const withdraw = async (dependentId: string | null) => {
    setBusy(true);
    const result = await supabase.rpc('withdraw_privacy_consent', { _dependent: dependentId });
    setBusy(false);
    if (result.error) { toast({ title: 'Consent could not be withdrawn', variant: 'destructive' }); return; }
    await queryClient.invalidateQueries({ queryKey: key });
    toast({ title: 'Consent withdrawn', description: 'Your existing healthcare and payment records have been kept.' });
  };
  const grantGuardian = async (id: string) => {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('privacy-data', { body: { action: 'record_consent', dependent_id: id, types: ['guardian_authority'] } });
    setBusy(false);
    if (error || data?.error) { toast({ title: 'Consent could not be saved', variant: 'destructive' }); return; }
    await queryClient.invalidateQueries({ queryKey: key });
  };
  return <Card><CardHeader><CardTitle>Privacy and consent</CardTitle></CardHeader><CardContent className="space-y-5">
    <p className="text-sm text-muted-foreground">You can withdraw consent at any time. New online bookings and participation require active consent. Existing medical, payment and consent records are retained. An adult family member's record sharing stops when they withdraw that consent.</p>
    {isLoading ? <p>Loading consent settings…</p> : error ? <p role="alert">Consent settings could not be loaded. Please try again.</p> : <>
      <section className="space-y-2"><h3 className="font-semibold">My healthcare consent</h3>
      <p className="text-sm">{data?.patient.some(c => !c.withdrawn_at) ? 'Active consent recorded' : 'No active consent. You can give consent again when booking.'}</p>
      <Button variant="outline" disabled={busy || !data?.patient.some(c => !c.withdrawn_at)} onClick={() => withdraw(null)}>Withdraw consent</Button>
      </section>
      {data?.family.map(d => {
        const mine = data.dependent.filter(c => c.dependent_id === d.id && (d.guardian_id !== userId || c.consent_type === 'guardian_authority'));
        const active = mine.some(c => !c.withdrawn_at);
        return <section key={d.id} className="space-y-2 border-t pt-4"><h3 className="font-semibold">{d.full_name}</h3>
          <p className="text-sm">{d.guardian_id === userId ? 'Guardian authority' : 'Family account and record sharing'}: {active ? 'Active' : 'Withdrawn or not given'}</p>
          <Button variant="outline" disabled={busy || !active} onClick={() => withdraw(d.id)}>Withdraw consent for {d.full_name}</Button>
          {d.guardian_id === userId && !active && <Button variant="outline" disabled={busy} onClick={() => grantGuardian(d.id)}>I confirm guardian authority for {d.full_name}</Button>}
        </section>;
      })}
      <details><summary className="cursor-pointer text-sm font-semibold">Consent history</summary><ul className="mt-2 space-y-1 text-sm text-muted-foreground">
        {[...(data?.patient || []), ...(data?.dependent || [])].map(c => <li key={c.id}>{c.consent_type.replaceAll('_',' ')} — {formatAppDateTime(c.created_at)}{c.withdrawn_at ? ` — withdrawn ${formatAppDateTime(c.withdrawn_at)}` : ' — active'}</li>)}
      </ul></details>
    </>}
  </CardContent></Card>;
}

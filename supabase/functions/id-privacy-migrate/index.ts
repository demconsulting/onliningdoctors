import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { digestToken, hashIdentity } from '../_shared/privacy.ts';
const json = (body: unknown, status=200) => new Response(JSON.stringify(body), {status,headers:{...corsHeaders,'Content-Type':'application/json'}});
const check = (r: {error: unknown}) => { if(r.error) throw new Error('Migration operation failed'); };
Deno.serve(async req => {
  if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
  if(req.method!=='POST') return json({error:'Method not allowed'},405);
  try {
    const token=req.headers.get('x-migration-token');
    if(!token || !/^[a-f0-9]{64}$/.test(token)) return json({error:'Unauthorized'},401);
    const pepper=Deno.env.get('ID_HASH_PEPPER'), key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if(!pepper || !key) return json({error:'Migration is not configured'},503);
    const service=createClient(Deno.env.get('SUPABASE_URL')!,key);
    const claimed=await service.rpc('claim_id_privacy_migration',{_token_hash:await digestToken(token)}); check(claimed);
    if(!claimed.data) return json({error:'Unauthorized'},401);
    // This fixed, one-off migration has no client-selected table, actor or ID.
    const source=await service.from('profiles').select('id,id_type,id_country_code,country,id_number,id_number_hash').not('id_number','is',null);check(source);
    let migrated=0;
    for(const p of source.data || []) {
      if(!p.id_number?.trim()) continue;
      const hash=await hashIdentity(p.id_type || 'national_id',p.id_country_code || p.country || 'ZA',p.id_number,pepper);
      if(p.id_number_hash) check(await service.from('practice_patients').update({id_number_hash:hash,id_hash_version:'hmac-sha256-v2'}).eq('id_number_hash',p.id_number_hash));
      check(await service.from('profiles').update({id_number_hash:hash,id_hash_version:'hmac-sha256-v2',id_number:null}).eq('id',p.id));migrated++;
    }
    const remaining=await service.from('practice_patients').select('id,doctor_id,created_by').not('id_number_hash','is',null).is('id_hash_version',null);check(remaining);
    for(const p of remaining.data || []) {
      check(await service.from('practice_patients').update({id_number_hash:null,id_reentry_required:true}).eq('id',p.id));
      check(await service.from('notifications').insert({user_id:p.doctor_id || p.created_by,title:'Practice patient ID needs re-entry',message:'An older practice patient ID hash was cleared for privacy. Re-enter the ID in the practice patient record to restore account matching. Existing records and links are preserved.',type:'info',link:'/doctor'}));
    }
    check(await service.from('profiles').update({id_number_hash:null}).not('id_number_hash','is',null).is('id_hash_version',null));
    return json({success:true,profiles_migrated:migrated,practice_ids_need_reentry:remaining.data?.length || 0});
  } catch { return json({error:'Migration did not complete'},500); }
});

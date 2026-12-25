import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.25.76';
import { hashIdentity, digestToken, requestIp, CONSENT_TEXTS } from '../_shared/privacy.ts';
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,'Content-Type':'application/json'}});
const checked=(r:any)=>{if(r.error) throw new Error(r.error.message || 'Request failed');return r.data;};
const identity=z.object({id_type:z.enum(['national_id','passport']),id_country_code:z.string().regex(/^[A-Za-z]{2}$/),id_number:z.string().min(4).max(64)});
const patient=z.object({full_name:z.string().trim().min(1).max(200),phone:z.string().max(40).nullable().optional(),email:z.string().max(254).nullable().optional(),date_of_birth:z.string().max(10).nullable().optional(),gender:z.string().max(30).nullable().optional(),allergies:z.string().max(5000).nullable().optional(),chronic_conditions:z.string().max(5000).nullable().optional(),medical_notes:z.string().max(5000).nullable().optional(),address:z.string().max(1000).nullable().optional(),emergency_contact_name:z.string().max(200).nullable().optional(),emergency_contact_phone:z.string().max(40).nullable().optional()});
const input=z.discriminatedUnion('action',[
 z.object({action:z.literal('submit_identity'),identity,file_name:z.string().min(1).max(255),file_path:z.string().min(1).max(1000),mime_type:z.enum(['image/jpeg','image/png','image/webp','application/pdf']),file_size:z.number().int().positive().max(20*1024*1024)}),
 z.object({action:z.literal('save_practice_patient'),patient_id:z.string().uuid().optional(),practice_id:z.string().uuid().nullable().optional(),patient,identity:identity.optional()}),
 z.object({action:z.literal('record_consent'),dependent_id:z.string().uuid().optional(),types:z.array(z.enum(['non_emergency_acknowledgement','telemedicine_consent','guardian_authority'])).min(1).max(3)}),
 z.object({action:z.literal('accept_invitation'),token:z.string().regex(/^[a-f0-9]{64}$/),share_records:z.boolean()}),
]);
Deno.serve(async req=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
 if(req.method!=='POST') return json({error:'Method not allowed'},405);
 try {
  const authorization=req.headers.get('Authorization');if(!authorization?.startsWith('Bearer '))return json({error:'Unauthorized'},401);
  const url=Deno.env.get('SUPABASE_URL')!,anon=Deno.env.get('SUPABASE_ANON_KEY')!,key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!key)return json({error:'Privacy service unavailable'},503);
  const client=createClient(url,anon,{global:{headers:{Authorization:authorization}}});
  const {data:{user},error}=await client.auth.getUser();if(error || !user)return json({error:'Unauthorized'},401);
  const parsed=input.safeParse(await req.json().catch(()=>null));if(!parsed.success)return json({error:'Invalid privacy request'},400);
  const b=parsed.data,service=createClient(url,key);
  if(b.action==='record_consent') {
   const dependent=!!b.dependent_id;if(b.types.some(t=>dependent ? t!=='guardian_authority':t==='guardian_authority'))return json({error:'Invalid consent type'},400);
   return json({success:checked(await service.rpc('record_privacy_consent',{_actor:user.id,_dependent:b.dependent_id || null,_types:b.types,_ip:requestIp(req.headers)}))});
  }
  if(b.action==='accept_invitation')return json({success:checked(await service.rpc('accept_dependent_invitation',{_actor:user.id,_token_hash:await digestToken(b.token),_share:b.share_records,_ip:requestIp(req.headers)}))});
  const i=b.identity,pepper=Deno.env.get('ID_HASH_PEPPER');if(i && !pepper)return json({error:'Identity service unavailable'},503);
  const hash=i ? await hashIdentity(i.id_type,i.id_country_code,i.id_number,pepper!):null;
  if(b.action==='submit_identity')return json({id:checked(await service.rpc('submit_patient_identity_hmac',{_user:user.id,_id_type:i!.id_type,_country:i!.id_country_code.toUpperCase(),_hash:hash,_file_name:b.file_name,_file_path:b.file_path,_mime_type:b.mime_type,_file_size:b.file_size}))});
  return json({id:checked(await service.rpc('save_practice_patient_private',{_actor:user.id,_patient_id:b.patient_id || null,_practice_id:b.practice_id || null,_patient:b.patient,_id_type:i?.id_type || null,_country:i?.id_country_code.toUpperCase() || null,_hash:hash}))});
 } catch {return json({error:'The privacy request was not completed. Check your access and try again.'},400);}
});

ALTER TABLE public.profiles ADD COLUMN id_hash_version text;
ALTER TABLE public.practice_patients ADD COLUMN id_hash_version text, ADD COLUMN id_reentry_required boolean NOT NULL DEFAULT false;
DROP TRIGGER trg_profiles_sync_id_hash ON public.profiles;
DROP FUNCTION public.profiles_sync_id_hash();
REVOKE ALL ON FUNCTION public.hash_identifier(text,text,text) FROM PUBLIC,anon,authenticated;
ALTER TABLE public.dependents ADD COLUMN invitation_token_hash text, ADD COLUMN invitation_expires_at timestamptz;
UPDATE public.dependents SET invitation_token_hash=encode(extensions.digest(invitation_token,'sha256'),'hex'), invitation_expires_at=coalesce(invitation_sent_at,created_at)+interval '7 days',invitation_token=NULL WHERE invitation_token IS NOT NULL;
CREATE UNIQUE INDEX dependents_invitation_hash_idx ON public.dependents(invitation_token_hash) WHERE invitation_token_hash IS NOT NULL;
ALTER TABLE public.patient_consents ADD COLUMN withdrawn_at timestamptz;
ALTER TABLE public.dependent_consents ADD COLUMN withdrawn_at timestamptz;
CREATE INDEX patient_active_consent_idx ON public.patient_consents(user_id,consent_type,consent_version) WHERE withdrawn_at IS NULL;
CREATE INDEX dependent_active_consent_idx ON public.dependent_consents(dependent_id,user_id,consent_type) WHERE withdrawn_at IS NULL;
CREATE OR REPLACE FUNCTION private.guard_identity_hash() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
IF auth.role()='service_role' THEN RETURN NEW; END IF;
IF TG_OP='INSERT' THEN IF NEW.id_number_hash IS NOT NULL OR NEW.id_hash_version IS NOT NULL THEN RAISE EXCEPTION 'Identity must be saved through the secure identity service'; END IF;
ELSIF NEW.id_number_hash IS DISTINCT FROM OLD.id_number_hash OR NEW.id_hash_version IS DISTINCT FROM OLD.id_hash_version THEN RAISE EXCEPTION 'Identity must be saved through the secure identity service'; END IF;
RETURN NEW; END $$;
CREATE TRIGGER guard_identity_hash BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.guard_identity_hash();
CREATE TRIGGER guard_identity_hash BEFORE INSERT OR UPDATE ON public.practice_patients FOR EACH ROW EXECUTE FUNCTION private.guard_identity_hash();
CREATE TABLE private.id_privacy_migration_ticket(token_hash text PRIMARY KEY, expires_at timestamptz NOT NULL);
REVOKE ALL ON private.id_privacy_migration_ticket FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.claim_id_privacy_migration(_token_hash text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,private AS $$ DECLARE ok boolean; BEGIN
IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Server only'; END IF;
DELETE FROM private.id_privacy_migration_ticket WHERE token_hash=_token_hash AND expires_at>now() RETURNING true INTO ok;
RETURN coalesce(ok,false); END $$;
REVOKE ALL ON FUNCTION public.claim_id_privacy_migration(text) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.claim_id_privacy_migration(text) TO service_role;
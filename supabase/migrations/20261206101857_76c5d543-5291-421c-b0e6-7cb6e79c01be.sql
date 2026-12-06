ALTER TABLE public.payments ALTER COLUMN currency SET DEFAULT 'ZAR';
ALTER TABLE public.payout_requests ALTER COLUMN currency SET DEFAULT 'ZAR';
DO $$ DECLARE affected integer; BEGIN
 UPDATE public.payments SET currency='ZAR' WHERE currency='NGN' AND business_unit='doctorsonlining';
 GET DIAGNOSTICS affected = ROW_COUNT;
 RAISE NOTICE 'Doctors Onlining payments relabelled from NGN to ZAR: %',affected;
END $$;
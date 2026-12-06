DO $$ DECLARE test record; actual record; BEGIN
FOR test IN SELECT * FROM (VALUES
('Dr PK Mabula','Dr.','PK Mabula'),
('Dr. Dr Rufus Thoka','Dr.','Rufus Thoka'),
('Prof Jane Smith','Prof.','Jane Smith'),
('Prof. Jane Smith','Prof.','Jane Smith'),
('Assoc. Prof Jane Smith','Assoc. Prof.','Jane Smith'),
('Assoc. Prof. Jane Smith','Assoc. Prof.','Jane Smith'),
('Drake Smith','Dr.','Drake Smith')
) v(input,expected_title,expected_name)
LOOP
SELECT * INTO actual FROM public.normalize_doctor_name('Dr.',test.input);
IF actual.title IS DISTINCT FROM test.expected_title OR actual.full_name IS DISTINCT FROM test.expected_name THEN RAISE EXCEPTION 'Doctor normalization failed for %',test.input; END IF;
END LOOP;
END $$;
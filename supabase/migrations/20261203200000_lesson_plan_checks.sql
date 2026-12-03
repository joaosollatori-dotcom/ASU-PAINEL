SET search_path TO asu, public;

DO $$
DECLARE constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'asu.lesson_plans'::regclass AND contype = 'c'
    LOOP
        EXECUTE format('ALTER TABLE asu.lesson_plans DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END $$;

ALTER TABLE lesson_plans ADD CONSTRAINT lesson_plans_status_check
    CHECK (status IN ('RASCUNHO','ENVIADO','EM_ANALISE','APROVADO','DEVOLVIDO','ARQUIVADO'));
ALTER TABLE lesson_plans ADD CONSTRAINT lesson_plans_level_check
    CHECK (level IN ('ANNUAL','PERIOD','MONTHLY','WEEKLY','LESSON'));

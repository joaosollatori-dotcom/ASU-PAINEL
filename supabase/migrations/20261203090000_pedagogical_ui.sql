SET search_path TO asu, public;

ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS details JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS lesson_plans_scheduled_idx ON lesson_plans(unit, scheduled_on);

DO $$
DECLARE
    developer_id UUID;
    app_id BIGINT;
    unit_row RECORD;
    profile_row RECORD;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'email'
    ) THEN
        RETURN;
    END IF;

    EXECUTE 'SELECT id FROM auth.users WHERE lower(email) = lower($1) LIMIT 1'
        INTO developer_id USING 'joaosollatori@gmail.com';
    IF developer_id IS NULL THEN
        RETURN;
    END IF;

    INSERT INTO app_users(user_id, display_name, status)
    VALUES (developer_id, 'João Sollatori', 'ACTIVE')
    ON CONFLICT (user_id) DO UPDATE SET display_name = excluded.display_name, status = 'ACTIVE';

    SELECT id INTO app_id FROM app_users WHERE user_id = developer_id;

    FOR unit_row IN SELECT id FROM units LOOP
        FOR profile_row IN
            SELECT id FROM access_profiles
            WHERE code IN ('NETWORK_ADMIN','UNIT_DIRECTOR','SECRETARY','TEACHER','STUDENT')
        LOOP
            INSERT INTO user_access(user_id, app_user, profile, unit, active, status, scope)
            VALUES (developer_id, app_id, profile_row.id, unit_row.id, true, 'ACTIVE', 'NETWORK')
            ON CONFLICT (user_id, profile, unit) DO UPDATE
            SET app_user = excluded.app_user, active = true, status = 'ACTIVE', scope = 'NETWORK';
        END LOOP;
    END LOOP;
END $$;

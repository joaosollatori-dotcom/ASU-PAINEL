SET search_path TO asu, public;

CREATE TABLE IF NOT EXISTS permission_scopes (
    code TEXT PRIMARY KEY CHECK (code IN ('OWN','CLASS','UNIT','NETWORK')),
    name TEXT NOT NULL,
    rank INTEGER NOT NULL
);
INSERT INTO permission_scopes(code,name,rank) VALUES
    ('OWN','Somente registros próprios',10),
    ('CLASS','Turmas vinculadas',30),
    ('UNIT','Toda a unidade',60),
    ('NETWORK','Todas as unidades',100)
ON CONFLICT (code) DO UPDATE SET name=excluded.name, rank=excluded.rank;

ALTER TABLE user_access ADD COLUMN IF NOT EXISTS scope TEXT;
UPDATE user_access ua SET scope = CASE ap.code
    WHEN 'NETWORK_ADMIN' THEN 'NETWORK'
    WHEN 'TEACHER' THEN 'CLASS'
    WHEN 'STUDENT' THEN 'OWN'
    ELSE 'UNIT' END
FROM access_profiles ap
WHERE ap.id = ua.profile AND (ua.scope IS NULL OR ua.scope = '');
ALTER TABLE user_access ALTER COLUMN scope SET DEFAULT 'UNIT';
UPDATE user_access SET scope = 'UNIT' WHERE scope IS NULL;
ALTER TABLE user_access ALTER COLUMN scope SET NOT NULL;
ALTER TABLE user_access DROP CONSTRAINT IF EXISTS user_access_scope_check;
ALTER TABLE user_access ADD CONSTRAINT user_access_scope_check
    CHECK (scope IN ('OWN','CLASS','UNIT','NETWORK'));
CREATE INDEX IF NOT EXISTS user_access_scope_idx ON user_access(app_user, unit, scope) WHERE active;

ALTER TABLE user_permission_overrides ADD COLUMN IF NOT EXISTS scope TEXT;
ALTER TABLE user_permission_overrides ADD COLUMN IF NOT EXISTS resource_id BIGINT;
ALTER TABLE user_permission_overrides DROP CONSTRAINT IF EXISTS user_permission_overrides_scope_check;
ALTER TABLE user_permission_overrides ADD CONSTRAINT user_permission_overrides_scope_check
    CHECK (scope IS NULL OR scope IN ('OWN','CLASS','UNIT','NETWORK'));

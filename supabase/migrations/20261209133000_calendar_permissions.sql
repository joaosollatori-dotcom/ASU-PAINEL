DO $migration$
DECLARE
  legacy_primary_key text;
BEGIN
PERFORM set_config('lock_timeout', '3s', true);

-- A instalação legada usava outras colunas para chaves e auditoria.
SELECT c.conname INTO legacy_primary_key
FROM pg_constraint c
JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
WHERE c.conrelid = 'asu.user_permission_overrides'::regclass
  AND c.contype = 'p' AND a.attname = 'user_access_id';

IF legacy_primary_key IS NOT NULL THEN
  LOCK TABLE asu.user_permission_overrides IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (
    SELECT 1 FROM asu.user_permission_overrides
    WHERE user_access IS NOT NULL AND user_access <> user_access_id
  ) THEN
    RAISE EXCEPTION 'Vínculos de permissões individuais divergentes';
  END IF;
  UPDATE asu.user_permission_overrides
  SET user_access = user_access_id,
      effect = CASE WHEN NOT granted OR effect = 'DENY' THEN 'DENY' ELSE 'GRANT' END;

  ALTER TABLE asu.user_permission_overrides RENAME COLUMN changed_by TO created_by;
  ALTER TABLE asu.user_permission_overrides RENAME COLUMN changed_at TO created_at;
  EXECUTE format('ALTER TABLE asu.user_permission_overrides DROP CONSTRAINT %I', legacy_primary_key);
  ALTER TABLE asu.user_permission_overrides
    ALTER COLUMN user_access TYPE bigint,
    ALTER COLUMN user_access_id DROP NOT NULL,
    ALTER COLUMN granted DROP NOT NULL,
    ALTER COLUMN effect DROP DEFAULT,
    ADD PRIMARY KEY (user_access, permission),
    ADD FOREIGN KEY (user_access) REFERENCES asu.user_access(id) ON DELETE CASCADE,
    ADD CHECK (effect IN ('GRANT', 'DENY'));
END IF;

ALTER TABLE asu.academic_calendars ADD COLUMN IF NOT EXISTS created_by UUID;
INSERT INTO asu.permissions(code,module_key,description) VALUES
  ('calendar.create','calendar','Criar calendários'),
  ('calendar.update.own','calendar','Editar calendários próprios'),
  ('calendar.update.any','calendar','Editar calendários da unidade'),
  ('calendar.delete.own','calendar','Excluir calendários próprios'),
  ('calendar.delete.any','calendar','Excluir calendários da unidade')
ON CONFLICT (code) DO NOTHING;
INSERT INTO asu.profile_permissions(profile,permission)
SELECT pp.profile,new.id
FROM asu.profile_permissions pp
JOIN asu.permissions old ON old.id=pp.permission AND old.code='calendar.manage'
CROSS JOIN asu.permissions new
WHERE new.code IN ('calendar.create','calendar.update.own','calendar.update.any','calendar.delete.own','calendar.delete.any')
ON CONFLICT DO NOTHING;
INSERT INTO asu.user_permission_overrides(user_access,permission,effect,created_by,created_at,scope,resource_id)
SELECT u.user_access,new.id,u.effect,u.created_by,u.created_at,u.scope,u.resource_id
FROM asu.user_permission_overrides u
JOIN asu.permissions old ON old.id=u.permission AND old.code='calendar.manage'
CROSS JOIN asu.permissions new
WHERE new.code IN ('calendar.create','calendar.update.own','calendar.update.any','calendar.delete.own','calendar.delete.any')
ON CONFLICT DO NOTHING;
DELETE FROM asu.permissions WHERE code='calendar.manage';
-- Compatibilidade com a versão do Worker ainda em produção durante o deploy.
IF to_regclass('asu.schema_bootstrap') IS NOT NULL THEN
  INSERT INTO asu.schema_bootstrap(key) VALUES ('calendar-permissions-20261209')
  ON CONFLICT (key) DO NOTHING;
END IF;
END $migration$;

DO $migration$
BEGIN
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
END $migration$;

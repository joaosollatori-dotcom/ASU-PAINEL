SET LOCAL search_path TO asu, public;

-- Secretaria e leitura precisam consultar anos/turmas para matrícula e pré-matrícula.
INSERT INTO profile_permissions(profile, permission)
SELECT ap.id, p.id
FROM access_profiles ap
JOIN permissions p ON p.code = 'academic.read'
WHERE ap.code IN ('SECRETARY', 'READ_ONLY')
ON CONFLICT DO NOTHING;

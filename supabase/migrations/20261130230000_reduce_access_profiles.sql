SET search_path TO asu, public;

-- Mantém apenas cinco tipos de usuário. Perfis antigos são absorvidos pelo
-- perfil mais próximo antes de serem removidos.
CREATE TEMP TABLE profile_targets(code TEXT PRIMARY KEY, target_code TEXT NOT NULL) ON COMMIT DROP;
INSERT INTO profile_targets(code, target_code) VALUES
    ('NETWORK_ADMIN', 'NETWORK_ADMIN'),
    ('UNIT_DIRECTOR', 'UNIT_DIRECTOR'),
    ('SECRETARY', 'SECRETARY'),
    ('TEACHER', 'TEACHER'),
    ('STUDENT', 'STUDENT'),
    ('PEDAGOGICAL', 'UNIT_DIRECTOR'),
    ('GUARDIAN', 'STUDENT'),
    ('READ_ONLY', 'SECRETARY'),
    ('HR', 'SECRETARY'),
    ('FINANCE', 'SECRETARY'),
    ('LIBRARIAN', 'SECRETARY'),
    ('STOCK', 'SECRETARY'),
    ('VOLUNTEER', 'SECRETARY'),
    ('SERVICE_PROVIDER', 'SECRETARY'),
    ('SUPPLIER', 'SECRETARY')
ON CONFLICT (code) DO NOTHING;

INSERT INTO profile_targets(code, target_code)
SELECT code, 'SECRETARY' FROM access_profiles
WHERE code NOT IN (SELECT code FROM profile_targets)
ON CONFLICT (code) DO NOTHING;

WITH ranked AS (
    SELECT ua.id, row_number() OVER (
        PARTITION BY ua.user_id, ua.unit, pt.target_code ORDER BY ua.id
    ) position
    FROM user_access ua
    JOIN access_profiles ap ON ap.id = ua.profile
    JOIN profile_targets pt ON pt.code = ap.code
)
DELETE FROM user_access WHERE id IN (SELECT id FROM ranked WHERE position > 1);

UPDATE user_access ua SET profile = target.id
FROM access_profiles current_profile
JOIN profile_targets pt ON pt.code = current_profile.code
JOIN access_profiles target ON target.code = pt.target_code
WHERE ua.profile = current_profile.id AND current_profile.code <> pt.target_code;

UPDATE access_invitations invitation SET profile = target.id
FROM access_profiles current_profile
JOIN profile_targets pt ON pt.code = current_profile.code
JOIN access_profiles target ON target.code = pt.target_code
WHERE invitation.profile = current_profile.id AND current_profile.code <> pt.target_code;

UPDATE access_requests request SET requested_profile = target.id
FROM access_profiles current_profile
JOIN profile_targets pt ON pt.code = current_profile.code
JOIN access_profiles target ON target.code = pt.target_code
WHERE request.requested_profile = current_profile.id AND current_profile.code <> pt.target_code;

DELETE FROM profile_management;

DELETE FROM access_profiles
WHERE code NOT IN ('NETWORK_ADMIN', 'UNIT_DIRECTOR', 'SECRETARY', 'TEACHER', 'STUDENT');

UPDATE access_profiles SET name = 'Administrador do sistema', description = 'Administração de todas as unidades',
    scope = 'REDE', rank = 100, management_scope = 'REDE', active = true
WHERE code = 'NETWORK_ADMIN';
UPDATE access_profiles SET name = 'Diretor', description = 'Gestão integral de uma unidade',
    scope = 'UNIDADE', rank = 80, management_scope = 'UNIDADE', active = true
WHERE code = 'UNIT_DIRECTOR';
UPDATE access_profiles SET name = 'Secretário', description = 'Cadastros, matrículas e documentos',
    scope = 'UNIDADE', rank = 50, management_scope = 'UNIDADE', active = true
WHERE code = 'SECRETARY';
UPDATE access_profiles SET name = 'Professor', description = 'Diários e disciplinas atribuídas',
    scope = 'TURMA', rank = 30, management_scope = 'TURMA', active = true
WHERE code = 'TEACHER';
UPDATE access_profiles SET name = 'Aluno', description = 'Portal do aluno',
    scope = 'PROPRIO', rank = 10, management_scope = 'PROPRIO', active = true
WHERE code = 'STUDENT';

INSERT INTO profile_management(manager_profile, managed_profile, requires_approval)
SELECT manager.id, managed.id,
    CASE WHEN manager.code = 'SECRETARY' AND managed.code = 'STUDENT' THEN true ELSE false END
FROM access_profiles manager CROSS JOIN access_profiles managed
WHERE manager.code = 'NETWORK_ADMIN'
   OR (manager.code = 'UNIT_DIRECTOR' AND managed.code IN ('SECRETARY', 'TEACHER', 'STUDENT'))
   OR (manager.code = 'SECRETARY' AND managed.code = 'STUDENT')
ON CONFLICT DO NOTHING;

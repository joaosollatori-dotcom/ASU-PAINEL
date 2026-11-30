SET search_path TO asu, public;

-- Hierarquia e escopo dos perfis de acesso.
ALTER TABLE access_profiles ADD COLUMN IF NOT EXISTS rank INTEGER NOT NULL DEFAULT 0;
ALTER TABLE access_profiles ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE access_profiles ADD COLUMN IF NOT EXISTS management_scope TEXT NOT NULL DEFAULT 'UNIDADE';

UPDATE access_profiles SET rank=100, management_scope='REDE' WHERE code='NETWORK_ADMIN';
UPDATE access_profiles SET rank=80, management_scope='UNIDADE' WHERE code='UNIT_DIRECTOR';
UPDATE access_profiles SET rank=70, management_scope='REDE' WHERE code='HR';
UPDATE access_profiles SET rank=60, management_scope='UNIDADE' WHERE code='PEDAGOGICAL';
UPDATE access_profiles SET rank=50, management_scope='UNIDADE' WHERE code='SECRETARY';
UPDATE access_profiles SET rank=50, management_scope='UNIDADE' WHERE code='FINANCE';
UPDATE access_profiles SET rank=40, management_scope='UNIDADE' WHERE code='LIBRARIAN';
UPDATE access_profiles SET rank=40, management_scope='UNIDADE' WHERE code='STOCK';
UPDATE access_profiles SET rank=30, management_scope='TURMA' WHERE code='TEACHER';
UPDATE access_profiles SET rank=10, management_scope='PROPRIO' WHERE code IN ('STUDENT','GUARDIAN','READ_ONLY');

INSERT INTO access_profiles(code,name,scope,description,rank,management_scope) VALUES
    ('VOLUNTEER','Voluntário','UNIDADE','Apoio voluntário com acesso limitado',20,'UNIDADE'),
    ('SERVICE_PROVIDER','Prestador de serviço','UNIDADE','Prestador de serviço com acesso operacional limitado',10,'UNIDADE'),
    ('SUPPLIER','Fornecedor','UNIDADE','Fornecedor com acesso limitado a entregas',10,'UNIDADE')
ON CONFLICT (code) DO UPDATE SET name=excluded.name, scope=excluded.scope,
    description=excluded.description, rank=excluded.rank, management_scope=excluded.management_scope, active=true;

-- Permissões granulares por módulo + ação.
INSERT INTO permissions(code,module_key,description) VALUES
    ('profile.read','profile','Consultar o próprio perfil'),
    ('network.read','network','Consultar unidades e rede'),
    ('network.manage','network','Gerenciar unidades e rede'),
    ('people.read','people','Consultar pessoas'),
    ('people.create','people','Cadastrar pessoas'),
    ('people.update','people','Editar pessoas'),
    ('people.delete','people','Excluir pessoas'),
    ('academic.read','academic','Consultar anos, turmas e disciplinas'),
    ('academic.manage','academic','Gerenciar anos, turmas e disciplinas'),
    ('enrollment.read','enrollment','Consultar matrículas'),
    ('enrollment.create','enrollment','Criar matrículas'),
    ('enrollment.update','enrollment','Alterar matrículas'),
    ('enrollment.approve','enrollment','Aprovar e converter inscrições'),
    ('enrollment.cancel','enrollment','Cancelar matrículas'),
    ('documents.read','documents','Consultar documentos'),
    ('documents.manage','documents','Gerenciar documentos'),
    ('grades.read','grades','Consultar notas e frequência'),
    ('grades.write','grades','Registrar notas e frequência'),
    ('grades.close','grades','Encerrar etapas avaliativas'),
    ('library.read','library','Consultar biblioteca'),
    ('library.manage','library','Gerenciar biblioteca'),
    ('stock.read','stock','Consultar estoque'),
    ('stock.manage','stock','Gerenciar estoque'),
    ('finance.read','finance','Consultar financeiro'),
    ('finance.manage','finance','Gerenciar financeiro'),
    ('reports.read','reports','Consultar indicadores e relatórios'),
    ('users.read','access','Consultar usuários e acessos'),
    ('users.invite','access','Criar convites de acesso'),
    ('users.approve','access','Aprovar solicitações e convites'),
    ('users.manage','access','Gerenciar acessos'),
    ('users.permissions','access','Alterar perfis e permissões'),
    ('audit.read','access','Consultar auditoria'),
    ('settings.manage','settings','Gerenciar configurações')
ON CONFLICT (code) DO NOTHING;

-- Todos os perfis podem consultar o próprio perfil.
INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap CROSS JOIN permissions p
WHERE p.code='profile.read'
ON CONFLICT DO NOTHING;

-- Administrador da rede: todas as permissões.
INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap CROSS JOIN permissions p
WHERE ap.code='NETWORK_ADMIN'
ON CONFLICT DO NOTHING;

-- Direção da unidade: tudo da unidade, sem administração da rede nem alteração da matriz.
INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap CROSS JOIN permissions p
WHERE ap.code='UNIT_DIRECTOR' AND p.code NOT IN ('network.manage','users.permissions')
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'people.read','people.create','people.update','academic.read','enrollment.read','enrollment.create',
    'enrollment.update','enrollment.approve','enrollment.cancel','documents.read','documents.manage',
    'grades.read','grades.write','grades.close','library.read','library.manage','stock.read','stock.manage',
    'finance.read','finance.manage','reports.read','users.read','users.invite','users.approve','users.manage',
    'audit.read','settings.manage'
) WHERE ap.code='PEDAGOGICAL'
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'people.read','people.create','people.update','enrollment.read','enrollment.create','enrollment.update',
    'documents.read','documents.manage','reports.read','users.read','users.invite'
) WHERE ap.code='SECRETARY'
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'grades.read','grades.write','grades.close','academic.read'
) WHERE ap.code='TEACHER'
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'finance.read','finance.manage','reports.read'
) WHERE ap.code='FINANCE'
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'people.read','people.create','people.update','users.read','users.invite','reports.read','audit.read'
) WHERE ap.code='HR'
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'library.read','library.manage','reports.read'
) WHERE ap.code='LIBRARIAN'
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'stock.read','stock.manage','reports.read'
) WHERE ap.code='STOCK'
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'people.read','enrollment.read','documents.read','grades.read','library.read','stock.read',
    'finance.read','reports.read','audit.read'
) WHERE ap.code='READ_ONLY'
ON CONFLICT DO NOTHING;

-- Voluntários, prestadores e fornecedores começam apenas com o próprio perfil.
-- Permissões adicionais devem ser concedidas por override individual.

-- Matriz de quem gerencia quem.
CREATE TABLE IF NOT EXISTS profile_management (
    manager_profile INTEGER NOT NULL REFERENCES access_profiles(id) ON DELETE CASCADE,
    managed_profile INTEGER NOT NULL REFERENCES access_profiles(id) ON DELETE CASCADE,
    requires_approval BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (manager_profile, managed_profile)
);

INSERT INTO profile_management(manager_profile,managed_profile,requires_approval)
SELECT m.id,t.id,false FROM access_profiles m CROSS JOIN access_profiles t
WHERE m.code='NETWORK_ADMIN'
ON CONFLICT DO NOTHING;

INSERT INTO profile_management(manager_profile,managed_profile,requires_approval)
SELECT m.id,t.id,false FROM access_profiles m CROSS JOIN access_profiles t
WHERE m.code='UNIT_DIRECTOR' AND t.rank < m.rank AND t.code <> 'HR'
ON CONFLICT DO NOTHING;

INSERT INTO profile_management(manager_profile,managed_profile,requires_approval)
SELECT m.id,t.id,false FROM access_profiles m CROSS JOIN access_profiles t
WHERE m.code='PEDAGOGICAL' AND t.code='TEACHER'
ON CONFLICT DO NOTHING;

INSERT INTO profile_management(manager_profile,managed_profile,requires_approval)
SELECT m.id,t.id,true FROM access_profiles m CROSS JOIN access_profiles t
WHERE m.code='SECRETARY' AND t.code IN ('STUDENT','GUARDIAN')
ON CONFLICT DO NOTHING;

-- Identidade global da pessoa. O cadastro em people continua sendo por unidade.
CREATE TABLE IF NOT EXISTS person_identity (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    full_name TEXT NOT NULL,
    cpf_digits TEXT,
    email TEXT,
    phone_digits TEXT,
    birth_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS person_identity_cpf_uidx
    ON person_identity(cpf_digits) WHERE cpf_digits IS NOT NULL AND cpf_digits <> '';
CREATE UNIQUE INDEX IF NOT EXISTS person_identity_email_uidx
    ON person_identity(lower(email)) WHERE email IS NOT NULL AND email <> '';
CREATE INDEX IF NOT EXISTS person_identity_phone_idx ON person_identity(phone_digits) WHERE phone_digits IS NOT NULL;

-- Usuário da aplicação vinculado ao auth.users do Supabase.
CREATE TABLE IF NOT EXISTS app_users (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    person_identity BIGINT REFERENCES person_identity(id) ON DELETE SET NULL,
    display_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('PENDING','ACTIVE','SUSPENDED','DISABLED')),
    last_login_at TIMESTAMPTZ,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    disabled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS app_users_person_identity_idx ON app_users(person_identity);
CREATE INDEX IF NOT EXISTS app_users_status_idx ON app_users(status);

-- Vínculo do usuário com os cadastros por unidade.
CREATE TABLE IF NOT EXISTS user_people (
    app_user BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    person BIGINT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    PRIMARY KEY (app_user, person)
);
CREATE INDEX IF NOT EXISTS user_people_unit_idx ON user_people(unit);

-- Convites de primeiro acesso. O usuário do Supabase é criado no aceite/login.
CREATE TABLE IF NOT EXISTS access_invitations (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    code_hash TEXT NOT NULL,
    app_user BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
    person_identity BIGINT REFERENCES person_identity(id) ON DELETE SET NULL,
    person INTEGER REFERENCES people(id) ON DELETE SET NULL,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    profile INTEGER NOT NULL REFERENCES access_profiles(id),
    valid_from DATE,
    valid_until DATE,
    status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL'
        CHECK (status IN ('PENDING_APPROVAL','APPROVED','SENT','ACCEPTED','EXPIRED','CANCELLED')),
    created_by UUID,
    approved_by UUID,
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS access_invitations_status_idx ON access_invitations(status, expires_at);
CREATE INDEX IF NOT EXISTS access_invitations_unit_idx ON access_invitations(unit);

-- Desafios de login com código de verificação.
CREATE TABLE IF NOT EXISTS login_challenges (
    id UUID PRIMARY KEY,
    email TEXT NOT NULL,
    app_user BIGINT REFERENCES app_users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_challenges_email_idx ON login_challenges(lower(email), created_at DESC);

-- Solicitações de acesso quando o reconhecimento automático falha.
CREATE TABLE IF NOT EXISTS access_requests (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    full_name TEXT NOT NULL,
    cpf_digits TEXT,
    email TEXT,
    phone_digits TEXT,
    birth_date DATE,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    requested_profile INTEGER REFERENCES access_profiles(id),
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
    reviewed_by UUID,
    review_notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS access_requests_status_unit_idx ON access_requests(status, unit, created_at DESC);

-- Exceções individuais de permissão.
CREATE TABLE IF NOT EXISTS user_permission_overrides (
    user_access BIGINT NOT NULL REFERENCES user_access(id) ON DELETE CASCADE,
    permission INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    effect TEXT NOT NULL CHECK (effect IN ('GRANT','DENY')),
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_access, permission)
);

-- Dispositivos confiáveis para pular o código por um período.
CREATE TABLE IF NOT EXISTS trusted_devices (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    app_user BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    user_agent TEXT NOT NULL DEFAULT '',
    ip_address INET,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS trusted_devices_app_user_idx ON trusted_devices(app_user, expires_at);

-- Sessões para revogação e "sair de todos os dispositivos".
CREATE TABLE IF NOT EXISTS user_sessions (
    id UUID PRIMARY KEY,
    app_user BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS user_sessions_app_user_idx ON user_sessions(app_user, revoked_at);
CREATE INDEX IF NOT EXISTS user_sessions_token_idx ON user_sessions(token_hash);

-- Campos de hierarquia, validade e auditoria no acesso.
ALTER TABLE user_access ADD COLUMN IF NOT EXISTS app_user BIGINT REFERENCES app_users(id) ON DELETE CASCADE;
ALTER TABLE user_access ADD COLUMN IF NOT EXISTS manager_user_id UUID;
ALTER TABLE user_access ADD COLUMN IF NOT EXISTS valid_from DATE;
ALTER TABLE user_access ADD COLUMN IF NOT EXISTS valid_until DATE;
ALTER TABLE user_access ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE user_access ADD COLUMN IF NOT EXISTS approved_by UUID;
ALTER TABLE user_access ADD COLUMN IF NOT EXISTS created_by UUID;
ALTER TABLE user_access ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS user_access_app_user_idx ON user_access(app_user) WHERE active;
CREATE INDEX IF NOT EXISTS user_access_unit_profile_idx ON user_access(unit, profile) WHERE active;

ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_user_id UUID;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_person_id BIGINT;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS user_agent TEXT;

-- Backfill de acessos antigos que já apontavam para auth.users.
INSERT INTO app_users(user_id, display_name, status)
SELECT DISTINCT ua.user_id, '', 'ACTIVE' FROM user_access ua
WHERE NOT EXISTS (SELECT 1 FROM app_users au WHERE au.user_id=ua.user_id);
UPDATE user_access ua SET app_user=au.id
FROM app_users au WHERE au.user_id=ua.user_id AND ua.app_user IS NULL;

REVOKE ALL ON person_identity, app_users, user_people, access_invitations, login_challenges,
    access_requests, profile_management, user_permission_overrides, trusted_devices, user_sessions
    FROM anon, authenticated;

-- Secretaria e leitura precisam consultar anos e turmas para matrícula e pré-matrícula.
INSERT INTO profile_permissions(profile, permission)
SELECT ap.id, p.id
FROM access_profiles ap
JOIN permissions p ON p.code = 'academic.read'
WHERE ap.code IN ('SECRETARY', 'READ_ONLY')
ON CONFLICT DO NOTHING;


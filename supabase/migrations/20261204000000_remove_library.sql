SET search_path TO asu, public;

-- O módulo de biblioteca (obras, exemplares e empréstimos) foi removido do
-- produto. Remove as permissões e as tabelas, e ajusta o reset operacional.
DELETE FROM user_permission_overrides WHERE permission IN (SELECT id FROM permissions WHERE module_key = 'library');
DELETE FROM profile_permissions WHERE permission IN (SELECT id FROM permissions WHERE module_key = 'library');
DELETE FROM permissions WHERE module_key = 'library';

-- Reaplica o reset operacional sem as tabelas de reuniões, notas/etapas e
-- biblioteca, todas removidas do produto.
CREATE OR REPLACE FUNCTION asu.reset_operational_data()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = asu, public
AS $$
DECLARE
    admin_count INTEGER;
BEGIN
    CREATE TEMP TABLE _keep_admin ON COMMIT DROP AS
        SELECT DISTINCT au.id
        FROM app_users au
        JOIN user_access ua ON ua.app_user = au.id
        JOIN access_profiles ap ON ap.id = ua.profile
        WHERE ap.code = 'NETWORK_ADMIN' AND ua.active AND ua.status = 'ACTIVE';

    SELECT count(*) INTO admin_count FROM _keep_admin;
    IF admin_count = 0 THEN
        RAISE EXCEPTION 'Nenhum administrador da rede ativo foi encontrado; o reset foi cancelado.';
    END IF;

    DELETE FROM unit_gallery;
    DELETE FROM lesson_plans;
    DELETE FROM unit_events;

    DELETE FROM enrollment_events;
    DELETE FROM reenrollment_invitations;
    DELETE FROM uniform_requests;
    DELETE FROM student_document_versions;
    DELETE FROM student_documents;
    DELETE FROM application_documents;
    DELETE FROM student_document_expectations;
    DELETE FROM required_documents;
    DELETE FROM enrollment_applications;
    DELETE FROM enrollments;
    DELETE FROM enrollment_phases;
    DELETE FROM enrollment_settings;
    DELETE FROM stock_movements;
    DELETE FROM stock_items;
    DELETE FROM guardians;
    DELETE FROM guardian_profiles;
    DELETE FROM student_profiles;
    DELETE FROM person_roles;
    DELETE FROM assignments;
    DELETE FROM user_people;
    DELETE FROM access_invitations;
    DELETE FROM access_requests;
    DELETE FROM login_challenges;
    DELETE FROM trusted_devices;
    DELETE FROM user_sessions;
    DELETE FROM user_permission_overrides;
    DELETE FROM subjects;
    DELETE FROM classes;
    DELETE FROM years;
    DELETE FROM people;
    DELETE FROM user_access WHERE app_user NOT IN (SELECT id FROM _keep_admin);
    DELETE FROM app_users WHERE id NOT IN (SELECT id FROM _keep_admin);
    DELETE FROM person_identity
    WHERE id NOT IN (SELECT person_identity FROM app_users WHERE person_identity IS NOT NULL);
    DELETE FROM audit_log;
END;
$$;

REVOKE ALL ON FUNCTION asu.reset_operational_data() FROM PUBLIC;

DROP TABLE IF EXISTS book_loans;
DROP TABLE IF EXISTS book_copies;
DROP TABLE IF EXISTS books;

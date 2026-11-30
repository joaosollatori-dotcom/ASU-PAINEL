SET LOCAL search_path TO asu;
ALTER TABLE person_roles DROP CONSTRAINT IF EXISTS person_roles_role_check;
ALTER TABLE person_roles ADD CONSTRAINT person_roles_role_check CHECK(role IN ('Aluno','Responsável','Professor','Voluntário','Funcionário','Fornecedor','Outro'));

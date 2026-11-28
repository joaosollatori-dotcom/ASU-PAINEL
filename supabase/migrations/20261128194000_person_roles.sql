SET LOCAL search_path TO asu;
CREATE TABLE person_roles (
 person integer NOT NULL REFERENCES people,
 role text NOT NULL CHECK(role IN ('Aluno','Responsável','Professor','Funcionário','Fornecedor')),
 PRIMARY KEY(person,role)
);
ALTER TABLE person_roles ENABLE ROW LEVEL SECURITY;

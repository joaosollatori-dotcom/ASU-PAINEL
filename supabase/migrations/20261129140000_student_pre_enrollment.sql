SET search_path TO asu, public;

-- Pré-matrícula gerada pela ficha do aluno: a inscrição fica vinculada ao cadastro existente.
ALTER TABLE enrollment_applications ADD COLUMN IF NOT EXISTS student INTEGER REFERENCES people(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS enrollment_applications_student_idx
    ON enrollment_applications(student) WHERE student IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS enrollment_applications_student_year_uidx
    ON enrollment_applications(student, year)
    WHERE student IS NOT NULL AND status NOT IN ('Cancelada', 'Indeferida');

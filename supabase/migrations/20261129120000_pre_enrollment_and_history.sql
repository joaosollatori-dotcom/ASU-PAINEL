SET LOCAL search_path TO asu, public;

ALTER TABLE enrollment_applications
    ADD COLUMN student INTEGER REFERENCES people(id) ON DELETE SET NULL;

CREATE INDEX enrollment_applications_student_idx
    ON enrollment_applications(student) WHERE student IS NOT NULL;

-- Uma pré-matrícula ativa por aluno e ano. Inscrições canceladas ou indeferidas
-- liberam o registro para uma nova tentativa.
CREATE UNIQUE INDEX enrollment_applications_student_year_uidx
    ON enrollment_applications(unit, year, student)
    WHERE student IS NOT NULL AND status NOT IN ('Cancelada', 'Indeferida');

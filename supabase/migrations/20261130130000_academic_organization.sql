SET search_path TO asu, public;

-- A turma representa o grupo/coorte; as matérias ficam em subjects, com professor próprio.
-- A mesma turma pode ter várias matérias e cada uma mantém notas e chamadas separadas.
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS subject INTEGER REFERENCES subjects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS meetings_subject ON meetings(subject);

-- Cada matéria pode ter seu próprio formato de acompanhamento; a turma mantém apenas o padrão.
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS evaluation_mode TEXT NOT NULL DEFAULT 'Notas'
    CHECK (evaluation_mode IN ('Não definido','Notas','Frequência','Descritivo','Sem classificação'));
UPDATE subjects s SET evaluation_mode=c.evaluation_mode FROM classes c
WHERE c.id=s.class AND s.evaluation_mode='Notas' AND c.evaluation_mode<>'Notas';

-- Nomes de turma não podem se repetir no mesmo ano letivo, inclusive com diferença de maiúsculas.
CREATE UNIQUE INDEX IF NOT EXISTS classes_year_lower_name_unique ON classes(year, lower(name));

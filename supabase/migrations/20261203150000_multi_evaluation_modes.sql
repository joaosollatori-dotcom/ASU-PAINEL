ALTER TABLE classes DROP CONSTRAINT IF EXISTS classes_evaluation_mode_check;
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_evaluation_mode_check;
ALTER TABLE classes ADD CONSTRAINT classes_evaluation_mode_check CHECK (
  evaluation_mode ~ '^(Não definido|Notas|Frequência|Descritivo|Sem classificação)(, (Não definido|Notas|Frequência|Descritivo|Sem classificação))*$'
);
ALTER TABLE subjects ADD CONSTRAINT subjects_evaluation_mode_check CHECK (
  evaluation_mode ~ '^(Não definido|Notas|Frequência|Descritivo|Sem classificação)(, (Não definido|Notas|Frequência|Descritivo|Sem classificação))*$'
);

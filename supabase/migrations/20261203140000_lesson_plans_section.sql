-- Classe (seção) do planejamento, derivada da turma escolhida no formulário.
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS section TEXT NOT NULL DEFAULT '';

-- A turma passou a ser opcional no formulário: school_class deixa de ser obrigatória.
ALTER TABLE lesson_plans ALTER COLUMN school_class DROP NOT NULL;

-- Preenche a classe dos planejamentos existentes a partir da turma vinculada.
UPDATE lesson_plans lp
SET section = coalesce(c.section, '')
FROM classes c
WHERE c.id = lp.class AND c.unit = lp.unit AND lp.section = '';

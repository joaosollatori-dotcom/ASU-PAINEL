-- Colunas legadas que já existem em bancos antigos e passam a ser preenchidas
-- pelo serviço de planejamento (school_class espelha class, period_type espelha
-- level e starts_on/ends_on usam as datas de referência). Em bancos onde elas
-- já existem, os comandos abaixo não fazem nada.
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS school_class INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS period_type TEXT NOT NULL DEFAULT '';
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS starts_on DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS ends_on DATE NOT NULL DEFAULT CURRENT_DATE;

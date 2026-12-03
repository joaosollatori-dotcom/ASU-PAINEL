import { scalar, sql, type Database } from '../db/client';
import { requireUnit } from './network';

export interface Insight {
  key: string;
  title: string;
  description: string;
  severity: string;
  count: number;
  action: string;
}

export async function insights(db: Database, unit: number): Promise<Insight[]> {
  await requireUnit(db, unit);
  const result: Insight[] = [];
  const add = async (
    key: string,
    title: string,
    description: string,
    severity: string,
    count: number,
    action: string,
  ) => {
    if (count > 0) result.push({ key, title, description, severity, count, action });
  };
  await add('photos', 'Fotos pendentes', 'Participantes ainda sem foto na ficha.', 'info', await count(db, sql`
    SELECT count(*) FROM people p WHERE p.unit = ${unit} AND (p.photo IS NULL)
      AND (p.category = 'Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person = p.id AND pr.role = 'Aluno'))
  `), '#alunos');
  await add('documents', 'Documentos pendentes', 'Matrículas ativas com documentação incompleta.', 'warning', await count(db, sql`
    SELECT count(*) FROM enrollments e WHERE e.unit = ${unit} AND e.status = 'Ativa' AND e.document_status IN ('Pendente', 'Incompleto')
  `), '#matriculas');
  await add('pre-enrollment', 'Pré-matrículas em aberto', 'Inscrições aguardando análise ou enturmação.', 'warning', await count(db, sql`
    SELECT count(*) FROM enrollment_applications a WHERE a.unit = ${unit} AND a.status IN ('Recebida', 'Em análise', 'Deferida')
  `), '#prematriculas');
  await add('attendance', 'Frequência em atenção', 'Participantes com frequência abaixo de 75%.', 'critical', await count(db, sql`
    SELECT count(*) FROM (
      SELECT e.student, 100.0 * count(*) FILTER (WHERE de.attendance = 'P') / nullif(count(de.id), 0) pct
      FROM diary_entries de
      JOIN diary_days dd ON dd.id = de.day AND dd.unit = ${unit}
      JOIN enrollments e ON e.id = de.enrollment
      WHERE e.unit = ${unit} GROUP BY e.student
    ) x WHERE x.pct < 75
  `), '#resultados');
  await add('grades', 'Média em atenção', 'Participantes com média abaixo de 5,0.', 'critical', await count(db, sql`
    SELECT count(*) FROM (
      SELECT e.student, avg(de.grade) average
      FROM diary_entries de JOIN enrollments e ON e.id = de.enrollment
      WHERE e.unit = ${unit} GROUP BY e.student
    ) x WHERE x.average < 5
  `), '#resultados');
  await add('teachers', 'Atividades sem educador', 'Atividades cadastradas que ainda não têm educador responsável.', 'warning', await count(db, sql`
    SELECT count(*) FROM subjects s WHERE s.unit = ${unit} AND s.teacher IS NULL
  `), '#disciplinas');
  await add('lesson-plans', 'Planejamentos em rascunho', 'Planos de aula criados e ainda não finalizados.', 'info', await count(db, sql`
    SELECT count(*) FROM lesson_plans WHERE unit = ${unit} AND status = 'RASCUNHO'
  `), '#aulas');
  await add('events', 'Próximos eventos', 'Eventos planejados ou em andamento.', 'info', await count(db, sql`
    SELECT count(*) FROM unit_events WHERE unit = ${unit} AND status <> 'CANCELADO' AND starts_at >= now()
  `), '#eventos');
  await add('access', 'Solicitações de acesso', 'Pedidos de acesso aguardando análise.', 'warning', await count(db, sql`
    SELECT count(*) FROM access_requests WHERE unit = ${unit} AND status = 'PENDING'
  `), '#solicitacoes');
  return result;
}

async function count(db: Database, statement: ReturnType<typeof sql>): Promise<number> {
  const value = await scalar<number>(db, statement);
  return value == null ? 0 : Number(value);
}

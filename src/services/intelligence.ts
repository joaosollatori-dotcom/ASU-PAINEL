import { query, scalar, sql, type Database } from '../db/client';
import { NotFoundError } from '../lib/errors';
import { requireUnit } from './network';

export interface Insight {
  key: string;
  title: string;
  description: string;
  severity: string;
  count: number;
  action: string;
}

export interface InsightReport {
  key: string;
  title: string;
  description: string;
  headers: string[];
  rows: unknown[][];
}

const insightLabels: Record<string, { title: string; description: string }> = {
  photos: { title: 'Fotos pendentes', description: 'Participantes ainda sem foto na ficha.' },
  documents: { title: 'Documentos pendentes', description: 'Matrículas ativas com documentação incompleta.' },
  'pre-enrollment': { title: 'Pré-matrículas em aberto', description: 'Inscrições aguardando análise ou enturmação.' },
  attendance: { title: 'Frequência em atenção', description: 'Participantes com frequência abaixo de 75%.' },
  grades: { title: 'Média em atenção', description: 'Participantes com média abaixo de 5,0.' },
  teachers: { title: 'Atividades sem educador', description: 'Atividades cadastradas que ainda não têm educador responsável.' },
  'lesson-plans': { title: 'Planejamentos em rascunho', description: 'Planos de aula criados e ainda não finalizados.' },
  events: { title: 'Próximos eventos', description: 'Eventos planejados ou em andamento.' },
  access: { title: 'Solicitações de acesso', description: 'Pedidos de acesso aguardando análise.' },
};

export async function insightReport(db: Database, unit: number, key: string): Promise<InsightReport> {
  await requireUnit(db, unit);
  const label = insightLabels[key];
  if (!label) throw new NotFoundError('Ponto de atenção não encontrado. Escolha um card válido.');

  let headers: string[];
  let rows: Record<string, unknown>[];
  switch (key) {
    case 'photos':
      headers = ['Participante', 'Nascimento', 'Telefone', 'E-mail'];
      rows = await query(db, sql`
        SELECT p.name "Participante", p.birth "Nascimento", p.phone "Telefone", p.email "E-mail"
        FROM people p
        WHERE p.unit = ${unit} AND p.photo IS NULL
          AND (p.category = 'Aluno' OR EXISTS (
            SELECT 1 FROM person_roles pr WHERE pr.person = p.id AND pr.role = 'Aluno'
          ))
        ORDER BY p.name
      `);
      break;
    case 'documents':
      headers = ['Participante', 'Ano', 'Turma', 'Documentação'];
      rows = await query(db, sql`
        SELECT p.name "Participante", y.name "Ano",
          COALESCE(NULLIF(concat_ws(' ', NULLIF(c.group_name, ''), NULLIF(c.section, '')), ''), c.name) "Turma",
          e.document_status "Documentação"
        FROM enrollments e
        JOIN people p ON p.id = e.student AND p.unit = e.unit
        JOIN years y ON y.id = e.year AND y.unit = e.unit
        JOIN classes c ON c.id = e.class AND c.unit = e.unit
        WHERE e.unit = ${unit} AND e.status = 'Ativa'
          AND e.document_status IN ('Pendente', 'Incompleto')
        ORDER BY p.name, y.name
      `);
      break;
    case 'pre-enrollment':
      headers = ['Participante', 'Ano', 'Tipo', 'Responsável', 'Telefone', 'Situação'];
      rows = await query(db, sql`
        SELECT a.student_name "Participante", y.name "Ano", a.kind "Tipo",
          a.guardian_name "Responsável", a.guardian_phone "Telefone", a.status "Situação"
        FROM enrollment_applications a
        JOIN years y ON y.id = a.year AND y.unit = a.unit
        WHERE a.unit = ${unit} AND a.status IN ('Recebida', 'Em análise', 'Deferida')
        ORDER BY a.submitted_at, a.student_name
      `);
      break;
    case 'attendance':
      headers = ['Participante', 'Frequência (%)'];
      rows = await query(db, sql`
        SELECT p.name "Participante", round(x.pct::numeric, 1) "Frequência (%)"
        FROM (
          SELECT e.student,
            100.0 * count(*) FILTER (WHERE de.attendance = 'P') / nullif(count(de.id), 0) pct
          FROM diary_entries de
          JOIN diary_days dd ON dd.id = de.day AND dd.unit = ${unit}
          JOIN enrollments e ON e.id = de.enrollment
          WHERE e.unit = ${unit}
          GROUP BY e.student
        ) x
        JOIN people p ON p.id = x.student AND p.unit = ${unit}
        WHERE x.pct < 75
        ORDER BY x.pct, p.name
      `);
      break;
    case 'grades':
      headers = ['Participante', 'Média'];
      rows = await query(db, sql`
        SELECT p.name "Participante", round(x.average::numeric, 1) "Média"
        FROM (
          SELECT e.student, avg(de.grade) average
          FROM diary_entries de JOIN enrollments e ON e.id = de.enrollment
          WHERE e.unit = ${unit}
          GROUP BY e.student
        ) x
        JOIN people p ON p.id = x.student AND p.unit = ${unit}
        WHERE x.average < 5
        ORDER BY x.average, p.name
      `);
      break;
    case 'teachers':
      headers = ['Atividade', 'Turma', 'Ano'];
      rows = await query(db, sql`
        SELECT s.name "Atividade",
          COALESCE(NULLIF(concat_ws(' ', NULLIF(c.group_name, ''), NULLIF(c.section, '')), ''), c.name) "Turma",
          y.name "Ano"
        FROM subjects s
        JOIN classes c ON c.id = s.class AND c.unit = s.unit
        JOIN years y ON y.id = c.year AND y.unit = c.unit
        WHERE s.unit = ${unit} AND s.teacher IS NULL
        ORDER BY y.name, c.group_name, c.section, s.name
      `);
      break;
    case 'lesson-plans':
      headers = ['Planejamento', 'Educador', 'Turma', 'Matéria', 'Data'];
      rows = await query(db, sql`
        SELECT lp.title "Planejamento", p.name "Educador",
          COALESCE(NULLIF(concat_ws(' ', NULLIF(c.group_name, ''), NULLIF(c.section, '')), ''), c.name, '—') "Turma",
          COALESCE(s.name, '—') "Matéria", lp.scheduled_on "Data"
        FROM lesson_plans lp
        LEFT JOIN people p ON p.id = lp.teacher AND p.unit = lp.unit
        LEFT JOIN classes c ON c.id = lp.class AND c.unit = lp.unit
        LEFT JOIN subjects s ON s.id = lp.subject AND s.unit = lp.unit
        WHERE lp.unit = ${unit} AND lp.status = 'RASCUNHO'
        ORDER BY lp.scheduled_on NULLS LAST, lp.title
      `);
      break;
    case 'events':
      headers = ['Evento', 'Data e hora', 'Local', 'Situação'];
      rows = await query(db, sql`
        SELECT title "Evento", starts_at "Data e hora", location "Local", status "Situação"
        FROM unit_events
        WHERE unit = ${unit} AND status <> 'CANCELADO' AND starts_at >= now()
        ORDER BY starts_at, title
      `);
      break;
    case 'access':
      headers = ['Solicitante', 'E-mail', 'Unidade', 'Perfil solicitado', 'Criado em'];
      rows = await query(db, sql`
        SELECT ar.full_name "Solicitante", ar.email "E-mail", u.name "Unidade",
          COALESCE(ap.name, 'Não informado') "Perfil solicitado", ar.created_at "Criado em"
        FROM access_requests ar
        JOIN units u ON u.id = ar.unit
        LEFT JOIN access_profiles ap ON ap.id = ar.requested_profile
        WHERE ar.unit = ${unit} AND ar.status = 'PENDING'
        ORDER BY ar.created_at, ar.full_name
      `);
      break;
    default:
      throw new NotFoundError('Ponto de atenção não encontrado. Escolha um card válido.');
  }
  return { key, ...label, headers, rows: rows.map((entry) => headers.map((header) => entry[header] ?? null)) };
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

import { query, scalar, sql, type Database } from '../db/client';
import { hasPermission, type AuthContext } from '../auth/context';
import { ownPersonId } from '../auth/authorization';
import { BusinessError } from '../lib/errors';
import { clean, dateOnly } from '../lib/values';
import { classes, scheduledLessons, subjects } from './academic';
import { list as lessonPlans, queue as reviewQueue } from './lesson-plans';

export type PortalKind = 'STUDENT' | 'TEACHER' | 'SECRETARY' | 'UNIT_DIRECTOR' | 'NETWORK_ADMIN';

export interface PortalView {
  kind: PortalKind;
  unit: { id: number; name: string };
  student?: Record<string, unknown>;
  subjects?: unknown[];
  marks?: unknown[];
  agenda?: unknown[];
  plans?: unknown[];
  classes?: unknown[];
  pendingPlans?: unknown[];
  counts?: Record<string, number>;
  units?: unknown[];
  users?: unknown[];
}

export async function portal(db: Database, context: AuthContext, unit: number): Promise<PortalView> {
  if (!context.allowedUnits.includes(unit)) throw new BusinessError('Unidade não autorizada. Selecione uma unidade do seu acesso.');
  const unitRow = await query<Record<string, unknown>>(db, sql`SELECT id, name FROM units WHERE id = ${unit}`);
  if (!unitRow.length) throw new BusinessError('Unidade não encontrada.');
  const base = { unit: { id: Number(unitRow[0].id), name: String(unitRow[0].name ?? '') } };
  const kind = kindFor(context);

  if (kind === 'STUDENT') return { ...base, kind, ...(await studentPortal(db, context, unit)) };
  if (kind === 'TEACHER') return { ...base, kind, ...(await teacherPortal(db, context, unit)) };
  if (kind === 'SECRETARY') return { ...base, kind, ...(await secretaryPortal(db, unit)) };
  if (kind === 'UNIT_DIRECTOR') return { ...base, kind, ...(await directorPortal(db, unit)) };
  return { ...base, kind, ...(await adminPortal(db)) };
}

function kindFor(context: AuthContext): PortalKind {
  if (context.profileCodes.has('NETWORK_ADMIN')) return 'NETWORK_ADMIN';
  if (context.profileCodes.has('UNIT_DIRECTOR') || context.profileCodes.has('PEDAGOGICAL')) return 'UNIT_DIRECTOR';
  if (context.profileCodes.has('SECRETARY')) return 'SECRETARY';
  if (context.profileCodes.has('TEACHER')) return 'TEACHER';
  return 'STUDENT';
}

async function studentPortal(db: Database, context: AuthContext, unit: number): Promise<Partial<PortalView>> {
  const person = await ownPersonId(db, context.appUserId, unit);
  if (person == null) return { student: {}, subjects: [], marks: [], agenda: [], plans: [] };
  const enrollment = await query<Record<string, unknown>>(db, sql`
    SELECT e.id, e.class "classId", c.name "className", e.year "yearId", y.name "yearName"
    FROM enrollments e JOIN classes c ON c.id = e.class AND c.unit = e.unit
    JOIN years y ON y.id = e.year AND y.unit = e.unit
    WHERE e.unit = ${unit} AND e.student = ${person} AND e.status = 'Ativa'
    ORDER BY e.id DESC LIMIT 1
  `);
  const current = enrollment[0];
  const personRow = await query<Record<string, unknown>>(db, sql`
    SELECT id, name, email, phone, birth, category FROM people WHERE id = ${person} AND unit = ${unit}
  `);
  const subjectList = current ? await subjects(db, unit, Number(current.classId)) : [];
  const marks = current ? await query<Record<string, unknown>>(db, sql`
    SELECT s.id "subjectId", s.name "subjectName", d.lesson_date "date", e.grade, e.attendance
    FROM diary_entries e
    JOIN diary_days d ON d.id = e.day AND d.unit = ${unit}
    JOIN subjects s ON s.id = d.subject AND s.unit = ${unit}
    WHERE e.enrollment = ${Number(current.id)} ORDER BY d.lesson_date DESC, s.name
  `) : [];
  const plans = current ? (await lessonPlans(db, unit, { classId: Number(current.classId), status: 'APROVADO' })).map((plan) => ({
    id: plan.id,
    title: plan.title,
    subjectName: plan.subjectName,
    scheduledOn: plan.scheduledOn,
    status: plan.status,
  })) : [];
  const agenda = current ? (await scheduledLessons(db, unit, { classId: Number(current.classId) })).slice(0, 20) : [];
  return {
    student: {
      id: person,
      name: String(personRow[0]?.name ?? ''),
      email: String(personRow[0]?.email ?? ''),
      phone: String(personRow[0]?.phone ?? ''),
      birth: dateOnly(personRow[0]?.birth),
      enrollmentId: current ? Number(current.id) : null,
      className: current ? String(current.className ?? '') : '',
      yearName: current ? String(current.yearName ?? '') : '',
    },
    subjects: subjectList.map((subject) => ({
      id: subject.id,
      name: subject.name,
      teacherName: subject.teacherName,
      evaluationMode: subject.evaluationMode,
      evaluationModes: subject.evaluationModes,
    })),
    marks,
    agenda,
    plans,
  };
}

async function teacherPortal(db: Database, context: AuthContext, unit: number): Promise<Partial<PortalView>> {
  const person = await ownPersonId(db, context.appUserId, unit);
  const canReadDiaries = hasPermission(context, 'grades.read');
  if (person == null) {
    return {
      agenda: [], plans: [], classes: [], pendingPlans: [],
      ...(canReadDiaries ? { counts: { overdueDiaries: 0 } } : {}),
    };
  }
  const allClasses = await classes(db, unit);
  const assignedSubjects = await subjects(db, unit, null);
  const classIds = new Set(assignedSubjects.filter((subject) => subject.teacher === person).map((subject) => subject.schoolClass));
  const teacherClasses = allClasses.filter((schoolClass) => classIds.has(schoolClass.id));
  const agenda = await scheduledLessons(db, unit, { teacherId: person });
  const plans = await lessonPlans(db, unit, { teacherId: person });
  const pending = plans.filter((plan) => ['ENVIADO', 'EM_ANALISE', 'DEVOLVIDO'].includes(plan.status));
  const overdueDiaries = canReadDiaries
    ? await countUnrecordedDiaries(db, unit, person)
    : undefined;
  return {
    ...(overdueDiaries === undefined ? {} : { counts: { overdueDiaries } }),
    agenda: agenda.map((lesson) => ({
      id: lesson.id,
      date: lesson.lessonDate,
      startsAt: lesson.startsAt,
      endsAt: lesson.endsAt,
      status: lesson.status,
      classId: lesson.classId,
      className: lesson.className,
      subjectId: lesson.subjectId,
      subjectName: lesson.subjectName,
      planId: lesson.planId,
      planStatus: lesson.planStatus,
      planTitle: lesson.planTitle,
    })),
    plans: plans.slice(0, 20).map((plan) => ({
      id: plan.id,
      title: plan.title,
      level: plan.level,
      status: plan.status,
      className: plan.className,
      scheduledOn: plan.scheduledOn,
      currentVersion: plan.currentVersion,
    })),
    classes: teacherClasses.map((schoolClass) => ({ id: schoolClass.id, name: schoolClass.name, yearName: schoolClass.yearName })),
    subjects: assignedSubjects.filter((subject) => subject.teacher === person).map((subject) => ({
      id: subject.id,
      schoolClass: subject.schoolClass,
      className: subject.className,
      name: subject.name,
      evaluationMode: subject.evaluationMode,
      evaluationModes: subject.evaluationModes,
    })),
    pendingPlans: pending.map((plan) => ({ id: plan.id, title: plan.title, status: plan.status })),
  };
}

async function countUnrecordedDiaries(db: Database, unit: number, teacher: number): Promise<number> {
  return Number(await scalar<number>(db, sql`
    SELECT count(DISTINCT (sl.class, sl.subject, sl.lesson_date))
    FROM scheduled_lessons sl
    JOIN subjects s ON s.id = sl.subject AND s.class = sl.class AND s.unit = sl.unit
    WHERE sl.unit = ${unit} AND sl.teacher = ${teacher} AND sl.status <> 'CANCELADA'
      AND sl.lesson_date < (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date
      AND EXISTS (
        SELECT 1 FROM unnest(string_to_array(s.evaluation_mode, ',')) AS mode
        WHERE trim(mode) = 'Notas'
      )
      AND EXISTS (
        SELECT 1 FROM enrollments e WHERE e.unit = sl.unit AND e.class = sl.class AND e.status = 'Ativa'
      )
      AND NOT EXISTS (
        SELECT 1 FROM diary_days d
        WHERE d.unit = sl.unit AND d.class = sl.class AND d.subject = sl.subject AND d.lesson_date = sl.lesson_date
      )
  `) ?? 0);
}

function unitStudentCount(unit: number) {
  return sql`(SELECT count(*) FROM people p WHERE p.unit = ${unit} AND (p.category = 'Aluno' OR EXISTS(
    SELECT 1 FROM person_roles pr WHERE pr.person = p.id AND pr.role = 'Aluno')))`;
}

async function secretaryPortal(db: Database, unit: number): Promise<Partial<PortalView>> {
  const counts = await query<Record<string, unknown>>(db, sql`
    SELECT
      ${unitStudentCount(unit)} students,
      count(*) "activeEnrollments",
      (SELECT count(*) FROM enrollment_applications a WHERE a.unit = ${unit} AND a.status IN ('Recebida','Em análise')) applications,
      count(*) FILTER (WHERE e.document_status IN ('Pendente', 'Incompleto')) "pendingDocuments"
    FROM enrollments e WHERE e.unit = ${unit} AND e.status = 'Ativa'
  `);
  return {
    counts: {
      students: Number(counts[0]?.students ?? 0),
      activeEnrollments: Number(counts[0]?.activeEnrollments ?? 0),
      applications: Number(counts[0]?.applications ?? 0),
      pendingDocuments: Number(counts[0]?.pendingDocuments ?? 0),
    },
  };
}

async function directorPortal(db: Database, unit: number): Promise<Partial<PortalView>> {
  const counts = await query<Record<string, unknown>>(db, sql`
    SELECT
      ${unitStudentCount(unit)} students,
      (SELECT count(*) FROM classes c WHERE c.unit = ${unit}) classes,
      (SELECT count(DISTINCT s.teacher) FROM subjects s WHERE s.unit = ${unit} AND s.teacher IS NOT NULL) teachers,
      (SELECT count(*) FROM enrollments e WHERE e.unit = ${unit} AND e.status = 'Ativa') "activeEnrollments",
      (SELECT count(*) FROM lesson_plans lp WHERE lp.unit = ${unit} AND lp.status = 'APROVADO') "approvedPlans"
  `);
  // Planos devolvidos aguardam o educador, não uma nova decisão da direção.
  const queue = (await reviewQueue(db, unit)).filter(plan => plan.status !== 'DEVOLVIDO');
  return {
    counts: {
      students: Number(counts[0]?.students ?? 0),
      classes: Number(counts[0]?.classes ?? 0),
      teachers: Number(counts[0]?.teachers ?? 0),
      activeEnrollments: Number(counts[0]?.activeEnrollments ?? 0),
      pendingPlans: queue.length,
      approvedPlans: Number(counts[0]?.approvedPlans ?? 0),
    },
    pendingPlans: queue.map((plan) => ({
      id: plan.id,
      title: plan.title,
      teacherName: plan.teacherName,
      className: plan.className,
      status: plan.status,
      scheduledOn: plan.scheduledOn,
      currentVersion: plan.currentVersion,
    })),
  };
}

async function adminPortal(db: Database): Promise<Partial<PortalView>> {
  const units = await query<Record<string, unknown>>(db, sql`
    SELECT u.id, u.name,
      (SELECT count(*) FROM user_access ua WHERE ua.unit = u.id AND ua.active AND ua.status = 'ACTIVE') users
    FROM units u ORDER BY u.name
  `);
  const users = await query<Record<string, unknown>>(db, sql`
    SELECT au.id, au.display_name "displayName", au.status, count(ua.id) accesses
    FROM app_users au LEFT JOIN user_access ua ON ua.app_user = au.id AND ua.active
    GROUP BY au.id ORDER BY au.display_name LIMIT 20
  `);
  const audit = await query<Record<string, unknown>>(db, sql`
    SELECT action, entity_type "entityType", occurred_at "createdAt" FROM audit_log ORDER BY occurred_at DESC LIMIT 10
  `);
  return {
    units: units.map((unit) => ({ id: Number(unit.id), name: String(unit.name ?? ''), users: Number(unit.users ?? 0) })),
    users: users.map((user) => ({
      id: Number(user.id),
      name: String(user.displayName ?? ''),
      status: String(user.status ?? ''),
      accesses: Number(user.accesses ?? 0),
    })),
    counts: { units: units.length, users: users.length, auditEvents: audit.length },
  };
}

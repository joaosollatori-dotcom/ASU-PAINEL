import { z } from 'zod';
import type { Context } from 'hono';
import { ValidationError } from './errors';

const optionalText = z.string().nullish().transform((value) => (value == null ? '' : value));
const optionalInt = z.union([z.number(), z.string()]).nullish().transform((value, ctx) => {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    ctx.addIssue({ code: 'custom', message: 'Número inválido.' });
    return z.NEVER;
  }
  return Math.trunc(parsed);
});
const optionalDate = z.string().nullish().transform((value, ctx) => {
  if (value == null || value === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    ctx.addIssue({ code: 'custom', message: 'Data inválida.' });
    return z.NEVER;
  }
  return value;
});

export const guardianInputSchema = z.object({
  name: optionalText,
  email: optionalText,
  phone: optionalText,
  cpf: optionalText,
  rgNumber: optionalText,
  occupation: optionalText,
  workplace: optionalText,
  legalResponsible: z.boolean().optional().default(false),
  financialResponsible: z.boolean().optional().default(false),
  authorizedPickup: z.boolean().optional().default(true),
  livesWithStudent: z.boolean().optional().default(false),
  priority: optionalInt,
  notes: optionalText,
});

export const additionalGuardianInputSchema = z.object({
  relationship: z.string().min(1, 'Informe o vínculo.'),
  person: guardianInputSchema,
});

export const studentInputSchema = z.object({
  name: z.string().min(1, 'Informe o nome.'),
  email: optionalText,
  phone: optionalText,
  birth: optionalDate,
  cpf: optionalText,
  rgNumber: optionalText,
  rgIssuer: optionalText,
  rgState: optionalText,
  rgIssuedOn: optionalDate,
  nationality: optionalText,
  birthPlace: optionalText,
  gender: optionalText,
  raceColor: optionalText,
  currentSchool: optionalText,
  previousSchool: optionalText,
  postalCode: optionalText,
  street: optionalText,
  houseNumber: optionalText,
  complement: optionalText,
  district: optionalText,
  city: optionalText,
  state: optionalText,
  emergencyContactName: optionalText,
  emergencyContactPhone: optionalText,
  bloodType: optionalText,
  allergies: optionalText,
  medications: optionalText,
  disabilities: optionalText,
  specialNeeds: optionalText,
  transportRequired: z.boolean().optional().default(false),
  notes: optionalText,
  mother: guardianInputSchema.nullish(),
  father: guardianInputSchema.nullish(),
  additionalGuardians: z.array(additionalGuardianInputSchema).nullish(),
});

export const unitInputSchema = z.object({
  name: z.string().min(1, 'Informe o nome.'),
  address: optionalText,
  logo: optionalText,
});

export const academicYearInputSchema = z.object({
  name: z.string().min(1, 'Informe o nome.'),
  periods: z.coerce.number().int().min(1).max(12),
  minGrade: z.coerce.number().min(0).max(10),
  minAttendance: z.coerce.number().min(0).max(100),
});

export const classInputSchema = z.object({
  year: z.coerce.number().int(),
  name: z.string().min(1, 'Informe o nome.'),
  section: optionalText,
  variations: z.array(z.string().min(1).max(20)).max(50).optional(),
  course: optionalText,
  stage: optionalText,
  grade: optionalText,
  shift: z.string().min(1, 'Informe o turno.'),
  capacity: z.coerce.number().int().min(1),
  evaluationMode: optionalText,
});

export const subjectInputSchema = z.object({
  schoolClass: z.coerce.number().int(),
  name: z.string().min(1, 'Informe o nome.'),
  teacher: optionalInt,
  evaluationMode: optionalText,
});

export const personInputSchema = z.object({
  category: z.string().min(1, 'Informe a categoria.'),
  name: z.string().min(1, 'Informe o nome.'),
  email: optionalText,
  phone: optionalText,
  birth: optionalDate,
  education: optionalText,
  contract: optionalText,
});

export const enrollmentInputSchema = z.object({
  student: z.coerce.number().int(),
  schoolClass: z.coerce.number().int(),
  origin: z.string().min(1, 'Informe a origem.'),
});

export const enrollmentUpdateInputSchema = z.object({
  schoolClass: z.coerce.number().int(),
  origin: z.string().min(1, 'Informe a origem.'),
  status: z.string().min(1, 'Informe a situação.'),
  notes: z.union([z.string(), z.null()]).optional(),
  financialStatus: z.union([z.string(), z.null()]).optional(),
  documentStatus: z.string().min(1, 'Informe a situação documental.'),
});

export const documentInputSchema = z.object({
  documentType: z.string().min(1, 'Informe o tipo.'),
  displayName: z.string().min(1, 'Informe o nome.'),
  status: z.string().min(1, 'Informe a situação.'),
  returnedOn: optionalDate,
  notes: z.union([z.string(), z.null()]).optional(),
  enrollment: optionalInt,
});

export const requiredDocumentInputSchema = z.object({
  name: z.string().min(1, 'Informe o nome.'),
  appliesTo: z.string().min(1, 'Informe a aplicação.'),
  required: z.boolean().optional().default(true),
  active: z.boolean().optional().default(true),
  notes: optionalText,
});

export const uniformInputSchema = z.object({
  item: z.string().min(1, 'Informe o item.'),
  size: z.string().min(1, 'Informe o tamanho.'),
  quantity: z.coerce.number().int().min(1).max(20),
  enrollment: optionalInt,
  notes: optionalText,
  stockItem: optionalInt,
});

export const uniformSwapInputSchema = z.object({
  item: z.string().min(1, 'Informe o item.'),
  size: z.string().min(1, 'Informe o tamanho.'),
  quantity: z.coerce.number().int().min(1).max(20),
  stockItem: optionalInt,
});

export const uniformStatusInputSchema = z.object({
  status: z.string().min(1, 'Informe a situação.'),
  conditionOnReturn: optionalText,
  notes: optionalText,
});

export const bookInputSchema = z.object({
  name: z.string().min(1, 'Informe o nome.'),
  author: z.string().min(1, 'Informe o autor.'),
  publisher: optionalText,
  media: optionalText,
  language: optionalText,
  collection: optionalText,
  subject: optionalText,
  digitalUrl: optionalText,
  videoUrl: optionalText,
});

export const copyInputSchema = z.object({
  book: z.coerce.number().int(),
  name: z.string().min(1, 'Informe o nome.'),
});

export const loanInputSchema = z.object({
  copy: z.coerce.number().int(),
  student: z.coerce.number().int(),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.'),
});

export const stockItemInputSchema = z.object({
  name: z.string().min(1, 'Informe o nome.'),
  code: z.string().min(1, 'Informe o código.'),
  measure: z.string().min(1, 'Informe a medida.'),
  variations: z.array(z.string().trim().min(1)).max(50, 'Informe no máximo 50 variações.').optional().default([]),
});

export const movementInputSchema = z.object({
  item: z.coerce.number().int(),
  direction: z.string().min(1, 'Informe o movimento.'),
  quantity: z.coerce.number().positive('Quantidade inválida.'),
  note: optionalText,
  purpose: optionalText,
  recipientType: optionalText,
  person: optionalInt,
  recipientReference: optionalText,
});

export const eventInputSchema = z.object({
  title: z.string().min(1, 'Informe o nome do evento.'),
  description: optionalText,
  startsAt: optionalText,
  endsAt: optionalText,
  location: optionalText,
  status: optionalText,
  checklist: optionalText,
});

const requiredText = (message: string) => z.string().trim().min(1, message);
const requiredDate = (message: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, message);
const requiredTime = (message: string) => z.string().regex(/^\d{2}:\d{2}$/, message);

const lessonPlanDetailsSchema = z.object({
  time: requiredTime('Informe o horário da aula.'),
  specificObjectives: requiredText('Informe os objetivos específicos.'),
  programmaticContent: requiredText('Informe o conteúdo programático.'),
  topics: requiredText('Informe os assuntos.'),
  concepts: requiredText('Informe os conceitos.'),
  bnccCompetency: requiredText('Informe a competência relacionada.'),
  teachingStrategy: requiredText('Informe a estratégia de ensino.'),
  lessonSteps: requiredText('Informe as etapas da aula.'),
  activityDescription: requiredText('Descreva as atividades.'),
  teachingMaterials: requiredText('Informe os materiais didáticos.'),
  technologicalResources: requiredText('Informe os recursos tecnológicos.'),
  evaluationStrategy: requiredText('Informe a estratégia de avaliação.'),
  evaluationCriteria: requiredText('Informe os critérios de avaliação.'),
  evaluationInstruments: requiredText('Informe os instrumentos de avaliação.'),
});

export const lessonPlanInputSchema = z.object({
  classId: z.coerce.number().int().positive('Selecione a turma.'),
  subjectId: z.coerce.number().int().positive('Selecione a disciplina.'),
  teacherId: z.coerce.number().int().positive('Selecione o educador.'),
  title: requiredText('Informe o título do planejamento.'),
  scheduledOn: requiredDate('Informe a data da aula.'),
  status: optionalText,
  level: z.enum(['ANNUAL', 'PERIOD', 'MONTHLY', 'WEEKLY', 'LESSON']),
  parentId: optionalInt,
  periodId: z.coerce.number().int().positive('Selecione o período.'),
  referenceStart: requiredDate('Informe o início da referência.'),
  referenceEnd: requiredDate('Informe o fim da referência.'),
  objective: requiredText('Informe o objetivo geral.'),
  provocation: requiredText('Informe a pergunta provocadora.'),
  referencesText: requiredText('Informe as referências.'),
  warmup: requiredText('Informe a acolhida.'),
  creation: requiredText('Informe a criação.'),
  sharing: requiredText('Informe o compartilhamento.'),
  resources: requiredText('Informe os recursos.'),
  methodology: requiredText('Informe a metodologia.'),
  activities: requiredText('Informe as atividades.'),
  evaluation: requiredText('Informe a avaliação.'),
  notes: requiredText('Informe as observações.'),
  bnccSkills: z.array(z.string().trim().min(1)).min(1, 'Informe ao menos uma habilidade BNCC.'),
  details: lessonPlanDetailsSchema,
});

export const lessonPlanCommentInputSchema = z.object({
  comment: z.string().min(1, 'Informe o comentário.'),
});

export const lessonPlanCopyInputSchema = z.object({
  title: optionalText,
  classId: optionalInt,
  subjectId: optionalInt,
  scheduledOn: optionalDate,
});

export const calendarEventSchema = z.object({
  date: requiredDate('Informe a data inicial do evento.'),
  endDate: requiredDate('Informe a data final do evento.'),
  time: requiredTime('Informe o horário do evento.'),
  title: requiredText('Informe o título do evento.'),
  type: z.enum(['AULA', 'FERIADO', 'RECESSO', 'REUNIAO', 'AVALIACAO', 'EVENTO_INSTITUCIONAL', 'ATIVIDADE_ESPECIAL']),
  classIds: z.array(z.coerce.number().int().positive()).min(1, 'Selecione ao menos uma turma.'),
  description: requiredText('Informe a descrição do evento.'),
});

export const academicCalendarInputSchema = z.object({
  year: z.coerce.number().int().positive('Selecione o ano letivo.'),
  name: requiredText('Informe o nome do calendário.'),
  startsOn: requiredDate('Informe o início do calendário.'),
  endsOn: requiredDate('Informe o fim do calendário.'),
  events: z.array(calendarEventSchema).min(1, 'Informe ao menos um evento.'),
  active: z.boolean().optional().default(true),
});

export const academicPeriodInputSchema = z.object({
  name: requiredText('Informe o nome do período.'),
  startsOn: requiredDate('Informe o início do período.'),
  endsOn: requiredDate('Informe o fim do período.'),
});

export const academicPeriodCreateSchema = academicPeriodInputSchema.extend({
  year: z.coerce.number().int().positive('Selecione o ano letivo.'),
});

export const classScheduleInputSchema = z.object({
  classId: z.coerce.number().int().positive('Selecione a turma.'),
  subjectId: z.coerce.number().int().positive('Selecione a disciplina.'),
  weekday: z.coerce.number().int().min(1).max(7),
  startsAt: requiredTime('Informe o horário inicial.'),
  endsAt: requiredTime('Informe o horário final.'),
  room: optionalText,
  active: z.boolean().optional().default(true),
});

export const lessonRecordInputSchema = z.object({
  planId: z.coerce.number().int().positive('Selecione o planejamento.'),
  classId: z.coerce.number().int().positive('Selecione a turma.'),
  subjectId: z.coerce.number().int().positive('Selecione a disciplina.'),
  teacherId: z.coerce.number().int().positive('Selecione o educador.'),
  date: requiredDate('Informe a data da aula.'),
  content: requiredText('Informe o conteúdo realizado.'),
  activities: requiredText('Informe as atividades.'),
  homework: requiredText('Informe a tarefa de casa.'),
  occurrences: requiredText('Informe as ocorrências.'),
  notes: requiredText('Informe as observações.'),
  meeting: optionalInt,
});

export const homeworkInputSchema = z.object({
  title: requiredText('Informe o título da atividade.'),
  description: requiredText('Informe a descrição da atividade.'),
  dueOn: requiredDate('Informe a data de entrega.'),
});

export const occurrenceInputSchema = z.object({
  studentId: z.coerce.number().int().positive('Selecione o participante.'),
  description: requiredText('Descreva a ocorrência.'),
  severity: z.enum(['BAIXA', 'MEDIA', 'ALTA']),
});

export const scheduledLessonStatusSchema = z.object({
  status: z.enum(['PLANEJADA', 'REALIZADA', 'CANCELADA']),
});

export const phaseInputSchema = z.object({
  name: z.string().min(1, 'Informe o nome.'),
  phaseType: z.string().min(1, 'Informe o tipo.'),
  position: z.coerce.number().int().min(1),
  required: z.boolean().optional().default(true),
  active: z.boolean().optional().default(true),
});

export const settingsInputSchema = z.object({
  portalEnabled: z.boolean().optional().default(false),
  reenrollmentEnabled: z.boolean().optional().default(false),
  financialStageRequired: z.boolean().optional().default(false),
  documentsRequiredBeforeApproval: z.boolean().optional().default(false),
  instructions: optionalText,
  terms: optionalText,
});

export const applicationInputSchema = z.object({
  year: z.coerce.number().int(),
  desiredClass: optionalInt,
  kind: z.string().min(1, 'Informe o tipo.'),
  origin: optionalText,
  studentId: optionalInt,
  student: studentInputSchema,
});

export const applicationStatusInputSchema = z.object({
  status: z.string().min(1, 'Informe a situação.'),
  reviewNotes: optionalText,
});

export const convertApplicationInputSchema = z.object({
  schoolClass: z.coerce.number().int(),
  origin: optionalText,
});

export const invitationInputSchema = z.object({
  guardian: optionalInt,
  channel: z.string().min(1, 'Informe o canal.'),
  destinationClass: optionalInt,
  validDays: optionalInt,
});

export const meetingInputSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.'),
  topic: z.string().min(1, 'Informe o tema.'),
  subject: optionalInt,
});

export const attendanceBatchSchema = z.object({
  entries: z.array(
    z.object({
      enrollment: z.coerce.number().int(),
      status: z.string().min(1, 'Informe a presença.'),
      notes: z.union([z.string(), z.null()]).optional(),
    }),
  ),
});

export const loginInputSchema = z.object({
  email: z.string().min(1, 'Informe o e-mail.'),
  password: z.string().min(1, 'Informe a senha.'),
});

export const verifyInputSchema = z.object({
  challengeId: z.string().min(1, 'Informe o desafio.'),
  code: z.string().min(1, 'Informe o código.'),
});

export const magicLinkInputSchema = z.object({
  accessToken: z.string().min(1, 'Link inválido.'),
  refreshToken: z.union([z.string(), z.null()]).optional(),
  expiresIn: z.union([z.number(), z.null()]).optional(),
});

export const resendInputSchema = z.object({
  challengeId: z.string().min(1, 'Desafio inválido.'),
});

export const unitSelectionInputSchema = z.object({
  unit: z.coerce.number().int(),
});

export const accessRequestInputSchema = z.object({
  fullName: z.string().min(1, 'Informe o nome.'),
  cpf: optionalText,
  email: optionalText,
  phone: optionalText,
  birthDate: optionalDate,
  unit: z.coerce.number().int(),
  message: optionalText,
});

export const profileInputSchema = z.object({
  name: z.string().min(1, 'Informe seu nome.'),
});

export const invitationAdminInputSchema = z.object({
  email: optionalText,
  personId: optionalInt,
  unit: z.coerce.number().int(),
  profileId: z.coerce.number().int(),
  validFrom: optionalDate,
  validUntil: optionalDate,
});

export const accessUpdateInputSchema = z.object({
  accessId: optionalInt,
  unit: z.coerce.number().int(),
  profileId: z.coerce.number().int(),
  validFrom: optionalDate,
  validUntil: optionalDate,
  active: z.boolean().optional().default(true),
});

export const approveRequestInputSchema = z.object({
  profileId: optionalInt,
  personId: optionalInt,
  notes: optionalText,
});

export const reviewInputSchema = z.object({
  notes: optionalText,
});

export const permissionOverrideInputSchema = z.object({
  code: z.string().min(1),
  effect: z.string().min(1),
  scope: z.union([z.string(), z.null(), z.undefined()]).optional(),
  resourceId: optionalInt,
});

export const profilePermissionInputSchema = z.object({
  permissions: z.array(z.string().trim().min(1)),
});

export const userPermissionInputSchema = z.object({
  unit: z.coerce.number().int(),
  overrides: z.array(permissionOverrideInputSchema).optional().default([]),
});

export const resetInputSchema = z.object({
  confirmation: optionalText,
});

export const rolesInputSchema = z.object({
  roles: z.array(z.string()).nullish(),
});

export const roleInputSchema = z.object({
  role: z.string().min(1, 'Informe o papel.'),
});

export const responsibilityInputSchema = z.object({
  person: z.coerce.number().int(),
  relationship: z.string().min(1, 'Informe o vínculo.'),
  legalResponsible: z.boolean().optional().default(false),
  authorizedPickup: z.boolean().optional().default(true),
  livesWithStudent: z.boolean().optional().default(false),
  priority: z.coerce.number().int().min(1),
});

export const expectationInputSchema = z.object({
  requirement: z.coerce.number().int(),
  status: z.string().min(1, 'Informe a situação.'),
  notes: optionalText,
});

export async function parseBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ValidationError({ body: 'JSON inválido.' });
  }
  return parseValue(schema, raw);
}

export function parseValue<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    const details: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.length ? issue.path.join('.') : 'body';
      if (!(key in details)) details[key] = issue.message;
    }
    throw new ValidationError(details);
  }
  return parsed.data;
}

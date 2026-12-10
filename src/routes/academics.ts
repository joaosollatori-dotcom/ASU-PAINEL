import { sql, type Database } from '../db/client';
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requirePermission } from '../auth/middleware';
import { hasPermission, isNetworkAdmin, type AuthContext } from '../auth/context';
import { fileResponse, noContent } from '../lib/http';
import {
  academicCalendarInputSchema,
  classScheduleInputSchema,
  homeworkInputSchema,
  lessonPlanCommentInputSchema,
  lessonPlanCopyInputSchema,
  lessonMaterialInputSchema,
  lessonPlanInputSchema,
  lessonRecordInputSchema,
  occurrenceInputSchema,
  diaryEntryInputSchema,
} from '../lib/validation';
import { parseBody, parseValue } from '../lib/validation';
import { descriptiveResults, diary, removeDiaryEntry, results, saveDiary, saveDiaryEntry } from '../services/grades';
import {
  addAttachment,
  approve as approveLessonPlan,
  attachmentFile,
  attachments,
  comment as commentLessonPlan,
  copy as copyLessonPlan,
  create as createLessonPlan,
  get as getLessonPlan,
  list as listLessonPlans,
  queue as reviewQueue,
  remove as removeLessonPlan,
  removeAttachment,
  returnForChanges as returnLessonPlan,
  reviews as lessonPlanReviews,
  startReview as startLessonPlanReview,
  submit as submitLessonPlan,
  update as updateLessonPlan,
  versions as lessonPlanVersions,
} from '../services/lesson-plans';
import { create as createLessonMaterial, list as listLessonMaterials, materialFile } from '../services/lesson-materials';
import {
  addHomework,
  addOccurrence,
  updateOccurrence,
  removeOccurrence,
  create as createLessonRecord,
  get as getLessonRecord,
  list as listLessonRecords,
  remove as removeLessonRecord,
  update as updateLessonRecord,
} from '../services/lesson-records';
import {
  calendars,
  generateScheduledLessons,
  removeCalendar,
  removeSchedule,
  saveCalendar,
  saveSchedule,
  scheduledLessons,
  schedules,
  updateCalendar,
  updateSchedule,
} from '../services/academic';
import { accessibleClassIds, canAccessResource, ownPersonId, permissionScopes, requireResource } from '../auth/authorization';
import { portal } from '../services/portal';
import { insightReport, insights } from '../services/intelligence';
import { AccessDeniedError, BusinessError, NotFoundError } from '../lib/errors';

export const academics = new Hono<AppEnv>();

academics.get('/api/v1/units/:unitId/classes/:classId/diary', requirePermission('grades.read'), async (c) =>
  c.json(await diary(
    c.get('db'),
    Number(c.req.param('unitId')),
    Number(c.req.param('classId')),
    Number(c.req.query('subject')),
    String(c.req.query('date') ?? ''),
  )),
);

academics.put('/api/v1/units/:unitId/classes/:classId/diary', requirePermission('grades.write'), async (c) => {
  const body = (await c.req.json()) as {
    subject: number;
    date: string;
    hadClass: boolean;
    entries: { enrollment: number; grade: number | null; attendance: 'P' | 'F' | null; notes?: string }[];
  };
  return c.json(await saveDiary(
    c.get('db'),
    Number(c.req.param('unitId')),
    Number(c.req.param('classId')),
    Number(body.subject),
    String(body.date),
    Boolean(body.hadClass),
    body.entries ?? [],
  ));
});

academics.put('/api/v1/units/:unitId/classes/:classId/diary/:subject/:date/entries/:enrollment', requirePermission('grades.write'), async (c) => {
  const input = await parseBody(c, diaryEntryInputSchema);
  return c.json(await saveDiaryEntry(
    c.get('db'),
    Number(c.req.param('unitId')),
    Number(c.req.param('classId')),
    Number(c.req.param('subject')),
    String(c.req.param('date')),
    Number(c.req.param('enrollment')),
    { enrollment: Number(c.req.param('enrollment')), ...input, grade: input.grade ?? null },
  ));
});

academics.delete('/api/v1/units/:unitId/classes/:classId/diary/:subject/:date/entries/:enrollment', requirePermission('grades.write'), async (c) =>
  c.json(await removeDiaryEntry(
    c.get('db'),
    Number(c.req.param('unitId')),
    Number(c.req.param('classId')),
    Number(c.req.param('subject')),
    String(c.req.param('date')),
    Number(c.req.param('enrollment')),
  )),
);

academics.get('/api/v1/units/:unitId/classes/:classId/results', requirePermission('grades.read'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const classId = Number(c.req.param('classId'));
  const month = c.req.query('month');
  const subjectId = Number(c.req.query('subject') || 0);
  if (month && subjectId) return c.json(await descriptiveResults(c.get('db'), unit, classId, subjectId, month));
  return c.json(await results(c.get('db'), unit, classId));
});

academics.get('/api/v1/units/:unitId/lesson-plans', requirePermission('lessons.read'), async (c) => {
  const classId = c.req.query('classId');
  return c.json(await listLessonPlans(c.get('db'), Number(c.req.param('unitId')), classId ? Number(classId) : null));
});

academics.post('/api/v1/units/:unitId/lesson-plans', requirePermission('lessons.manage'), async (c) => {
  const input = await parseBody(c, lessonPlanInputSchema);
  return c.json(await createLessonPlan(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

academics.put('/api/v1/units/:unitId/lesson-plans/:id', requirePermission('lessons.manage'), async (c) => {
  const input = await parseBody(c, lessonPlanInputSchema);
  return c.json(await updateLessonPlan(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input));
});

academics.delete('/api/v1/units/:unitId/lesson-plans/:id', requirePermission('lessons.manage'), async (c) => {
  await removeLessonPlan(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')));
  return noContent(c);
});

academics.get('/api/v1/units/:unitId/lesson-plans/:id/attachments', requirePermission('lessons.read'), async (c) =>
  c.json(await attachments(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')))),
);

academics.post('/api/v1/units/:unitId/lesson-plans/:id/attachments', requirePermission('lessons.manage'), async (c) => {
  const form = await c.req.formData();
  return c.json(
    await addAttachment(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), form.get('file') as File | null),
    201,
  );
});

academics.get('/api/v1/units/:unitId/lesson-plans/:id/attachments/:attachment/download', requirePermission('lessons.read'), async (c) => {
  const result = await attachmentFile(
    c.get('db'),
    Number(c.req.param('unitId')),
    Number(c.req.param('id')),
    Number(c.req.param('attachment')),
  );
  return fileResponse(c, result.content, result.mimeType, result.fileName);
});

academics.delete('/api/v1/units/:unitId/lesson-plans/:id/attachments/:attachment', requirePermission('lessons.manage'), async (c) => {
  await removeAttachment(
    c.get('db'),
    Number(c.req.param('unitId')),
    Number(c.req.param('id')),
    Number(c.req.param('attachment')),
  );
  return noContent(c);
});

academics.get('/api/v1/units/:unitId/lesson-materials', requirePermission('lessons.read'), async (c) =>
  c.json(await listLessonMaterials(c.get('db'), Number(c.req.param('unitId')), c.req.query('query') ?? '')),
);

academics.post('/api/v1/units/:unitId/lesson-materials', requirePermission('lessons.manage'), async (c) => {
  const form = await c.req.formData();
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : '';
  };
  const input = parseValue(lessonMaterialInputSchema, {
    source: field('source'),
    author: field('author'),
    youtubeUrl: field('youtubeUrl'),
    instagramUrl: field('instagramUrl'),
    siteUrl: field('siteUrl'),
    email: field('email'),
  });
  const files = form.getAll('files').filter((value): value is File => value instanceof File && value.size > 0);
  return c.json(await createLessonMaterial(c.get('db'), Number(c.req.param('unitId')), input, files, c.get('auth').userId), 201);
});

academics.get('/api/v1/units/:unitId/lesson-materials/:id/files/:file/download', requirePermission('lessons.read'), async (c) => {
  const result = await materialFile(
    c.get('db'),
    Number(c.req.param('unitId')),
    Number(c.req.param('id')),
    Number(c.req.param('file')),
  );
  return fileResponse(c, result.content, result.mimeType, result.fileName);
});

academics.get('/api/v1/units/:unitId/intelligence/insights', requirePermission('intelligence.read'), async (c) =>
  c.json(await insights(c.get('db'), Number(c.req.param('unitId')))),
);

academics.get('/api/v1/units/:unitId/intelligence/insights/:key', requirePermission('intelligence.read'), async (c) => {
  const key = c.req.param('key');
  if (!key) throw new NotFoundError('Ponto de atenção não encontrado. Escolha um card válido.');
  return c.json(await insightReport(c.get('db'), Number(c.req.param('unitId')), key));
});

academics.get('/api/v1/units/:unitId/portal', async (c) =>
  c.json(await portal(c.get('db'), c.get('auth'), Number(c.req.param('unitId')))),
);

async function calendarAccess(db: Database, auth: AuthContext, unit: number) {
  const admin = isNetworkAdmin(auth);
  const scopes = admin ? null : await permissionScopes(db, auth.appUserId, unit);
  const scope = (permission: string, id: number | null) => {
    if (admin) return 'NETWORK';
    if (!hasPermission(auth, permission)) return null;
    const entry = scopes?.get(permission);
    if (!entry || (entry.resourceId != null && entry.resourceId !== id)) return null;
    return entry.scope;
  };
  return {
    canCreate: ['OWN', 'UNIT', 'NETWORK'].includes(scope('calendar.create', null) ?? ''),
    ownerFilter(action: 'update' | 'delete', id: number): string | null | undefined {
      const any = scope(`calendar.${action}.any`, id);
      const own = scope(`calendar.${action}.own`, id);
      if (any === 'NETWORK' || any === 'UNIT') return null;
      if (auth.userId && (any === 'OWN' || (own && own !== 'CLASS'))) return auth.userId;
      return undefined;
    },
  };
}

function requireCalendarAction(owner: string | null | undefined): string | null {
  if (owner === undefined) throw new AccessDeniedError('Você não tem permissão para esta ação no calendário. Solicite acesso ao administrador da unidade.');
  return owner;
}

academics.get('/api/v1/units/:unitId/academic/calendars', requirePermission('calendar.read'), async (c) => {
  const year = c.req.query('year');
  const auth = c.get('auth');
  const db = c.get('db');
  const unit = Number(c.req.param('unitId'));
  const access = await calendarAccess(db, auth, unit);
  const list = await calendars(db, unit, year ? Number(year) : null);
  return c.json(list.map(({ createdBy, ...item }) => {
    const can = (action: 'update' | 'delete') => {
      const owner = access.ownerFilter(action, item.id);
      return owner === null || owner === createdBy;
    };
    return {
      ...item,
      canEdit: can('update'),
      canDelete: can('delete'),
    };
  }));
});

academics.post('/api/v1/units/:unitId/academic/calendars', requirePermission('calendar.create'), async (c) => {
  const input = await parseBody(c, academicCalendarInputSchema);
  const auth = c.get('auth');
  const db = c.get('db');
  const unit = Number(c.req.param('unitId'));
  requireCalendarAction((await calendarAccess(db, auth, unit)).canCreate ? null : undefined);
  const { createdBy, ...created } = await saveCalendar(db, unit, input, auth.dev ? null : auth.userId);
  return c.json(created, 201);
});

academics.put('/api/v1/units/:unitId/academic/calendars/:id', requirePermission(null), async (c) => {
  const db = c.get('db');
  const unit = Number(c.req.param('unitId'));
  const id = Number(c.req.param('id'));
  const access = await calendarAccess(db, c.get('auth'), unit);
  const owner = requireCalendarAction(access.ownerFilter('update', id));
  const input = await parseBody(c, academicCalendarInputSchema);
  const { createdBy, ...updated } = await updateCalendar(db, unit, id, input, owner);
  return c.json(updated);
});

academics.delete('/api/v1/units/:unitId/academic/calendars/:id', requirePermission(null), async (c) => {
  const db = c.get('db');
  const unit = Number(c.req.param('unitId'));
  const id = Number(c.req.param('id'));
  const access = await calendarAccess(db, c.get('auth'), unit);
  await removeCalendar(db, unit, id, requireCalendarAction(access.ownerFilter('delete', id)));
  return noContent(c);
});

academics.get('/api/v1/units/:unitId/academic/schedules', requirePermission('schedules.read'), async (c) => {
  const classId = c.req.query('classId');
  const unit = Number(c.req.param('unitId'));
  const scope = await lessonScope(c, unit, classId ? Number(classId) : null, 'schedules.read');
  const auth = c.get('auth');
  let result = await schedules(c.get('db'), unit, scope.classId);
  if (auth.profileCodes.has('TEACHER') && !auth.profileCodes.has('UNIT_DIRECTOR') && !auth.profileCodes.has('NETWORK_ADMIN') && scope.classId == null) {
    const allowed = new Set(await accessibleClassIds(c.get('db'), auth.appUserId, unit));
    result = result.filter((entry) => allowed.has(entry.classId));
  }
  return c.json(result);
});

academics.post('/api/v1/units/:unitId/academic/schedules', requirePermission('schedules.manage'), async (c) => {
  const input = await parseBody(c, classScheduleInputSchema);
  await requireResource(c.get('db'), c.get('auth'), 'schedules.manage', {
    unit: Number(c.req.param('unitId')),
    classId: input.classId,
  });
  return c.json(await saveSchedule(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

academics.put('/api/v1/units/:unitId/academic/schedules/:id', requirePermission('schedules.manage'), async (c) => {
  const input = await parseBody(c, classScheduleInputSchema);
  const unit = Number(c.req.param('unitId'));
  await requireResource(c.get('db'), c.get('auth'), 'schedules.manage', { unit, classId: input.classId });
  return c.json(await updateSchedule(c.get('db'), unit, Number(c.req.param('id')), input));
});

academics.delete('/api/v1/units/:unitId/academic/schedules/:id', requirePermission('schedules.manage'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const id = Number(c.req.param('id'));
  const found = (await schedules(c.get('db'), unit)).find((entry) => entry.id === id);
  if (!found) throw new NotFoundError('Horário não encontrado. Atualize a página e selecione um horário existente.');
  await requireResource(c.get('db'), c.get('auth'), 'schedules.manage', { unit, classId: found.classId });
  await removeSchedule(c.get('db'), unit, id);
  return noContent(c);
});

academics.get('/api/v1/units/:unitId/academic/scheduled-lessons', requirePermission('schedules.read'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const auth = c.get('auth');
  const classId = c.req.query('classId');
  const teacherId = c.req.query('teacherId');
  const scope = await lessonScope(c, unit, classId ? Number(classId) : null, 'schedules.read');
  const own = await ownPersonId(c.get('db'), auth.appUserId, unit);
  const isTeacherOnly = auth.profileCodes.has('TEACHER') && !auth.profileCodes.has('UNIT_DIRECTOR') && !auth.profileCodes.has('NETWORK_ADMIN');
  if (isTeacherOnly) {
    return c.json(await scheduledLessons(c.get('db'), unit, {
      classId: scope.classId,
      teacherId: own,
      from: c.req.query('from') ?? null,
      to: c.req.query('to') ?? null,
      status: c.req.query('status') ?? null,
    }));
  }
  const isStudentOnly = auth.profileCodes.has('STUDENT') && !auth.profileCodes.has('NETWORK_ADMIN');
  return c.json(await scheduledLessons(c.get('db'), unit, {
    classId: scope.classId,
    teacherId: isStudentOnly ? null : teacherId ? Number(teacherId) : null,
    from: c.req.query('from') ?? null,
    to: c.req.query('to') ?? null,
    status: c.req.query('status') ?? null,
  }));
});

academics.post('/api/v1/units/:unitId/academic/scheduled-lessons/generate', requirePermission('schedules.manage'), async (c) => {
  const body = (await c.req.json()) as { classId: number; from: string; to: string };
  const unit = Number(c.req.param('unitId'));
  await requireResource(c.get('db'), c.get('auth'), 'schedules.manage', { unit, classId: Number(body.classId) });
  return c.json(await generateScheduledLessons(c.get('db'), unit, Number(body.classId), String(body.from), String(body.to)), 201);
});

academics.get('/api/v1/units/:unitId/lesson-plans', requirePermission('lessons.read'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const auth = c.get('auth');
  const scope = await lessonScope(c, unit, c.req.query('classId') ? Number(c.req.query('classId')) : null, 'lessons.read');
  const studentOnly = auth.profileCodes.has('STUDENT') && !auth.profileCodes.has('NETWORK_ADMIN');
  return c.json(await listLessonPlans(c.get('db'), unit, {
    classId: scope.classId,
    teacherId: scope.teacherId,
    status: studentOnly ? 'APROVADO' : c.req.query('status') ?? null,
    level: c.req.query('level') ?? null,
    parentId: c.req.query('parentId') ? Number(c.req.query('parentId')) : null,
    from: c.req.query('from') ?? null,
    to: c.req.query('to') ?? null,
    query: c.req.query('query') ?? null,
  }));
});

academics.get('/api/v1/units/:unitId/lesson-plans/queue', requirePermission('lessons.review'), async (c) =>
  c.json(await reviewQueue(c.get('db'), Number(c.req.param('unitId')), {
    status: c.req.query('status') ?? null,
    teacherId: c.req.query('teacherId') ? Number(c.req.query('teacherId')) : null,
  })),
);

academics.get('/api/v1/units/:unitId/lesson-plans/:id', requirePermission('lessons.read'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const auth = c.get('auth');
  const plan = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  if (auth.profileCodes.has('STUDENT') && !auth.profileCodes.has('NETWORK_ADMIN')) {
    await lessonScope(c, unit, plan.classId, 'lessons.read');
    if (plan.status !== 'APROVADO') throw new AccessDeniedError('Este planejamento ainda não foi aprovado. Envie-o para revisão e aguarde a aprovação antes de continuar.');
  } else {
    await requireResource(c.get('db'), auth, 'lessons.read', { unit, classId: plan.classId, teacherId: plan.teacherId });
  }
  return c.json(plan);
});

academics.post('/api/v1/units/:unitId/lesson-plans', requirePermission('lessons.manage'), async (c) => {
  const input = await parseBody(c, lessonPlanInputSchema);
  const unit = Number(c.req.param('unitId'));
  if (input.classId != null) await requireResource(c.get('db'), c.get('auth'), 'lessons.manage', { unit, classId: input.classId });
  return c.json(await createLessonPlan(c.get('db'), unit, input), 201);
});

academics.put('/api/v1/units/:unitId/lesson-plans/:id', requirePermission('lessons.manage'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const current = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'lessons.manage', { unit, classId: current.classId, teacherId: current.teacherId });
  const input = await parseBody(c, lessonPlanInputSchema);
  return c.json(await updateLessonPlan(c.get('db'), unit, current.id, input));
});

academics.delete('/api/v1/units/:unitId/lesson-plans/:id', requirePermission('lessons.manage'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const current = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'lessons.manage', { unit, classId: current.classId, teacherId: current.teacherId });
  await removeLessonPlan(c.get('db'), unit, current.id);
  return noContent(c);
});

academics.post('/api/v1/units/:unitId/lesson-plans/:id/submit', requirePermission('lessons.manage'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const current = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'lessons.manage', { unit, classId: current.classId, teacherId: current.teacherId });
  const body = await c.req.json().catch(() => ({})) as { comment?: string };
  return c.json(await submitLessonPlan(c.get('db'), unit, current.id, body.comment ?? '', c.get('auth').userId));
});

academics.post('/api/v1/units/:unitId/lesson-plans/:id/start-review', requirePermission('lessons.review'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const plan = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'lessons.review', { unit, classId: plan.classId, teacherId: plan.teacherId });
  return c.json(await startLessonPlanReview(c.get('db'), unit, plan.id, c.get('auth').userId));
});

academics.post('/api/v1/units/:unitId/lesson-plans/:id/approve', requirePermission('lessons.approve'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const plan = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'lessons.approve', { unit, classId: plan.classId, teacherId: plan.teacherId });
  const input = await parseBody(c, lessonPlanCommentInputSchema.partial());
  return c.json(await approveLessonPlan(c.get('db'), unit, plan.id, input.comment ?? '', c.get('auth').userId));
});

academics.post('/api/v1/units/:unitId/lesson-plans/:id/return', requirePermission('lessons.approve'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const plan = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'lessons.approve', { unit, classId: plan.classId, teacherId: plan.teacherId });
  const input = await parseBody(c, lessonPlanCommentInputSchema);
  return c.json(await returnLessonPlan(c.get('db'), unit, plan.id, input.comment, c.get('auth').userId));
});

academics.post('/api/v1/units/:unitId/lesson-plans/:id/comment', requirePermission('lessons.review'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const plan = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'lessons.review', { unit, classId: plan.classId, teacherId: plan.teacherId });
  const input = await parseBody(c, lessonPlanCommentInputSchema);
  return c.json(await commentLessonPlan(c.get('db'), unit, plan.id, input.comment, c.get('auth').userId));
});

academics.post('/api/v1/units/:unitId/lesson-plans/:id/copy', requirePermission('lessons.manage'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const source = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'lessons.manage', { unit, classId: source.classId, teacherId: source.teacherId });
  const input = await parseBody(c, lessonPlanCopyInputSchema);
  if (input.classId != null) await requireResource(c.get('db'), c.get('auth'), 'lessons.manage', { unit, classId: input.classId });
  return c.json(await copyLessonPlan(c.get('db'), unit, source.id, input), 201);
});

academics.get('/api/v1/units/:unitId/lesson-plans/:id/versions', requirePermission('lessons.read'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const plan = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'lessons.read', { unit, classId: plan.classId, teacherId: plan.teacherId });
  return c.json(await lessonPlanVersions(c.get('db'), unit, plan.id));
});

academics.get('/api/v1/units/:unitId/lesson-plans/:id/reviews', requirePermission('lessons.read'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const plan = await getLessonPlan(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'lessons.read', { unit, classId: plan.classId, teacherId: plan.teacherId });
  return c.json(await lessonPlanReviews(c.get('db'), unit, plan.id));
});

academics.get('/api/v1/units/:unitId/lesson-records', requirePermission('records.read'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const scope = await lessonScope(c, unit, c.req.query('classId') ? Number(c.req.query('classId')) : null, 'records.read');
  return c.json(await listLessonRecords(c.get('db'), unit, {
    classId: scope.classId,
    planId: c.req.query('planId') ? Number(c.req.query('planId')) : null,
    subjectId: c.req.query('subjectId') ? Number(c.req.query('subjectId')) : null,
    teacherId: scope.teacherId,
    from: c.req.query('from') ?? null,
    to: c.req.query('to') ?? null,
  }));
});

academics.post('/api/v1/units/:unitId/lesson-records', requirePermission('records.manage'), async (c) => {
  const input = await parseBody(c, lessonRecordInputSchema);
  const unit = Number(c.req.param('unitId'));
  await requireResource(c.get('db'), c.get('auth'), 'records.manage', { unit, classId: input.classId });
  return c.json(await createLessonRecord(c.get('db'), unit, input), 201);
});

academics.put('/api/v1/units/:unitId/lesson-records/:id', requirePermission('records.manage'), async (c) => {
  const input = await parseBody(c, lessonRecordInputSchema);
  const unit = Number(c.req.param('unitId'));
  const current = await getLessonRecord(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'records.manage', { unit, classId: current.classId });
  await requireResource(c.get('db'), c.get('auth'), 'records.manage', { unit, classId: input.classId });
  return c.json(await updateLessonRecord(c.get('db'), unit, current.id, input));
});

academics.delete('/api/v1/units/:unitId/lesson-records/:id', requirePermission('records.manage'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const current = await getLessonRecord(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'records.manage', { unit, classId: current.classId });
  await removeLessonRecord(c.get('db'), unit, current.id);
  return noContent(c);
});

academics.post('/api/v1/units/:unitId/lesson-records/:id/homework', requirePermission('records.manage'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const current = await getLessonRecord(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'records.manage', { unit, classId: current.classId });
  const input = await parseBody(c, homeworkInputSchema);
  return c.json(await addHomework(c.get('db'), unit, current.id, input), 201);
});

academics.post('/api/v1/units/:unitId/lesson-records/:id/occurrences', requirePermission('records.manage'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const current = await getLessonRecord(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'records.manage', { unit, classId: current.classId });
  const input = await parseBody(c, occurrenceInputSchema);
  return c.json(await addOccurrence(c.get('db'), unit, current.id, input), 201);
});

academics.put('/api/v1/units/:unitId/lesson-records/:id/occurrences/:occurrenceId', requirePermission('records.manage'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const current = await getLessonRecord(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'records.manage', { unit, classId: current.classId });
  const input = await parseBody(c, occurrenceInputSchema);
  return c.json(await updateOccurrence(c.get('db'), unit, current.id, Number(c.req.param('occurrenceId')), input));
});

academics.delete('/api/v1/units/:unitId/lesson-records/:id/occurrences/:occurrenceId', requirePermission('records.manage'), async (c) => {
  const unit = Number(c.req.param('unitId'));
  const current = await getLessonRecord(c.get('db'), unit, Number(c.req.param('id')));
  await requireResource(c.get('db'), c.get('auth'), 'records.manage', { unit, classId: current.classId });
  await removeOccurrence(c.get('db'), unit, current.id, Number(c.req.param('occurrenceId')));
  return noContent(c);
});

async function lessonScope(
  c: any,
  unit: number,
  requestedClassId: number | null,
  permission: string,
): Promise<{ classId: number | null; teacherId: number | null }> {
  const auth = c.get('auth');
  const db = c.get('db');
  const network = auth.profileCodes.has('NETWORK_ADMIN');
  const director = auth.profileCodes.has('UNIT_DIRECTOR');
  const teacher = auth.profileCodes.has('TEACHER');
  const student = auth.profileCodes.has('STUDENT');

  if (student && !network) {
    const person = await ownPersonId(db, auth.appUserId, unit);
    const ownClass = person == null ? null : await c.get('db').execute(sql`
      SELECT e.class FROM enrollments e WHERE e.unit = ${unit} AND e.student = ${person} AND e.status = 'Ativa'
      ORDER BY e.id DESC LIMIT 1
    `);
    const classId = Number(Array.from(ownClass as unknown as Record<string, unknown>[])[0]?.class ?? 0) || null;
    if (classId == null) throw new AccessDeniedError('Nenhuma matrícula ativa encontrada para este aluno. Regularize a matrícula antes de acessar.');
    if (requestedClassId != null && requestedClassId !== classId) throw new AccessDeniedError('Você só pode acessar a própria turma. Selecione a turma do aluno.');
    return { classId, teacherId: null };
  }

  if (teacher && !director && !network) {
    const person = await ownPersonId(db, auth.appUserId, unit);
    if (requestedClassId != null) {
      const allowed = await canAccessResource(db, auth, permission, { unit, classId: requestedClassId, teacherId: person });
      if (!allowed) throw new AccessDeniedError('Você só pode acessar as turmas em que leciona. Selecione uma dessas turmas.');
    }
    return { classId: requestedClassId, teacherId: person };
  }

  if (requestedClassId != null) {
    const allowed = await canAccessResource(db, auth, permission, { unit, classId: requestedClassId });
    if (!allowed) throw new AccessDeniedError('Você não tem permissão para acessar esta turma. Solicite acesso ao administrador da unidade.');
  }
  return { classId: requestedClassId, teacherId: null };
}

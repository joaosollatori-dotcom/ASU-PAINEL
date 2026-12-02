import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requirePermission } from '../auth/middleware';
import { fileResponse, noContent } from '../lib/http';
import { attendanceBatchSchema, lessonPlanInputSchema, meetingInputSchema } from '../lib/validation';
import { parseBody } from '../lib/validation';
import { closePeriod, diary, results, saveDiary } from '../services/grades';
import { attendance, create as createMeeting, list as listMeetings, saveAttendance, update as updateMeeting } from '../services/meetings';
import {
  addAttachment,
  attachmentFile,
  attachments,
  create as createLessonPlan,
  list as listLessonPlans,
  remove as removeLessonPlan,
  removeAttachment,
  update as updateLessonPlan,
} from '../services/lesson-plans';
import { insights } from '../services/intelligence';

export const academics = new Hono<AppEnv>();

academics.get('/api/v1/units/:unitId/classes/:classId/diary', requirePermission('grades.read'), async (c) => {
  const subject = Number(c.req.query('subject'));
  const period = Number(c.req.query('period'));
  return c.json(await diary(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('classId')), subject, period));
});

academics.put('/api/v1/units/:unitId/classes/:classId/diary', requirePermission('grades.write'), async (c) => {
  const body = (await c.req.json()) as { subject: number; period: number; marks: { enrollment: number; grade: number; lessons: number; absences: number }[] };
  return c.json(await saveDiary(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('classId')), Number(body.subject), Number(body.period), body.marks ?? []));
});

academics.post('/api/v1/units/:unitId/classes/:classId/periods/:period/close', requirePermission('grades.close'), async (c) => {
  await closePeriod(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('classId')), Number(c.req.param('period')));
  return noContent(c);
});

academics.get('/api/v1/units/:unitId/classes/:classId/results', requirePermission('grades.read'), async (c) =>
  c.json(await results(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('classId')))),
);

academics.get('/api/v1/units/:unitId/classes/:schoolClass/meetings', requirePermission('grades.read'), async (c) =>
  c.json(await listMeetings(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('schoolClass')))),
);

academics.post('/api/v1/units/:unitId/classes/:schoolClass/meetings', requirePermission('grades.write'), async (c) => {
  const input = await parseBody(c, meetingInputSchema);
  return c.json(await createMeeting(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('schoolClass')), input.date, input.topic, input.subject ?? null), 201);
});

academics.put('/api/v1/units/:unitId/classes/:schoolClass/meetings/:meeting', requirePermission('grades.write'), async (c) => {
  const input = await parseBody(c, meetingInputSchema);
  return c.json(await updateMeeting(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('schoolClass')), Number(c.req.param('meeting')), input.date, input.topic, input.subject ?? null));
});

academics.get('/api/v1/units/:unitId/classes/:schoolClass/meetings/:meeting/attendance', requirePermission('grades.read'), async (c) =>
  c.json(await attendance(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('schoolClass')), Number(c.req.param('meeting')))),
);

academics.put('/api/v1/units/:unitId/classes/:schoolClass/meetings/:meeting/attendance', requirePermission('grades.write'), async (c) => {
  const input = await parseBody(c, attendanceBatchSchema);
  return c.json(await saveAttendance(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('schoolClass')), Number(c.req.param('meeting')), input.entries));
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

academics.get('/api/v1/units/:unitId/intelligence/insights', requirePermission('intelligence.read'), async (c) =>
  c.json(await insights(c.get('db'), Number(c.req.param('unitId')))),
);

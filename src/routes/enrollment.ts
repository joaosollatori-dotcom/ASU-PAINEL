import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requirePermission } from '../auth/middleware';
import { fileResponse, noContent } from '../lib/http';
import {
  documentInputSchema,
  enrollmentInputSchema,
  enrollmentUpdateInputSchema,
  expectationInputSchema,
  phaseInputSchema,
  settingsInputSchema,
  applicationInputSchema,
  applicationStatusInputSchema,
  convertApplicationInputSchema,
  invitationInputSchema,
  requiredDocumentInputSchema,
  uniformInputSchema,
  uniformSwapInputSchema,
  uniformStatusInputSchema,
} from '../lib/validation';
import { parseBody, parseValue } from '../lib/validation';
import {
  closeYear,
  create as createEnrollment,
  events,
  list as listEnrollments,
  recordHistory,
  reenroll,
  reenrollments,
  reportPdf,
  requireEnrollment,
  setStatus,
  transferClass,
  transferUnit,
  undoReenrollment,
  update as updateEnrollment,
} from '../services/enrollments';
import {
  acceptInvitation,
  addApplicationDocument,
  applicationDocuments,
  applicationFile,
  applications,
  convertApplication,
  createApplication,
  createInvitation,
  createPhase,
  deletePhase,
  invitationByToken,
  invitations,
  markInvitationSent,
  phases,
  preEnroll,
  requireApplication,
  saveSettings,
  settings,
  updateApplicationStatus,
  updatePhase,
} from '../services/enrollment-operations';
import {
  createRequiredDocument,
  deleteDocument,
  deleteUniform,
  documents,
  documentsOverview,
  download,
  downloadVersion,
  expectations,
  expectationsOverview,
  replaceFile,
  requestUniform,
  requiredDocuments,
  saveExpectation,
  swapUniform,
  uniforms,
  updateDocument,
  updateRequiredDocument,
  updateUniformStatus,
  upload,
  versions,
} from '../services/student-operations';

export const enrollment = new Hono<AppEnv>();

enrollment.get('/api/v1/units/:unitId/enrollments', requirePermission('enrollment.read'), async (c) =>
  c.json(await listEnrollments(c.get('db'), Number(c.req.param('unitId')), c.req.query('status') ?? '')),
);

enrollment.get('/api/v1/units/:unitId/enrollments/reenrollments', requirePermission('enrollment.read'), async (c) =>
  c.json(await reenrollments(c.get('db'), Number(c.req.param('unitId')))),
);

enrollment.get('/api/v1/units/:unitId/enrollments/report.pdf', requirePermission('reports.read'), async (c) => {
  const year = c.req.query('year');
  return fileResponse(c, await reportPdf(c.get('db'), Number(c.req.param('unitId')), c.req.query('status') ?? '', year ? Number(year) : null), 'application/pdf', 'matriculas.pdf');
});

enrollment.post('/api/v1/units/:unitId/enrollments', requirePermission('enrollment.update'), async (c) => {
  const input = await parseBody(c, enrollmentInputSchema);
  return c.json(await createEnrollment(c.get('db'), Number(c.req.param('unitId')), input.student, input.schoolClass, input.origin), 201);
});

enrollment.post('/api/v1/units/:unitId/enrollments/close-year', requirePermission('enrollment.update'), async (c) => {
  const body = (await c.req.json()) as { year: number };
  return c.json(await closeYear(c.get('db'), Number(c.req.param('unitId')), Number(body.year)));
});

enrollment.post('/api/v1/units/:unitId/enrollments/history', requirePermission('enrollment.update'), async (c) => {
  const body = (await c.req.json()) as { year: number; schoolClass: number; students: number[] };
  return c.json(await recordHistory(c.get('db'), Number(c.req.param('unitId')), Number(body.year), Number(body.schoolClass), body.students ?? []));
});

enrollment.put('/api/v1/units/:unitId/enrollments/:id', requirePermission('enrollment.update'), async (c) => {
  const input = await parseBody(c, enrollmentUpdateInputSchema);
  return c.json(await updateEnrollment(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input.schoolClass, input.origin, input.status, input.notes, input.financialStatus, input.documentStatus));
});

enrollment.patch('/api/v1/units/:unitId/enrollments/:id/status', requirePermission('enrollment.approve'), async (c) => {
  const body = (await c.req.json()) as { status?: string };
  return c.json(await setStatus(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), body.status ?? ''));
});

enrollment.post('/api/v1/units/:unitId/enrollments/:id/class-transfer', requirePermission('enrollment.update'), async (c) => {
  const body = (await c.req.json()) as { destinationClass?: number };
  return c.json(await transferClass(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), Number(body.destinationClass)));
});

enrollment.post('/api/v1/units/:unitId/enrollments/:id/reenrollment', requirePermission('enrollment.update'), async (c) => {
  const body = (await c.req.json()) as { destinationClass?: number };
  return c.json(await reenroll(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), Number(body.destinationClass)));
});

enrollment.post('/api/v1/units/:unitId/enrollments/:id/undo-reenrollment', requirePermission('enrollment.update'), async (c) =>
  c.json(await undoReenrollment(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')))),
);

enrollment.post('/api/v1/units/:unitId/enrollments/:id/unit-transfer', requirePermission('enrollment.update'), async (c) => {
  const body = (await c.req.json()) as { destinationUnit?: number; destinationClass?: number };
  return c.json(await transferUnit(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), Number(body.destinationUnit), Number(body.destinationClass)));
});

enrollment.get('/api/v1/units/:unitId/enrollments/:id/events', requirePermission('enrollment.read'), async (c) =>
  c.json(await events(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')))),
);

enrollment.get('/api/v1/units/:unitId/enrollment-settings/:yearId', requirePermission('enrollment.read'), async (c) =>
  c.json(await settings(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('yearId')))),
);

enrollment.put('/api/v1/units/:unitId/enrollment-settings/:yearId', requirePermission('settings.manage'), async (c) => {
  const input = await parseBody(c, settingsInputSchema);
  return c.json(await saveSettings(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('yearId')), input));
});

enrollment.get('/api/v1/units/:unitId/enrollment-settings/:yearId/phases', requirePermission('enrollment.read'), async (c) =>
  c.json(await phases(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('yearId')))),
);

enrollment.post('/api/v1/units/:unitId/enrollment-settings/:yearId/phases', requirePermission('settings.manage'), async (c) => {
  const input = await parseBody(c, phaseInputSchema);
  return c.json(await createPhase(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('yearId')), input), 201);
});

enrollment.put('/api/v1/units/:unitId/enrollment-settings/:yearId/phases/:id', requirePermission('settings.manage'), async (c) => {
  const input = await parseBody(c, phaseInputSchema);
  return c.json(await updatePhase(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('yearId')), Number(c.req.param('id')), input));
});

enrollment.delete('/api/v1/units/:unitId/enrollment-settings/:yearId/phases/:id', requirePermission('settings.manage'), async (c) => {
  await deletePhase(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('yearId')), Number(c.req.param('id')));
  return noContent(c);
});

enrollment.get('/api/v1/units/:unitId/enrollment-applications', requirePermission('enrollment.read'), async (c) =>
  c.json(await applications(c.get('db'), Number(c.req.param('unitId')), c.req.query('status') ?? '')),
);

enrollment.post('/api/v1/units/:unitId/enrollment-applications', requirePermission('enrollment.create'), async (c) => {
  const input = await parseBody(c, applicationInputSchema);
  return c.json(await createApplication(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

enrollment.put('/api/v1/units/:unitId/enrollment-applications/:id/status', requirePermission('enrollment.approve'), async (c) => {
  const input = await parseBody(c, applicationStatusInputSchema);
  return c.json(await updateApplicationStatus(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input.status, input.reviewNotes));
});

enrollment.post('/api/v1/units/:unitId/enrollment-applications/:id/convert', requirePermission('enrollment.approve'), async (c) => {
  const input = await parseBody(c, convertApplicationInputSchema);
  return c.json(await convertApplication(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input.schoolClass, input.origin));
});

enrollment.post('/api/v1/units/:unitId/students/:studentId/pre-enrollment', requirePermission('enrollment.create'), async (c) =>
  c.json(await preEnroll(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId'))), 201),
);

enrollment.get('/api/v1/units/:unitId/enrollment-applications/:id/documents', requirePermission('documents.read'), async (c) =>
  c.json(await applicationDocuments(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')))),
);

enrollment.post('/api/v1/units/:unitId/enrollment-applications/:id/documents', requirePermission('documents.manage'), async (c) => {
  const form = await c.req.formData();
  return c.json(await addApplicationDocument(
    c.get('db'),
    Number(c.req.param('unitId')),
    Number(c.req.param('id')),
    String(form.get('documentType') ?? ''),
    String(form.get('status') ?? ''),
    String(form.get('notes') ?? ''),
    form.get('file') as File | null,
  ));
});

enrollment.get('/api/v1/units/:unitId/enrollment-applications/:id/documents/:document/download', requirePermission('documents.read'), async (c) => {
  const result = await applicationFile(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), Number(c.req.param('document')));
  return fileResponse(c, result.content, result.mimeType, result.fileName);
});

enrollment.get('/api/v1/units/:unitId/reenrollment-invitations', requirePermission('enrollment.read'), async (c) => {
  const value = c.req.query('enrollment');
  return c.json(await invitations(c.get('db'), Number(c.req.param('unitId')), value ? Number(value) : null));
});

enrollment.post('/api/v1/units/:unitId/enrollments/:enrollmentId/reenrollment-invitations', requirePermission('enrollment.update'), async (c) => {
  const input = await parseBody(c, invitationInputSchema);
  return c.json(await createInvitation(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('enrollmentId')), input));
});

enrollment.post('/api/v1/units/:unitId/reenrollment-invitations/:id/sent', requirePermission('enrollment.update'), async (c) =>
  c.json(await markInvitationSent(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')))),
);

enrollment.get('/api/v1/reenrollment/:token', async (c) => c.json(await invitationByToken(c.get('db'), c.req.param('token'))));

enrollment.post('/api/v1/reenrollment/:token/accept', async (c) => {
  const body = (await c.req.json()) as { destinationClass?: number };
  return c.json(await acceptInvitation(c.get('db'), c.req.param('token'), body.destinationClass == null ? null : Number(body.destinationClass)));
});

enrollment.get('/api/v1/units/:unitId/required-documents', requirePermission('documents.read'), async (c) =>
  c.json(await requiredDocuments(c.get('db'), Number(c.req.param('unitId')))),
);

enrollment.post('/api/v1/units/:unitId/required-documents', requirePermission('documents.manage'), async (c) => {
  const input = await parseBody(c, requiredDocumentInputSchema);
  return c.json(await createRequiredDocument(c.get('db'), Number(c.req.param('unitId')), input));
});

enrollment.put('/api/v1/units/:unitId/required-documents/:id', requirePermission('documents.manage'), async (c) => {
  const input = await parseBody(c, requiredDocumentInputSchema);
  return c.json(await updateRequiredDocument(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input));
});

enrollment.get('/api/v1/units/:unitId/document-expectations', requirePermission('documents.read'), async (c) =>
  c.json(await expectationsOverview(c.get('db'), Number(c.req.param('unitId')))),
);

enrollment.get('/api/v1/units/:unitId/students/:studentId/document-expectations', requirePermission('documents.read'), async (c) =>
  c.json(await expectations(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')))),
);

enrollment.put('/api/v1/units/:unitId/students/:studentId/document-expectations', requirePermission('documents.manage'), async (c) => {
  const input = await parseBody(c, expectationInputSchema);
  return c.json(await saveExpectation(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), input));
});

enrollment.get('/api/v1/units/:unitId/documents', requirePermission('documents.read'), async (c) =>
  c.json(await documentsOverview(c.get('db'), Number(c.req.param('unitId')))),
);

enrollment.get('/api/v1/units/:unitId/students/:studentId/documents', requirePermission('documents.read'), async (c) =>
  c.json(await documents(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')))),
);

enrollment.post('/api/v1/units/:unitId/students/:studentId/documents', requirePermission('documents.manage'), async (c) => {
  const form = await c.req.formData();
  const raw = form.get('data');
  const input = parseValue(documentInputSchema, typeof raw === 'string' ? JSON.parse(raw) : raw);
  return c.json(await upload(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), input, form.get('file') as File | null));
});

enrollment.put('/api/v1/units/:unitId/students/:studentId/documents/:documentId', requirePermission('documents.manage'), async (c) => {
  const input = await parseBody(c, documentInputSchema);
  return c.json(await updateDocument(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), Number(c.req.param('documentId')), input));
});

enrollment.delete('/api/v1/units/:unitId/students/:studentId/documents/:documentId', requirePermission('documents.manage'), async (c) => {
  await deleteDocument(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), Number(c.req.param('documentId')));
  return noContent(c);
});

enrollment.put('/api/v1/units/:unitId/students/:studentId/documents/:documentId/file', requirePermission('documents.manage'), async (c) => {
  const form = await c.req.formData();
  return c.json(await replaceFile(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), Number(c.req.param('documentId')), form.get('file') as File | null));
});

enrollment.get('/api/v1/units/:unitId/students/:studentId/documents/:documentId/download', requirePermission('documents.read'), async (c) => {
  const result = await download(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), Number(c.req.param('documentId')));
  return fileResponse(c, result.content, result.mimeType, result.fileName);
});

enrollment.get('/api/v1/units/:unitId/students/:studentId/documents/:documentId/versions', requirePermission('documents.read'), async (c) =>
  c.json(await versions(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), Number(c.req.param('documentId')))),
);

enrollment.get('/api/v1/units/:unitId/students/:studentId/documents/:documentId/versions/:version/download', requirePermission('documents.read'), async (c) => {
  const result = await downloadVersion(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), Number(c.req.param('documentId')), Number(c.req.param('version')));
  return fileResponse(c, result.content, result.mimeType, result.fileName);
});

enrollment.get('/api/v1/units/:unitId/uniforms', requirePermission('stock.read'), async (c) => {
  const value = c.req.query('student');
  return c.json(await uniforms(c.get('db'), Number(c.req.param('unitId')), value ? Number(value) : null));
});

enrollment.post('/api/v1/units/:unitId/students/:studentId/uniforms', requirePermission('stock.manage'), async (c) => {
  const input = await parseBody(c, uniformInputSchema);
  return c.json(await requestUniform(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), input));
});

enrollment.put('/api/v1/units/:unitId/uniforms/:id', requirePermission('stock.manage'), async (c) => {
  const input = await parseBody(c, uniformSwapInputSchema);
  return c.json(await swapUniform(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input));
});

enrollment.delete('/api/v1/units/:unitId/uniforms/:id', requirePermission('stock.manage'), async (c) => {
  await deleteUniform(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')));
  return noContent(c);
});

enrollment.put('/api/v1/units/:unitId/uniforms/:id/status', requirePermission('stock.manage'), async (c) => {
  const input = await parseBody(c, uniformStatusInputSchema);
  return c.json(await updateUniformStatus(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input));
});

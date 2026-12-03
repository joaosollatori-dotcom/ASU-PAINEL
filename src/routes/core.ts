import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requirePermission, requireUnit as requireUnitAccess } from '../auth/middleware';
import { parseBody } from '../lib/validation';
import {
  academicYearInputSchema,
  classInputSchema,
  personInputSchema,
  roleInputSchema,
  rolesInputSchema,
  responsibilityInputSchema,
  studentInputSchema,
  subjectInputSchema,
  unitInputSchema,
} from '../lib/validation';
import { fileResponse, noContent } from '../lib/http';
import {
  createUnit,
  dashboard,
  requireUnit,
  unitsFor,
  updateUnit,
} from '../services/network';
import {
  classes,
  createClass,
  createSubject,
  createYear,
  deleteClass,
  deleteSubject,
  deleteYear,
  subjects,
  updateClass,
  updateSubject,
  updateYear,
  years,
} from '../services/academic';
import {
  addRoles,
  changeRole,
  createPerson,
  duplicateContacts,
  photo as personPhoto,
  removePhoto,
  requirePerson,
  roles,
  savePhoto,
  search as searchPeople,
  updatePerson,
} from '../services/people';
import {
  createStudent,
  linkGuardian,
  requireStudent,
  search as searchStudents,
  stars,
  updateStudent,
} from '../services/students';

export const core = new Hono<AppEnv>();

core.get('/api/v1/dashboard', async (c) => {
  const auth = c.get('auth');
  return c.json(await dashboard(c.get('db'), auth.allowedUnits));
});

core.get('/api/v1/units', async (c) => {
  const auth = c.get('auth');
  return c.json(await unitsFor(c.get('db'), auth.allowedUnits));
});

core.get('/api/v1/units/:id', async (c) => {
  const unit = Number(c.req.param('id'));
  await requireUnitAccess(c, unit);
  return c.json(await requireUnit(c.get('db'), unit));
});

core.post('/api/v1/units', requirePermission('network.manage'), async (c) => {
  const input = await parseBody(c, unitInputSchema);
  return c.json(await createUnit(c.get('db'), input.name, input.address, input.logo), 201);
});

core.put('/api/v1/units/:id', requirePermission('network.manage'), async (c) => {
  const input = await parseBody(c, unitInputSchema);
  return c.json(await updateUnit(c.get('db'), Number(c.req.param('id')), input.name, input.address, input.logo));
});

core.get('/api/v1/units/:unitId/academic/years', requirePermission('academic.read'), async (c) => {
  return c.json(await years(c.get('db'), Number(c.req.param('unitId'))));
});

core.post('/api/v1/units/:unitId/academic/years', requirePermission('academic.manage'), async (c) => {
  const input = await parseBody(c, academicYearInputSchema);
  return c.json(await createYear(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

core.get('/api/v1/units/:unitId/academic/classes', requirePermission('academic.read'), async (c) => {
  return c.json(await classes(c.get('db'), Number(c.req.param('unitId'))));
});

core.post('/api/v1/units/:unitId/academic/classes', requirePermission('academic.manage'), async (c) => {
  const input = await parseBody(c, classInputSchema);
  return c.json(await createClass(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

core.get('/api/v1/units/:unitId/academic/subjects', requirePermission('academic.read'), async (c) => {
  const classId = c.req.query('classId');
  return c.json(await subjects(c.get('db'), Number(c.req.param('unitId')), classId ? Number(classId) : null));
});

core.post('/api/v1/units/:unitId/academic/subjects', requirePermission('academic.manage'), async (c) => {
  const input = await parseBody(c, subjectInputSchema);
  return c.json(await createSubject(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

core.put('/api/v1/units/:unitId/academic/years/:id', requirePermission('academic.manage'), async (c) => {
  const input = await parseBody(c, academicYearInputSchema);
  return c.json(await updateYear(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input));
});

core.put('/api/v1/units/:unitId/academic/classes/:id', requirePermission('academic.manage'), async (c) => {
  const input = await parseBody(c, classInputSchema);
  return c.json(await updateClass(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input));
});

core.put('/api/v1/units/:unitId/academic/subjects/:id', requirePermission('academic.manage'), async (c) => {
  const input = await parseBody(c, subjectInputSchema);
  return c.json(await updateSubject(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input));
});

core.delete('/api/v1/units/:unitId/academic/subjects/:id', requirePermission('academic.manage'), async (c) => {
  await deleteSubject(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')));
  return noContent(c);
});

core.delete('/api/v1/units/:unitId/academic/classes/:id', requirePermission('academic.manage'), async (c) => {
  await deleteClass(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')));
  return noContent(c);
});

core.delete('/api/v1/units/:unitId/academic/years/:id', requirePermission('academic.manage'), async (c) => {
  await deleteYear(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')));
  return noContent(c);
});

core.get('/api/v1/units/:unitId/people', requirePermission('people.read'), async (c) => {
  return c.json(await searchPeople(c.get('db'), Number(c.req.param('unitId')), c.req.query('query') ?? '', c.req.query('category') ?? '', c.req.query('missing') ?? ''));
});

core.get('/api/v1/units/:unitId/people/duplicates', requirePermission('people.read'), async (c) => {
  return c.json(await duplicateContacts(c.get('db'), Number(c.req.param('unitId'))));
});

core.get('/api/v1/units/:unitId/people/:id', requirePermission('people.read'), async (c) => {
  return c.json(await requirePerson(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id'))));
});

core.post('/api/v1/units/:unitId/people', requirePermission('people.create'), async (c) => {
  const input = await parseBody(c, personInputSchema);
  return c.json(await createPerson(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

core.put('/api/v1/units/:unitId/people/:id', requirePermission('people.update'), async (c) => {
  const input = await parseBody(c, personInputSchema);
  return c.json(await updatePerson(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input));
});

core.get('/api/v1/units/:unitId/people/:id/roles', requirePermission('people.read'), async (c) => {
  return c.json(await roles(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id'))));
});

core.put('/api/v1/units/:unitId/people/:id/roles', requirePermission('people.update'), async (c) => {
  const input = await parseBody(c, rolesInputSchema);
  return c.json(await addRoles(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input.roles));
});

core.put('/api/v1/units/:unitId/people/:id/role', requirePermission('people.update'), async (c) => {
  const input = await parseBody(c, roleInputSchema);
  return c.json(await changeRole(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input.role));
});

core.post('/api/v1/units/:unitId/people/:id/photo', requirePermission('people.update'), async (c) => {
  const form = await c.req.formData();
  await savePhoto(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), form.get('file') as File | null);
  return noContent(c);
});

core.get('/api/v1/units/:unitId/people/:id/photo', requirePermission('people.read'), async (c) => {
  const result = await personPhoto(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')));
  return fileResponse(c, result.data, result.mimeType);
});

core.delete('/api/v1/units/:unitId/people/:id/photo', requirePermission('people.update'), async (c) => {
  await removePhoto(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')));
  return noContent(c);
});

core.get('/api/v1/units/:unitId/students', requirePermission('people.read'), async (c) => {
  return c.json(await searchStudents(c.get('db'), Number(c.req.param('unitId')), c.req.query('query') ?? ''));
});

core.get('/api/v1/units/:unitId/students/:studentId', requirePermission('people.read'), async (c) => {
  return c.json(await requireStudent(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId'))));
});

core.get('/api/v1/units/:unitId/students/:studentId/stars', requirePermission('grades.read'), async (c) => {
  return c.json(await stars(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId'))));
});

core.post('/api/v1/units/:unitId/students', requirePermission('people.create'), async (c) => {
  const input = await parseBody(c, studentInputSchema);
  return c.json(await createStudent(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

core.put('/api/v1/units/:unitId/students/:studentId', requirePermission('people.update'), async (c) => {
  const input = await parseBody(c, studentInputSchema);
  return c.json(await updateStudent(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), input));
});

core.put('/api/v1/units/:unitId/students/:studentId/guardians', requirePermission('people.update'), async (c) => {
  const input = await parseBody(c, responsibilityInputSchema);
  return c.json(await linkGuardian(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('studentId')), input));
});

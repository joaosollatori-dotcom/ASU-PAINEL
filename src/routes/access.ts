import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { config } from '../env';
import { requirePermission } from '../auth/middleware';
import { noContent } from '../lib/http';
import { BusinessError } from '../lib/errors';
import {
  accessUpdateInputSchema,
  approveRequestInputSchema,
  invitationAdminInputSchema,
  profilePermissionInputSchema,
  resetInputSchema,
  reviewInputSchema,
  userPermissionInputSchema,
} from '../lib/validation';
import { parseBody } from '../lib/validation';
import {
  accessRequests,
  approveAccessRequest,
  approveInvitation,
  auditLog,
  cancelInvitation,
  createInvitation,
  disableUser,
  enableUser,
  invitations,
  permissionCatalog,
  profilePermissions,
  profiles,
  rejectAccessRequest,
  resendInvitation,
  resetOperationalData,
  updateAccess,
  updateInvitation,
  updateProfilePermissions,
  updateUserPermissions,
  userPermissions,
  users,
} from '../auth/access-service';

export const access = new Hono<AppEnv>();

access.get('/api/v1/access/users', requirePermission('users.read'), async (c) => c.json(await users(c.get('db'), c.get('auth'))));

access.get('/api/v1/access/profiles', requirePermission('users.read'), async (c) => c.json(await profiles(c.get('db'), c.get('auth'))));

access.get('/api/v1/access/profiles/:id/permissions', requirePermission('users.read'), async (c) =>
  c.json(await profilePermissions(c.get('db'), Number(c.req.param('id')))),
);

access.put('/api/v1/access/profiles/:id/permissions', requirePermission('users.permissions'), async (c) => {
  const input = await parseBody(c, profilePermissionInputSchema);
  return c.json(await updateProfilePermissions(c, c.get('db'), c.get('auth'), Number(c.req.param('id')), input.permissions));
});

access.get('/api/v1/access/permissions', requirePermission('users.read'), async (c) => c.json(await permissionCatalog(c.get('db'))));

access.get('/api/v1/access/users/:id/permissions', requirePermission('users.read'), async (c) => {
  const unit = Number(c.req.query('unit'));
  if (!Number.isFinite(unit) || unit <= 0) throw new BusinessError('Selecione a unidade.');
  return c.json(await userPermissions(c.get('db'), c.get('auth'), Number(c.req.param('id')), unit));
});

access.put('/api/v1/access/users/:id/permissions', requirePermission('users.permissions'), async (c) => {
  const input = await parseBody(c, userPermissionInputSchema);
  return c.json(await updateUserPermissions(c, c.get('db'), c.get('auth'), Number(c.req.param('id')), input));
});

access.post('/api/v1/access/maintenance/reset', requirePermission('settings.manage'), async (c) => {
  const input = await parseBody(c, resetInputSchema);
  return c.json(await resetOperationalData(c, c.get('db'), c.get('auth'), input.confirmation));
});

access.get('/api/v1/access/invitations', requirePermission('users.read'), async (c) => c.json(await invitations(c.get('db'), c.get('auth'))));

access.post('/api/v1/access/invitations', requirePermission('users.invite'), async (c) => {
  const input = await parseBody(c, invitationAdminInputSchema);
  return c.json(await createInvitation(c, c.get('db'), config(c.env), c.get('auth'), input));
});

access.put('/api/v1/access/invitations/:id', requirePermission('users.invite'), async (c) => {
  const input = await parseBody(c, invitationAdminInputSchema);
  return c.json(await updateInvitation(c, c.get('db'), config(c.env), c.get('auth'), Number(c.req.param('id')), input));
});

access.post('/api/v1/access/invitations/:id/approve', requirePermission('users.approve'), async (c) =>
  c.json(await approveInvitation(c, c.get('db'), config(c.env), c.get('auth'), Number(c.req.param('id')))),
);

access.post('/api/v1/access/invitations/:id/resend', requirePermission('users.invite'), async (c) =>
  c.json(await resendInvitation(c, c.get('db'), config(c.env), c.get('auth'), Number(c.req.param('id')))),
);

access.post('/api/v1/access/invitations/:id/cancel', requirePermission('users.invite'), async (c) =>
  c.json(await cancelInvitation(c, c.get('db'), c.get('auth'), Number(c.req.param('id')))),
);

access.get('/api/v1/access/requests', requirePermission('users.read'), async (c) => c.json(await accessRequests(c.get('db'), c.get('auth'))));

access.post('/api/v1/access/requests/:id/approve', requirePermission('users.approve'), async (c) => {
  const input = await parseBody(c, approveRequestInputSchema);
  return c.json(await approveAccessRequest(c, c.get('db'), config(c.env), c.get('auth'), Number(c.req.param('id')), input));
});

access.post('/api/v1/access/requests/:id/reject', requirePermission('users.approve'), async (c) => {
  const input = await parseBody(c, reviewInputSchema);
  return c.json(await rejectAccessRequest(c, c.get('db'), c.get('auth'), Number(c.req.param('id')), input.notes));
});

access.put('/api/v1/access/users/:id', requirePermission('users.manage'), async (c) => {
  const input = await parseBody(c, accessUpdateInputSchema);
  return c.json(await updateAccess(c, c.get('db'), c.get('auth'), Number(c.req.param('id')), input));
});

access.post('/api/v1/access/users/:id/disable', requirePermission('users.manage'), async (c) =>
  c.json(await disableUser(c, c.get('db'), c.get('auth'), Number(c.req.param('id')))),
);

access.post('/api/v1/access/users/:id/enable', requirePermission('users.manage'), async (c) =>
  c.json(await enableUser(c, c.get('db'), c.get('auth'), Number(c.req.param('id')))),
);

access.get('/api/v1/access/audit', requirePermission('audit.read'), async (c) =>
  c.json(await auditLog(c.get('db'), c.get('auth'), Number(c.req.query('limit') ?? 100))),
);

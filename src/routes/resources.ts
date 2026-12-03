import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requirePermission } from '../auth/middleware';
import { fileResponse, noContent } from '../lib/http';
import { bookInputSchema, copyInputSchema, eventInputSchema, loanInputSchema, movementInputSchema, stockItemInputSchema } from '../lib/validation';
import { parseBody } from '../lib/validation';
import {
  books,
  copies,
  createBook,
  createCopy,
  giveBack,
  loan,
  loans,
  updateBook,
  updateCopy,
} from '../services/library';
import { createItem, items, move, movements, updateItem } from '../services/stock';
import { create as createEvent, list as listEvents, remove as removeEvent, update as updateEvent } from '../services/events';
import { create as createGallery, file as galleryFile, list as listGallery, remove as removeGallery } from '../services/gallery';

export const resources = new Hono<AppEnv>();

resources.get('/api/v1/units/:unitId/library/books', requirePermission('library.read'), async (c) =>
  c.json(await books(c.get('db'), Number(c.req.param('unitId')), c.req.query('query') ?? '')),
);

resources.post('/api/v1/units/:unitId/library/books', requirePermission('library.manage'), async (c) => {
  const input = await parseBody(c, bookInputSchema);
  return c.json(await createBook(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

resources.put('/api/v1/units/:unitId/library/books/:id', requirePermission('library.manage'), async (c) => {
  const input = await parseBody(c, bookInputSchema);
  return c.json(await updateBook(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input));
});

resources.get('/api/v1/units/:unitId/library/copies', requirePermission('library.read'), async (c) =>
  c.json(await copies(c.get('db'), Number(c.req.param('unitId')))),
);

resources.post('/api/v1/units/:unitId/library/copies', requirePermission('library.manage'), async (c) => {
  const input = await parseBody(c, copyInputSchema);
  return c.json(await createCopy(c.get('db'), Number(c.req.param('unitId')), input.book, input.name), 201);
});

resources.put('/api/v1/units/:unitId/library/copies/:id', requirePermission('library.manage'), async (c) => {
  const input = await parseBody(c, copyInputSchema);
  return c.json(await updateCopy(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input.book, input.name));
});

resources.get('/api/v1/units/:unitId/library/loans', requirePermission('library.read'), async (c) =>
  c.json(await loans(c.get('db'), Number(c.req.param('unitId')), (c.req.query('openOnly') ?? 'false') === 'true')),
);

resources.post('/api/v1/units/:unitId/library/loans', requirePermission('library.manage'), async (c) => {
  const input = await parseBody(c, loanInputSchema);
  return c.json(await loan(c.get('db'), Number(c.req.param('unitId')), input.copy, input.student, input.dueOn), 201);
});

resources.post('/api/v1/units/:unitId/library/loans/:loanId/return', requirePermission('library.manage'), async (c) =>
  c.json(await giveBack(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('loanId')))),
);

resources.get('/api/v1/units/:unitId/stock/items', requirePermission('stock.read'), async (c) =>
  c.json(await items(c.get('db'), Number(c.req.param('unitId')))),
);

resources.post('/api/v1/units/:unitId/stock/items', requirePermission('stock.manage'), async (c) => {
  const input = await parseBody(c, stockItemInputSchema);
  return c.json(await createItem(c.get('db'), Number(c.req.param('unitId')), input.name, input.code, input.measure, input.variations, input.audience), 201);
});

resources.put('/api/v1/units/:unitId/stock/items/:id', requirePermission('stock.manage'), async (c) => {
  const input = await parseBody(c, stockItemInputSchema);
  return c.json(await updateItem(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input.name, input.code, input.measure, input.variations, input.audience));
});

resources.get('/api/v1/units/:unitId/stock/movements', requirePermission('stock.read'), async (c) =>
  c.json(await movements(c.get('db'), Number(c.req.param('unitId')))),
);

resources.post('/api/v1/units/:unitId/stock/movements', requirePermission('stock.manage'), async (c) => {
  const input = await parseBody(c, movementInputSchema);
  return c.json(await move(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

resources.get('/api/v1/units/:unitId/events', requirePermission('events.read'), async (c) =>
  c.json(await listEvents(c.get('db'), Number(c.req.param('unitId')))),
);

resources.post('/api/v1/units/:unitId/events', requirePermission('events.manage'), async (c) => {
  const input = await parseBody(c, eventInputSchema);
  return c.json(await createEvent(c.get('db'), Number(c.req.param('unitId')), input), 201);
});

resources.put('/api/v1/units/:unitId/events/:id', requirePermission('events.manage'), async (c) => {
  const input = await parseBody(c, eventInputSchema);
  return c.json(await updateEvent(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')), input));
});

resources.delete('/api/v1/units/:unitId/events/:id', requirePermission('events.manage'), async (c) => {
  await removeEvent(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')));
  return noContent(c);
});

resources.get('/api/v1/units/:unitId/gallery', requirePermission('gallery.read'), async (c) => {
  const eventId = c.req.query('eventId');
  return c.json(await listGallery(c.get('db'), Number(c.req.param('unitId')), eventId ? Number(eventId) : null));
});

resources.post('/api/v1/units/:unitId/gallery', requirePermission('gallery.manage'), async (c) => {
  const form = await c.req.formData();
  const eventId = form.get('eventId');
  return c.json(await createGallery(
    c.get('db'),
    Number(c.req.param('unitId')),
    {
      title: String(form.get('title') ?? ''),
      description: String(form.get('description') ?? ''),
      eventDate: String(form.get('eventDate') ?? ''),
      eventId: eventId == null || eventId === '' ? null : Number(eventId),
      mediaType: String(form.get('mediaType') ?? 'IMAGE'),
      url: String(form.get('url') ?? ''),
    },
    form.get('file') as File | null,
  ));
});

resources.get('/api/v1/units/:unitId/gallery/:id/file', requirePermission('gallery.read'), async (c) => {
  const result = await galleryFile(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')));
  return fileResponse(c, result.data, result.mimeType);
});

resources.delete('/api/v1/units/:unitId/gallery/:id', requirePermission('gallery.manage'), async (c) => {
  await removeGallery(c.get('db'), Number(c.req.param('unitId')), Number(c.req.param('id')));
  return noContent(c);
});

import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { adminEventsRouter } from '../src/routes/admin-events';
import { errorHandler } from '../src/middleware/error-handler';

vi.mock('../src/services/session.service', () => ({
  getSessionTokenFromRequest: (req: express.Request) => req.headers.authorization,
  validateSession: async (role: string) => ({ user: { role, id: 'test' }, session: {} }),
}));

vi.mock('../src/services/admin.service', () => ({
  createEventAdmin: async () => ({ id: 'new' }),
  updateEventAdmin: async () => ({ id: 'existing' }),
  safeDeleteEventAdmin: async () => ({ deleted: true }),
}));

const app = express();
app.use(express.json(), adminEventsRouter, errorHandler);

describe('Festival event management permissions', () => {
  it.each(['LEAD', 'EVENT_LEAD'])('%s can manage events but cannot assign staff', async role => {
    const client = request(app);
    await client.post('/admin/events').set('Authorization', role).send({ title: 'Quiz' }).expect(201);
    await client.patch('/admin/events/existing').set('Authorization', role).send({ title: 'Quiz' }).expect(200);
    await client.delete('/admin/events/existing').set('Authorization', role).expect(200);
    await client.post('/admin/events/existing/staff').set('Authorization', role).expect(403);
  });

  it.each(['PARTICIPANT', 'VOLUNTEER'])('%s cannot manage events', async role => {
    const client = request(app);
    await client.post('/admin/events').set('Authorization', role).expect(403);
    await client.patch('/admin/events/existing').set('Authorization', role).expect(403);
    await client.delete('/admin/events/existing').set('Authorization', role).expect(403);
  });
});

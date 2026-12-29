import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { scheduleRouter } from '../src/routes/schedule';
import { errorHandler } from '../src/middleware/error-handler';
import initial from '../src/db/schedule-initial.json';

vi.mock('../src/services/session.service', () => ({
  getSessionTokenFromRequest: (req: express.Request) => req.headers.authorization,
  validateSession: async (role: string) => ({ user: { role, id: 'test' }, session: {} }),
}));
vi.mock('../src/db', () => {
  const returning = async () => [{ id: 'test' }];
  const where = () => ({ returning });
  const db = {
    insert: () => ({ values: (entry: unknown) => ({ returning: async () => [entry] }) }),
    update: () => ({ set: () => ({ where }) }),
    delete: () => ({ where }),
    select: () => ({ from: () => ({ orderBy: async () => [], where: () => [
      { startTime: '09:00:00', endTime: '10:30:00', dayNumber: 2 },
    ] }) }),
  };
  return { db: { ...db, transaction: (fn: (tx: typeof db) => unknown) => fn(db) } };
});

const app = express();
app.use(express.json(), scheduleRouter, errorHandler);
const slot = { title: 'Open showcase', category: 'New category', description: '', venue: '',
  startTime: '09:00', endTime: '10:30', dayNumber: 2, confirmed: false };
const path = '/admin/schedule';
const item = path + '/3d0ae8ee-2b60-4ecb-84ad-9c1b46924e3f';

describe('Festival schedule', () => {
  it('allows public reads but authenticates writes', async () => {
    await request(app).get('/schedule').expect(200);
    await request(app).post(path).send(slot).expect(401);
  });
  it.each(['PARTICIPANT', 'VOLUNTEER'])('rejects %s writes', async role => {
    await request(app).post(path).set('Authorization', role).send(slot).expect(403);
    await request(app).put(item).set('Authorization', role).send(slot).expect(403);
    await request(app).delete(item).set('Authorization', role).expect(403);
  });
  it.each(['EVENT_LEAD', 'LEAD', 'SUPER_ADMIN'])('%s manages standalone entries', async role => {
    const response = await request(app).post(path).set('Authorization', role).send(slot).expect(201);
    expect(response.body.data.venue).toBe('TBA');
    await request(app).put(item).set('Authorization', role).send({ ...slot, confirmed: true }).expect(200);
    await request(app).delete(item).set('Authorization', role).expect(200);
  });
  it.each([{ startTime: '12:30' }, { endTime: '24:30' }, { title: '  ' }, { dayNumber: -1 }, { position: 5 }])(
    'rejects invalid slots %j', async invalid => {
      await request(app).post(path).set('Authorization', 'LEAD').send({ ...slot, ...invalid }).expect(400);
    });
  it('keeps the 37 initial slots, including repeat events on different days', () => {
    expect([1, 2, 3].map(day => initial.filter(e => e.dayNumber === day).length)).toEqual([13, 18, 6]);
    expect(initial.every(e => e.startTime < e.endTime && e.title !== 'ConXetra')).toBe(true);
    expect(new Set(initial.map(e => [e.dayNumber, e.title, e.startTime].join('|'))).size).toBe(37);
  });
});

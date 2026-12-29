import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { festDays, scheduleEntries as slots } from '../db/schema';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { AppError } from '../common/errors';
import { sendSuccess } from '../common/response';
import { updateScheduleSlot } from '../services/schedule-update';

export const scheduleRouter = Router();
const editors = [requireAuth, requireRole(['SUPER_ADMIN', 'EVENT_LEAD'])];
const params = z.object({ id: z.string().uuid() });
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const body = z.object({
  eventId: z.string().uuid().nullable().optional(),
  dayNumber: z.number().int().positive(),
  title: z.string().trim().min(1).max(160),
  category: z.string().trim().min(1).max(80),
  description: z.string().trim().max(1500),
  venue: z.string().trim().max(180).transform(value => value || 'TBA'),
  startTime: clock,
  endTime: clock,
  confirmed: z.boolean(),
}).strict().refine(slot => slot.startTime < slot.endTime, {
  path: ['endTime'], message: 'End time must be later than start time.',
});

scheduleRouter.get('/schedule', async (_req, res) => {
  const [days, entries] = await Promise.all([
    db.select({ dayNumber: festDays.dayNumber, date: festDays.date }).from(festDays).orderBy(festDays.dayNumber),
    db.select().from(slots).orderBy(slots.dayNumber, slots.startTime, slots.position, slots.title),
  ]);
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { days, entries });
});

scheduleRouter.post('/admin/schedule', ...editors, validate({ body }), async (req, res) => {
  const [entry] = await db.insert(slots).values(req.body).returning();
  sendSuccess(res, entry, 201);
});

scheduleRouter.put('/admin/schedule/:id', ...editors, validate({ params, body }), async (req, res) => {
  const entry = await updateScheduleSlot(String(req.params.id), req.body, req.user!.id);
  sendSuccess(res, entry);
});

scheduleRouter.delete('/admin/schedule/:id', ...editors, validate({ params }), async (req, res) => {
  const [entry] = await db.delete(slots).where(eq(slots.id, String(req.params.id))).returning({ id: slots.id });
  if (!entry) throw AppError.notFound('Schedule entry not found.');
  sendSuccess(res, entry);
});

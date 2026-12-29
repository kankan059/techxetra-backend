import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { and, eq, desc, ne, ilike, or } from 'drizzle-orm';
import { db } from '../db';
import { checkInLogs, users, tickets, events } from '../db/schema';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { sendSuccess } from '../common/response';
import {
  preScanLookup,
  executeAdmission,
  verifyStaffScanPermission,
} from '../services/ticket.service';

export const scannerRouter = Router();

scannerRouter.get(
  '/staff/scan/history',
  requireAuth,
  requireRole(['VOLUNTEER', 'EVENT_LEAD', 'LEAD', 'SUPER_ADMIN']),
  validate({ query: z.object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    search: z.string().trim().max(100).default(''),
    eventId: z.string().uuid().optional(),
  }).strict() }),
  async (req, res) => {
    const { page, search, eventId } = res.locals.validatedQuery;
    const pattern = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
    const size = 10;
    const rows = await db.select({
      id: checkInLogs.id, publicId: tickets.publicId,
      attendee: users.name, event: events.title,
      context: checkInLogs.context, verdict: checkInLogs.verdict,
      outcome: checkInLogs.outcome, time: checkInLogs.createdAt,
    }).from(checkInLogs)
      .innerJoin(tickets, eq(checkInLogs.ticketId, tickets.id))
      .innerJoin(users, eq(users.id, tickets.beneficiaryId))
      .leftJoin(events, eq(events.id, checkInLogs.eventId))
      .where(and(
        eq(checkInLogs.scannedBy, req.user!.id),
        eventId ? eq(checkInLogs.eventId, eventId) : undefined,
        search ? or(ilike(users.name, pattern), ilike(tickets.publicId, pattern),
          ilike(events.title, pattern)) : undefined,
      ))
      .orderBy(desc(checkInLogs.createdAt), desc(checkInLogs.id))
      .limit(size + 1).offset((page - 1) * size);
    res.set('Cache-Control', 'private, no-store');
    sendSuccess(res, { items: rows.slice(0, size), hasMore: rows.length > size });
  }
);

const lookupScanSchema = z
  .object({
    qrToken: z.string().optional(),
    qr_token: z.string().optional(),
    qrPayload: z.string().optional(),
    qr_payload: z.string().optional(),
    context: z.enum(['GATE', 'EVENT', 'AUTO']).default('EVENT'),
    eventId: z.string().uuid().optional(),
    event_id: z.string().uuid().optional(),
  })
  .strict();

const admitScanSchema = z
  .object({
    qrToken: z.string().optional(),
    qr_token: z.string().optional(),
    qrPayload: z.string().optional(),
    qr_payload: z.string().optional(),
    context: z.enum(['GATE', 'EVENT']).default('EVENT'),
    eventId: z.string().uuid().optional(),
    event_id: z.string().uuid().optional(),
    studentIdChecked: z.boolean().optional(),
    student_id_checked: z.boolean().optional(),
    deviceId: z.string().optional(),
    client_scan_id: z.string().optional(),
  })
  .strict();

// 1. POST /staff/scan/lookup
scannerRouter.post(
  '/staff/scan/lookup',
  requireAuth,
  requireRole(['VOLUNTEER', 'EVENT_LEAD', 'LEAD', 'SUPER_ADMIN']),
  validate({ body: lookupScanSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await preScanLookup(req.user!, req.body);
      // Keep a review distinct from an admission. Never persist the QR token.
      if (result.ticketId && result.context) {
        await db.insert(checkInLogs).values({
          ticketId: result.ticketId,
          scannedBy: req.user!.id,
          context: result.context,
          eventId: result.eventId,
          verdict: 'REVIEWED',
          outcome: result.canAdmit ? 'ACCEPTED' : 'ALREADY_USED',
          createdAt: Date.now(),
        });
      }
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

// 2. POST /staff/scan/check-in or /staff/scan/admit
scannerRouter.post(
  ['/staff/scan/check-in', '/staff/scan/admit'],
  requireAuth,
  requireRole(['VOLUNTEER', 'EVENT_LEAD', 'LEAD', 'SUPER_ADMIN']),
  validate({ body: admitScanSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await executeAdmission(req.user!, req.body);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

// 3. GET /staff/events/:eventId/check-ins
scannerRouter.get(
  '/staff/events/:eventId/check-ins',
  requireAuth,
  requireRole(['VOLUNTEER', 'EVENT_LEAD', 'LEAD', 'SUPER_ADMIN']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const eventId = req.params.eventId as string;
      await verifyStaffScanPermission(req.user!, 'EVENT', eventId);

      const logs = await db
        .select({
          id: checkInLogs.id,
          ticketId: checkInLogs.ticketId,
          scannedBy: checkInLogs.scannedBy,
          scannerName: users.name,
          context: checkInLogs.context,
          verdict: checkInLogs.verdict,
          outcome: checkInLogs.outcome,
          notes: checkInLogs.notes,
          deviceId: checkInLogs.deviceId,
          scannedAt: checkInLogs.createdAt,
          ticketPublicId: tickets.publicId,
        })
        .from(checkInLogs)
        .leftJoin(users, eq(checkInLogs.scannedBy, users.id))
        .leftJoin(tickets, eq(checkInLogs.ticketId, tickets.id))
        .where(and(eq(checkInLogs.eventId, eventId), ne(checkInLogs.verdict, 'REVIEWED')))
        .orderBy(desc(checkInLogs.createdAt))
        .limit(100);

      sendSuccess(res, logs);
    } catch (err) {
      next(err);
    }
  }
);

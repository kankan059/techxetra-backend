import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { desc, eq, ilike, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../db';
import { checkInLogs, events, tickets, users } from '../db/schema';
import { requireAuth, requireSuperAdminOnly } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { sendSuccess } from '../common/response';
import {
  revokeTicket,
  rotateTicketQr,
  undoCheckIn,
} from '../services/ticket.service';

export const adminTicketsRouter = Router();

adminTicketsRouter.get(
  '/admin/tickets/scan-history',
  requireAuth,
  requireSuperAdminOnly,
  validate({ query: z.object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    search: z.string().trim().max(100).default(''),
  }) }),
  async (_req, res) => {
    const { page, search } = res.locals.validatedQuery;
    const scanner = alias(users, 'scanner');
    const pattern = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
    const size = 10;
    const rows = await db.select({
      id: checkInLogs.id, ticketId: tickets.id, publicId: tickets.publicId,
      attendee: users.name, staff: scanner.name, event: events.title,
      context: checkInLogs.context, verdict: checkInLogs.verdict,
      outcome: checkInLogs.outcome, time: checkInLogs.createdAt,
      notes: checkInLogs.notes,
    }).from(checkInLogs)
      .innerJoin(tickets, eq(checkInLogs.ticketId, tickets.id))
      .innerJoin(users, eq(users.id, tickets.beneficiaryId))
      .innerJoin(scanner, eq(scanner.id, checkInLogs.scannedBy))
      .leftJoin(events, eq(events.id, checkInLogs.eventId))
      .where(search ? or(ilike(users.name, pattern), ilike(tickets.publicId, pattern),
        ilike(events.title, pattern), ilike(scanner.name, pattern)) : undefined)
      .orderBy(desc(checkInLogs.createdAt), desc(checkInLogs.id))
      .limit(size + 1).offset((page - 1) * size);
    res.set('Cache-Control', 'private, no-store');
    sendSuccess(res, {
      items: rows.slice(0, size).map(({ notes, ...row }) => ({
        ...row, verdict: notes?.startsWith('CHECK-IN UNDONE BY ADMIN') ? 'UNDONE' : row.verdict,
      })),
      hasMore: rows.length > size,
    });
  }
);

const undoCheckInSchema = z
  .object({
    reason: z.string().min(5, 'A detailed reason of at least 5 characters is required'),
  })
  .strict();

// 1. POST /admin/tickets/:ticketId/revoke
adminTicketsRouter.post(
  '/admin/tickets/:ticketId/revoke',
  requireAuth,
  requireSuperAdminOnly,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ticketId = req.params.ticketId as string;
      const ticket = await revokeTicket(ticketId, req.user!);
      sendSuccess(res, { message: 'Ticket revoked successfully', ticket });
    } catch (err) {
      next(err);
    }
  }
);

// 2. POST /admin/tickets/:ticketId/rotate-qr
adminTicketsRouter.post(
  '/admin/tickets/:ticketId/rotate-qr',
  requireAuth,
  requireSuperAdminOnly,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ticketId = req.params.ticketId as string;
      const result = await rotateTicketQr(ticketId, req.user!);
      sendSuccess(res, { message: 'QR code rotated successfully', ticket: result });
    } catch (err) {
      next(err);
    }
  }
);

// 3. POST /admin/tickets/:ticketId/undo-check-in
adminTicketsRouter.post(
  '/admin/tickets/:ticketId/undo-check-in',
  requireAuth,
  requireSuperAdminOnly,
  validate({ body: undoCheckInSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ticketId = req.params.ticketId as string;
      const result = await undoCheckIn(ticketId, req.user!, req.body.reason);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

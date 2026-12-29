import { Router, Request, Response, NextFunction } from 'express';
import { Workbook } from 'exceljs';
import { desc } from 'drizzle-orm';
import { db } from '../db';
import { festivalInterest } from '../db/schema';
import { requireAuth, requireSuperAdminOnly } from '../middleware/auth';
import { sendSuccess, sendPaginated } from '../common/response';
import {
  getSummaryReport,
  getFinancialReport,
  getAttendanceReport,
  listAuditLogs,
} from '../services/admin.service';

export const adminReportsRouter = Router();

adminReportsRouter.get(
  '/admin/reports/interest.xlsx',
  requireAuth,
  requireSuperAdminOnly,
  async (_req, res) => {
    const entries = await db.select().from(festivalInterest).orderBy(desc(festivalInterest.createdAt));
    const book = new Workbook();
    const sheet = book.addWorksheet('Count Me In', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = [
      { header: 'Submitted (IST)', width: 24 },
      { header: 'College / Institution', width: 48 },
      { header: 'Name', width: 28 },
      { header: 'District', width: 24 },
      { header: 'Wants updates', width: 18 },
      { header: 'Email or phone', width: 36 },
    ];
    sheet.getRow(1).font = { bold: true };
    sheet.autoFilter = 'A1:F1';
    const time = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium', hour12: false,
    });
    for (const entry of entries) {
      sheet.addRow([
        time.format(entry.createdAt), entry.college, entry.name, entry.district,
        entry.wantUpdates ? 'Yes' : 'No', entry.wantUpdates ? entry.contact : null,
      ]);
    }
    const file = await book.xlsx.writeBuffer();
    res.set('Cache-Control', 'private, no-store');
    res.attachment('count-me-in.xlsx').send(Buffer.from(file));
  }
);

// 1. GET /admin/reports/summary
adminReportsRouter.get(
  '/admin/reports/summary',
  requireAuth,
  requireSuperAdminOnly,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const summary = await getSummaryReport();
      sendSuccess(res, summary);
    } catch (err) {
      next(err);
    }
  }
);

// 2. GET /admin/reports/financial
adminReportsRouter.get(
  '/admin/reports/financial',
  requireAuth,
  requireSuperAdminOnly,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const financial = await getFinancialReport();
      sendSuccess(res, financial);
    } catch (err) {
      next(err);
    }
  }
);

// 3. GET /admin/reports/attendance
adminReportsRouter.get(
  '/admin/reports/attendance',
  requireAuth,
  requireSuperAdminOnly,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const attendance = await getAttendanceReport();
      sendSuccess(res, attendance);
    } catch (err) {
      next(err);
    }
  }
);

// 4. GET /admin/audit-logs
adminReportsRouter.get(
  '/admin/audit-logs',
  requireAuth,
  requireSuperAdminOnly,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const page = req.query.page ? parseInt(req.query.page as string, 10) : 1;
      const pageSize = req.query.pageSize ? parseInt(req.query.pageSize as string, 10) : 50;
      const action = req.query.action as string | undefined;
      const actorId = req.query.actorId as string | undefined;
      const targetType = req.query.targetType as string | undefined;

      const result = await listAuditLogs({ action, actorId, targetType, page, pageSize });
      sendPaginated(res, result.logs, result.page, result.pageSize, result.total);
    } catch (err) {
      next(err);
    }
  }
);

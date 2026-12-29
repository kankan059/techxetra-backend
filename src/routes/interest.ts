import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { count } from 'drizzle-orm';
import { db } from '../db';
import { festivalInterest } from '../db/schema';
import { sendSuccess } from '../common/response';
import { validate } from '../middleware/validate';

export const interestRouter = Router();

const contact = z.union([
  z.string().trim().max(254).email().toLowerCase(),
  z.string().trim().max(30).transform(value => value.replace(/[ ()-]/g, ''))
    .pipe(z.string().regex(/^\+?\d{7,15}$/)),
]);

const form = z.object({
  id: z.string().uuid(),
  college: z.string().trim().min(1).max(250),
  name: z.string().trim().max(120).optional(),
  district: z.string().trim().max(120).optional(),
}).and(z.discriminatedUnion('wantUpdates', [
  z.object({ wantUpdates: z.literal(true), contact }),
  z.object({ wantUpdates: z.literal(false) }),
]));

interestRouter.post('/interest', validate({ body: form }), async (req, res, next) => {
  try {
    const data: z.infer<typeof form> = req.body;
    await db.insert(festivalInterest).values({
      ...data,
      name: data.name || null,
      district: data.district || null,
      contact: data.wantUpdates ? data.contact : null,
    }).onConflictDoNothing();
    await sendCount(req, res, next);
  } catch (err) {
    next(err);
  }
});

interestRouter.get('/interest', sendCount);

async function sendCount(_req: Request, res: Response, next: NextFunction) {
  try {
    const [result] = await db.select({ count: count() }).from(festivalInterest);
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

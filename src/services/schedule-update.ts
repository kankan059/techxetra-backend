import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db';
import { auditLogs, events, festDays, scheduleEntries as slots } from '../db/schema';
import { AppError } from '../common/errors';

type Slot = typeof slots.$inferSelect;
type Input = Omit<Slot, 'id' | 'position' | 'eventId'> & { eventId?: string | null };

// A catalogue event has one main time. Extra appearances remain schedule-only.
export function isMainSlot(rows: Slot[], event: typeof events.$inferSelect, editedId: string) {
  const sameDay = rows.filter(row => row.dayNumber === event.festDay);
  const pool = sameDay.length ? sameDay : rows;
  const linked = pool.filter(row => row.eventId === event.id);
  const candidates = linked.length ? linked : pool;
  if (candidates.length === 1) return candidates[0].id === editedId;
  if (!event.startsAt) return false;
  const time = new Date(event.startsAt + 330 * 60000).toISOString().slice(11, 16);
  const matching = candidates.filter(row => row.dayNumber === event.festDay && row.startTime.slice(0, 5) === time);
  return matching.length === 1 && matching[0].id === editedId;
}

export function updateScheduleSlot(id: string, input: Input, actorId: string) {
  return db.transaction(async tx => {
    const [before] = await tx.select().from(slots).where(eq(slots.id, id));
    if (!before) throw AppError.notFound('Schedule entry not found.');
    const changed = input.startTime !== before.startTime.slice(0, 5) ||
      input.endTime !== before.endTime.slice(0, 5) || input.dayNumber !== before.dayNumber;
    const link = input.eventId === undefined ? before.eventId : input.eventId;
    const name = input.title.trim().toLowerCase();
    // Lock the catalogue first, just like the forward sync.
    const matches = changed ? await tx.select().from(events).where(link
      ? eq(events.id, link)
      : sql`lower(trim(${events.title})) = ${name}`).for('update') : [];

    let eventSync = changed ? 'unlinked' : 'unchanged';
    if (matches.length > 1) eventSync = 'ambiguous';
    const event = matches.length === 1 ? matches[0] : undefined;
    if (event) {
      const rows = await tx.select().from(slots).where(or(
        eq(slots.id, id), eq(slots.eventId, event.id),
        and(isNull(slots.eventId), sql`lower(trim(${slots.title})) = ${event.title.trim().toLowerCase()}`),
      )).for('update');
      const appearances = rows.map(row => row.id === id ? { ...row, eventId: link } : row);
      if (isMainSlot(appearances, event, id)) {
        const [day] = await tx.select().from(festDays).where(eq(festDays.dayNumber, input.dayNumber));
        if (!day) throw AppError.badRequest('Invalid festival day.');
        const stamp = (clock: string) => Date.parse(day.date + 'T' + clock + ':00+05:30');
        const timing = { festDay: day.dayNumber, startsAt: stamp(input.startTime), endsAt: stamp(input.endTime) };
        await tx.update(events).set({ ...timing, updatedAt: Date.now() }).where(eq(events.id, event.id));
        await tx.insert(auditLogs).values({ actorId, action: 'EVENT_UPDATED', targetType: 'EVENT',
          targetId: event.id, details: { scheduleEntryId: id, updates: timing }, createdAt: Date.now() });
        eventSync = 'synced';
      } else eventSync = 'secondary';
    }
    const [entry] = await tx.update(slots).set({
      ...input, eventId: eventSync === 'synced' ? event?.id : link,
    }).where(eq(slots.id, id)).returning();
    if (!entry) throw AppError.notFound('Schedule entry not found.');
    return { ...entry, eventSync };
  });
}

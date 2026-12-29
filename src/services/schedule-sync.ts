import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { db } from '../db';
import { events, scheduleEntries as slots } from '../db/schema';
import { AppError } from '../common/errors';

type Event = typeof events.$inferSelect;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function istClock(ms: number) {
  return new Date(ms + 330 * 60_000).toISOString().slice(11, 16);
}

// A programme can contain several appearances of the same event.
export async function syncEventTime(tx: Transaction, before: Event, event: Event) {
  const { startsAt, endsAt, festDay } = event;
  if (startsAt === before.startsAt && endsAt === before.endsAt && festDay === before.festDay) return;
  if (event.status === 'CANCELLED' || event.status === 'DRAFT') return 'not-public';
  if (!festDay || startsAt == null || endsAt == null) return 'incomplete';
  if (endsAt <= startsAt) throw AppError.badRequest('End time must be after start time.');
  const startTime = istClock(startsAt);
  const endTime = istClock(endsAt);
  if (endTime <= startTime || endsAt - startsAt >= 86400000) return 'multi-day';

  const names = [before.title, event.title].map(name => name.trim().toLowerCase());
  const matches = await tx.select().from(slots).where(or(
    eq(slots.eventId, event.id),
    and(isNull(slots.eventId), sql`lower(trim(${slots.title})) IN (${names[0]}, ${names[1]})`),
  )).for('update');
  const dayChanged = before.festDay !== festDay;
  const day = dayChanged ? before.festDay : festDay;
  const sameDay = matches.filter(row => row.dayNumber === day);
  const pool = sameDay.length ? sameDay : matches;
  const linked = pool.filter(row => row.eventId === event.id);
  const options = linked.length ? linked : pool;
  const priorTime = before.startsAt == null ? null : istClock(before.startsAt);
  const byTime = options.filter(row => row.dayNumber === day && row.startTime.slice(0, 5) === priorTime);
  const slot = options.length === 1 ? options[0] : byTime.length === 1 ? byTime[0] : undefined;
  if (matches.length && !slot) return 'ambiguous';
  if (!slot?.eventId) {
    const other = await tx.select({ id: events.id }).from(events)
      .where(sql`${events.id} <> ${event.id} AND lower(trim(${events.title})) IN (${names[0]}, ${names[1]})`);
    if (other.length) return 'ambiguous';
  }

  const timing = { eventId: event.id, startTime, endTime, confirmed: true };
  if (slot) {
    await tx.update(slots).set({ ...timing, dayNumber: dayChanged ? festDay : slot.dayNumber })
      .where(eq(slots.id, slot.id));
  } else {
    await tx.insert(slots).values({ ...timing, dayNumber: festDay, title: event.title,
      category: event.category, venue: event.venue || 'TBA', description: event.shortDescription || '' });
  }
  return 'synced';
}

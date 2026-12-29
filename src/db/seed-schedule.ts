import { sql } from 'drizzle-orm';
import { db, pool } from './index';
import { scheduleEntries } from './schema';
import initial from './schedule-initial.json';

// Run once after the festival days exist. Never reset edits or restore deleted slots.
async function seedSchedule() {
  await db.transaction(async tx => {
    await tx.execute(sql`LOCK TABLE schedule_entries IN SHARE ROW EXCLUSIVE MODE`);
    const existing = await tx.select({ id: scheduleEntries.id }).from(scheduleEntries).limit(1);
    if (existing.length) {
      console.log('Schedule already populated. No changes made.');
      return;
    }
    await tx.insert(scheduleEntries).values(initial);
    console.log('Added', initial.length, 'schedule entries.');
  });
}

seedSchedule().catch(error => {
  console.error('Schedule import failed:', error.cause?.code ?? error.code ?? error.name);
  process.exitCode = 1;
}).finally(() => pool.end());

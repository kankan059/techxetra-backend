import { describe, it, expect, vi, beforeEach } from 'vitest';
import { db } from '../src/db';
import { signTicketQr } from '../src/lib/crypto';
import { preScanLookup, executeAdmission } from '../src/services/ticket.service';
import type { UserSelect } from '../src/types/express';

vi.mock('../src/db', () => ({ db: {
  select: vi.fn(), insert: vi.fn(), update: vi.fn(), transaction: vi.fn(),
} }));

const admin = { id: 'staff', role: 'SUPER_ADMIN' } as UserSelect;
const id = 'aa494aa8-81ab-4395-8998-64ae2008b517';
const qrToken = signTicketQr(id, 1);
const attendee = { name: 'Test attendee', email: 'private@example.org' };
const ticket = { id, status: 'ACTIVE', qrVersion: 1, tier: 'GENERAL', eventCheckedInAt: null };
const rows: unknown[][] = [];
beforeEach(() => {
  vi.clearAllMocks();
  rows.length = 0;
  const read = () => rows.shift();
  const query = { from: () => query, where: () => query, orderBy: () => query, limit: read, for: read };
  vi.mocked(db.select).mockReturnValue(query as never);
  vi.mocked(db.transaction).mockImplementation(async fn => fn(db as never));
  vi.mocked(db.update).mockReturnValue({ set: () => ({ where: vi.fn() }) } as never);
  vi.mocked(db.insert).mockReturnValue({ values: () => ({ returning: () => [{id:'log'}] }) } as never);
});

describe.each(['EVENT', 'GATE'] as const)('%s scanner', context => {
  const eventId = context === 'EVENT' ? id : undefined;
  const pass = { ...ticket, itemType: context + '_PASS', eventId };
  const input = { context, eventId, qrToken };

  it('only records entry on acceptance and returns details on repeat', async () => {
    rows.push([pass], eventId ? [{title:'Quiz'}] : [], [attendee]);
    expect(await preScanLookup(admin, { qrToken, context: 'AUTO' })).toMatchObject({
      canAdmit: true, context, attendee,
    });
    expect(db.update).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
    rows.push([pass]);
    if (!eventId) rows.push([]);
    expect(await executeAdmission(admin, input)).toMatchObject({ admitted: true });
    expect(db.update).toHaveBeenCalledOnce();
    const used = { ...pass, status: 'USED', eventCheckedInAt: eventId ? 123 : null };
    rows.push([used], eventId ? [{ title: 'Quiz' }] : [{ at: 123 }], [attendee]);
    expect(await preScanLookup(admin, input)).toMatchObject({
      canAdmit: false, outcome: 'ALREADY_USED', checkedInAt: 123, attendee,
    });
    rows.push([used]);
    if (!eventId) rows.push([{ id: 'log' }]);
    await expect(executeAdmission(admin, input)).rejects.toMatchObject({ code: 'TICKET_ALREADY_USED' });
    expect(db.update).toHaveBeenCalledOnce();
  });

  it('rejects unassigned staff before returning attendee details', async () => {
    rows.push([pass], []);
    await expect(preScanLookup({ ...admin, role: 'EVENT_LEAD' }, { qrToken, context: 'AUTO' }))
      .rejects.toMatchObject({statusCode: 403});
  });
});

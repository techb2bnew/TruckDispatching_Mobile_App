jest.mock('react-native-blob-util', () => ({ __esModule: true, default: {} }));
jest.mock('react-native-keychain', () => ({
  getGenericPassword: jest.fn(),
  setGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
}));

import { parseInbox } from '../src/api/inbox';
import { parseShipments, parseLogs, stateStatus } from '../src/api/tracking';

describe('parseShipments', () => {
  it('reads slug, loadId and progress from different field names', () => {
    const out = parseShipments({ items: [{ slug: 'a1', loadId: 'LD-1', progress: 40, status: 'IN_TRANSIT' }, { nope: true }] });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ slug: 'a1', loadId: 'LD-1', progressPct: 40, status: 'IN_TRANSIT' });
  });
  it('accepts a bare array', () => {
    expect(parseShipments([{ id: 'x' }])[0].slug).toBe('x');
    expect(parseShipments([{ slug: 's', loadId: 'L', summary: { status: 'IN_TRANSIT' }, assignment: { driverId: 'D1' } }])[0]).toMatchObject({ status: 'IN_TRANSIT', driverId: 'D1' });
  });
});

describe('parseLogs / stateStatus', () => {
  it('turns strings and objects into logs', () => {
    const logs = parseLogs({ logs: ['hello', { message: 'fuel stop', createdAt: '2026-01-01T00:00:00Z' }] });
    expect(logs.map((l) => l.text)).toEqual(['hello', 'fuel stop']);
    expect(logs[1].ts).toBe(Date.parse('2026-01-01T00:00:00Z'));
  });
  it('finds the status in nested state', () => {
    expect(stateStatus({ state: { status: 'POD_VERIFIED' } })).toBe('POD_VERIFIED');
    expect(stateStatus(null)).toBeUndefined();
  });
});

describe('parseInbox', () => {
  it('sorts newest first and detects read state', () => {
    const out = parseInbox({ items: [
      { id: '1', subject: 'old', createdAt: '2026-01-01T00:00:00Z', read: true },
      { id: '2', subject: 'new', createdAt: '2026-02-01T00:00:00Z' },
      { subject: 'no id' },
    ] });
    expect(out.map((m) => m.id)).toEqual(['2', '1']);
    expect(out[0].read).toBe(false);
    expect(out[1].read).toBe(true);
  });
});

import { parseDeal, parseOptions } from '../src/api/deals';

describe('deals', () => {
  it('parses team, validation and dispatch', () => {
    const d = parseDeal({ team: { truckId: 'T1', driverId: 'D1' }, validation: { rows: [{ id: 'hos', group: 'primary', label: 'HOS', status: 'fail', message: 'too low' }], passed: 0, total: 1, canConfirm: false, blockers: ['HOS'] }, dispatchSlug: 's1' });
    expect(d.team).toEqual({ truckId: 'T1', driverId: 'D1', coDriverId: null });
    expect(d.validation.rows[0]).toMatchObject({ ok: false, detail: 'too low' });
    expect(d.validation.blockers).toEqual(['HOS']);
    expect(d.committed).toBe(true);
    expect(parseDeal({ team: { truckId: 'T1', committedAt: null } }).committed).toBe(false);
  });
  it('parses options with checks object and heldBy', () => {
    const o = parseOptions({ trucks: [{ id: 'T1', name: 'Truck 1', selectable: false, label: 'AVAILABLE', heldBy: { loadId: 'LD-9', dispatchSlug: null }, checks: { equipment: { status: 'pass', message: 'ok' }, capacity: { status: 'fail', message: 'Too light' } } }], drivers: [] });
    expect(o.trucks[0]).toMatchObject({ id: 'T1', selectable: false, heldBy: 'LD-9' });
    expect(o.trucks[0].checks.map((c) => c.status)).toEqual(['pass', 'fail']);
    expect(o.trucks[0].tag).toBe('AVAILABLE');
  });
});

import { describe, expect, it } from 'vitest';
import { answerDeadline } from './answer';

describe('answerDeadline', () => {
  const placedAt = '2026-11-11T12:00:00Z';

  it('counts from placing for orders as soon as possible', () => {
    const r = answerDeadline({ placedAt, scheduledFor: null, prepMinutes: 20, limitMinutes: 10 });
    expect(r.startsAt.toISOString()).toBe('2026-11-11T12:00:00.000Z');
    expect(r.deadline.toISOString()).toBe('2026-11-11T12:10:00.000Z');
  });

  it('counts scheduled orders from when the kitchen should start', () => {
    const r = answerDeadline({
      placedAt,
      scheduledFor: '2026-11-11T15:00:00Z',
      prepMinutes: 20,
      limitMinutes: 10,
    });
    expect(r.startsAt.toISOString()).toBe('2026-11-11T14:25:00.000Z');
    expect(r.deadline.toISOString()).toBe('2026-11-11T14:35:00.000Z');
  });

  it('never starts before the order was placed', () => {
    const r = answerDeadline({
      placedAt,
      scheduledFor: '2026-11-11T12:20:00Z',
      prepMinutes: 20,
      limitMinutes: 10,
    });
    expect(r.startsAt.toISOString()).toBe('2026-11-11T12:00:00.000Z');
  });
});

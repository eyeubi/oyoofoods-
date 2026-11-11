/** Minutes after which an unanswered order sends the restaurant a reminder (mirrors the database). */
export const ANSWER_REMINDER_MINUTES = 3;

/**
 * When an order the restaurant has not answered is cancelled automatically. Mirrors
 * private.answer_clock_start: the clock starts when the order is placed or, for a scheduled order,
 * when the kitchen should start (prep time + 15 minutes before the scheduled time), whichever is later.
 */
export function answerDeadline(input: {
  placedAt: string | Date;
  scheduledFor: string | Date | null;
  prepMinutes: number;
  limitMinutes: number;
}): { startsAt: Date; deadline: Date } {
  const placed = new Date(input.placedAt).getTime();
  const kitchen =
    input.scheduledFor === null
      ? placed
      : new Date(input.scheduledFor).getTime() - (input.prepMinutes + 15) * 60_000;
  const startsAt = Math.max(placed, kitchen);
  return {
    startsAt: new Date(startsAt),
    deadline: new Date(startsAt + input.limitMinutes * 60_000),
  };
}

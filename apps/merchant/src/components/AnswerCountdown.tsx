import { useEffect, useState } from 'react';
import { answerDeadline } from '@oyoo/domain';
import { Badge, useT } from '@oyoo/ui';

/**
 * "Auto-cancels in 6 min" on a new order the restaurant has not answered yet. The database cancels
 * it at the same moment (see handle_unanswered_orders); scheduled orders show nothing until the
 * kitchen should start.
 */
export function AnswerCountdown({
  placedAt,
  scheduledFor,
  prepMinutes,
  limitMinutes,
}: {
  placedAt: string;
  scheduledFor: string | null;
  prepMinutes: number;
  limitMinutes: number;
}) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const { startsAt, deadline } = answerDeadline({
    placedAt,
    scheduledFor,
    prepMinutes,
    limitMinutes,
  });
  if (startsAt.getTime() > now) return null;
  const minutes = Math.ceil((deadline.getTime() - now) / 60_000);
  return (
    <Badge
      label={minutes > 0 ? t('orders.autoCancelIn', { count: minutes }) : t('orders.autoCancelNow')}
      tone={minutes <= 3 ? 'error' : 'warning'}
    />
  );
}

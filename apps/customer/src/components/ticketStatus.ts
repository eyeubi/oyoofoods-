import type { TicketSummary } from '@oyoo/api-client';

export const TICKET_STATUS: Record<
  TicketSummary['status'],
  { label: string; tone: 'warning' | 'info' | 'success' | 'neutral' }
> = {
  open: { label: 'Waiting for support', tone: 'warning' },
  in_progress: { label: 'Support replied', tone: 'info' },
  resolved: { label: 'Resolved', tone: 'success' },
  closed: { label: 'Closed', tone: 'neutral' },
};

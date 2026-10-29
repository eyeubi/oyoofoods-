import { StyleSheet, View } from 'react-native';
import { ORDER_STATUS_LABELS } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import type { ApprovalStatus, OrderStatus } from '@oyoo/types';
import { AppText } from './AppText';

type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'error' | 'info';

const tones: Record<Tone, [bg: string, fg: string]> = {
  neutral: [theme.colors.background, theme.colors.text],
  brand: [theme.colors.primarySoft, theme.colors.primaryPressed],
  success: [theme.colors.successSoft, theme.colors.success],
  warning: [theme.colors.warningSoft, theme.colors.warning],
  error: [theme.colors.errorSoft, theme.colors.error],
  info: [theme.colors.infoSoft, theme.colors.info],
};

const orderTones: Record<OrderStatus, Tone> = {
  pending_payment: 'warning',
  placed: 'info',
  accepted: 'info',
  preparing: 'brand',
  ready_for_pickup: 'brand',
  picked_up: 'brand',
  on_the_way: 'brand',
  delivered: 'success',
  payment_failed: 'error',
  rejected: 'error',
  cancelled: 'neutral',
  delivery_failed: 'error',
};

const approvalTones: Record<ApprovalStatus, Tone> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'error',
  suspended: 'error',
};

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const [bg, fg] = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <AppText variant="small" color={fg}>
        {label}
      </AppText>
    </View>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge label={ORDER_STATUS_LABELS[status]} tone={orderTones[status]} />;
}

export function ApprovalBadge({ status }: { status: ApprovalStatus }) {
  const label = status.charAt(0).toUpperCase() + status.slice(1);
  return <Badge label={label} tone={approvalTones[status]} />;
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    borderRadius: theme.radii.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xxs,
  },
});

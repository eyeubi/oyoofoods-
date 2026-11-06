import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { theme } from '@oyoo/theme';
import { AppText } from './AppText';
import { Button } from './Button';
import { useI18n, useT } from '../i18n/I18nProvider';
import { localizeMessage } from '../i18n/serverMessages';

export function LoadingState({ label: given }: { label?: string }) {
  const t = useT();
  const label = given ?? t('common.loading');
  return (
    <View style={styles.center} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator size="large" color={theme.colors.primary} />
      <AppText muted>{label}</AppText>
    </View>
  );
}

export function EmptyState({
  title,
  message,
  actionLabel,
  onAction,
}: {
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.center}>
      <AppText variant="h3" center>
        {title}
      </AppText>
      {message ? (
        <AppText muted center>
          {message}
        </AppText>
      ) : null}
      {actionLabel && onAction ? (
        <Button title={actionLabel} onPress={onAction} fullWidth={false} />
      ) : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t, language } = useI18n();
  return (
    <View style={styles.center} accessibilityRole="alert">
      <AppText variant="h3" center>
        {t('common.somethingWrong')}
      </AppText>
      <AppText muted center>
        {localizeMessage(message, language)}
      </AppText>
      {onRetry ? (
        <Button
          title={t('common.tryAgain')}
          variant="secondary"
          onPress={onRetry}
          fullWidth={false}
        />
      ) : null}
    </View>
  );
}

export function Alert({
  tone = 'error',
  message,
}: {
  tone?: 'error' | 'success' | 'info' | 'warning';
  message: string;
}) {
  const map = {
    error: [theme.colors.errorSoft, theme.colors.error],
    success: [theme.colors.successSoft, theme.colors.success],
    info: [theme.colors.infoSoft, theme.colors.info],
    warning: [theme.colors.warningSoft, theme.colors.warning],
  } as const;
  const [bg, fg] = map[tone];
  // Errors from the server arrive in English; known ones are shown in the app language.
  const { language } = useI18n();
  return (
    <View
      style={[styles.alert, { backgroundColor: bg }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <AppText variant="caption" color={fg}>
        {localizeMessage(message, language)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.xl,
  },
  alert: { borderRadius: theme.radii.md, padding: theme.spacing.md, alignSelf: 'stretch' },
});

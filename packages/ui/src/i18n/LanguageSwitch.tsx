import { View } from 'react-native';
import { theme } from '@oyoo/theme';
import { AppText } from '../components/AppText';
import { Chip } from '../components/Controls';
import { LANGUAGES, useI18n } from './I18nProvider';

/** English / اردو picker for account screens. The choice is remembered on the device. */
export function LanguageSwitch() {
  const { language, setLanguage, t } = useI18n();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="bodyStrong">{t('common.language')}</AppText>
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        {LANGUAGES.map((l) => (
          <Chip
            key={l.code}
            label={l.label}
            selected={language === l.code}
            onPress={() => setLanguage(l.code)}
          />
        ))}
      </View>
    </View>
  );
}

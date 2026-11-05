import { router } from 'expo-router';
import { SupportListScreen, useT } from '@oyoo/ui';

export default function SupportList() {
  const t = useT();
  return (
    <SupportListScreen
      intro={t('support.intro')}
      onNew={() => router.push('/support/new')}
      onOpen={(id) => router.push({ pathname: '/support/[id]', params: { id } })}
    />
  );
}

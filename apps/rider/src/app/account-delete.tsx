import { DeleteAccountScreen, useT } from '@oyoo/ui';

export default function DeleteAccount() {
  const t = useT();
  return <DeleteAccountScreen extraNotes={[t('account.deleteNote')]} />;
}

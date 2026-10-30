import { useCallback } from 'react';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { SupportConversationScreen } from '@oyoo/ui';

export default function SupportConversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const onTitle = useCallback((title: string) => navigation.setOptions({ title }), [navigation]);
  return <SupportConversationScreen ticketId={id} onTitle={onTitle} />;
}

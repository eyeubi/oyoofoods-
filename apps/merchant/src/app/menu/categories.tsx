import { useCallback, useEffect, useState } from 'react';
import { Alert as NativeAlert, FlatList, StyleSheet, Switch, View } from 'react-native';
import {
  createMenuCategory,
  deleteMenuCategory,
  listMenuCategories,
  updateMenuCategory,
  type MenuCategoryRow,
} from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Button, EmptyState, TextField, useAuth, useT } from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

export default function Categories() {
  const { client } = useAuth();
  const { store } = useCurrentStore();
  const t = useT();
  const [items, setItems] = useState<MenuCategoryRow[]>([]);
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await listMenuCategories(client, store.id);
    if (r.ok) setItems(r.data);
    else setError(r.error);
  }, [client, store.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(p: Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    const r = await p;
    if (!r.ok) setError(r.error ?? t('common.somethingWrong'));
    await load();
    return r.ok;
  }

  async function move(index: number, delta: -1 | 1) {
    const a = items[index];
    const b = items[index + delta];
    if (!a || !b) return;
    await run(updateMenuCategory(client, a.id, { sort_order: b.sort_order }));
    await run(updateMenuCategory(client, b.id, { sort_order: a.sort_order }));
  }

  return (
    <FlatList
      style={styles.fill}
      data={items}
      keyExtractor={(c) => c.id}
      contentContainerStyle={styles.list}
      ListHeaderComponent={
        <View style={{ gap: theme.spacing.sm }}>
          {error ? <Alert message={error} /> : null}
          <TextField
            label={t('cat.new')}
            value={newName}
            onChangeText={setNewName}
            placeholder={t('cat.placeholder')}
            maxLength={80}
          />
          <Button
            title={t('cat.add')}
            disabled={!newName.trim()}
            onPress={async () => {
              if (await run(createMenuCategory(client, store.id, newName))) setNewName('');
            }}
          />
        </View>
      }
      ListEmptyComponent={<EmptyState title={t('cat.empty')} message={t('cat.emptyBody')} />}
      renderItem={({ item, index }) =>
        editing?.id === item.id ? (
          <View style={styles.card}>
            <TextField
              label={t('cat.name')}
              value={editing.name}
              onChangeText={(v) => setEditing({ ...editing, name: v })}
              maxLength={80}
            />
            <Button
              title={t('common.save')}
              onPress={async () => {
                if (await run(updateMenuCategory(client, item.id, { name: editing.name.trim() })))
                  setEditing(null);
              }}
            />
            <Button title={t('common.cancel')} variant="ghost" onPress={() => setEditing(null)} />
          </View>
        ) : (
          <View style={styles.card}>
            <View style={styles.row}>
              <AppText variant="bodyStrong" style={{ flex: 1 }}>
                {item.name}
              </AppText>
              <AppText variant="small" muted>
                {item.is_active ? t('cat.visible') : t('cat.hidden')}
              </AppText>
              <Switch
                value={item.is_active}
                onValueChange={(v) =>
                  void run(updateMenuCategory(client, item.id, { is_active: v }))
                }
                trackColor={{ true: theme.colors.primary, false: theme.colors.border }}
                thumbColor={theme.colors.surface}
                accessibilityLabel={t('cat.visibleA11y', { name: item.name })}
              />
            </View>
            <View style={styles.row}>
              <Button
                title="↑"
                variant="ghost"
                fullWidth={false}
                disabled={index === 0}
                onPress={() => move(index, -1)}
                accessibilityHint={t('cat.moveUp')}
              />
              <Button
                title="↓"
                variant="ghost"
                fullWidth={false}
                disabled={index === items.length - 1}
                onPress={() => move(index, 1)}
                accessibilityHint={t('cat.moveDown')}
              />
              <Button
                title={t('cat.rename')}
                variant="ghost"
                fullWidth={false}
                onPress={() => setEditing({ id: item.id, name: item.name })}
              />
              <Button
                title={t('common.delete')}
                variant="ghost"
                fullWidth={false}
                onPress={() =>
                  NativeAlert.alert(
                    t('cat.deleteTitle', { name: item.name }),
                    t('cat.deleteBody'),
                    [
                      { text: t('common.keep'), style: 'cancel' },
                      {
                        text: t('common.delete'),
                        style: 'destructive',
                        onPress: () => void run(deleteMenuCategory(client, item.id)),
                      },
                    ],
                  )
                }
              />
            </View>
          </View>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  list: { padding: theme.spacing.lg, gap: theme.spacing.md, flexGrow: 1 },
  card: {
    padding: theme.spacing.md,
    gap: theme.spacing.xs,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
});

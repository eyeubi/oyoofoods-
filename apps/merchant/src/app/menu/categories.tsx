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
import { Alert, AppText, Button, EmptyState, TextField, useAuth } from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

export default function Categories() {
  const { client } = useAuth();
  const { store } = useCurrentStore();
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
    if (!r.ok) setError(r.error ?? 'Something went wrong.');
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
            label="New category"
            value={newName}
            onChangeText={setNewName}
            placeholder="e.g. Burgers"
            maxLength={80}
          />
          <Button
            title="Add category"
            disabled={!newName.trim()}
            onPress={async () => {
              if (await run(createMenuCategory(client, store.id, newName))) setNewName('');
            }}
          />
        </View>
      }
      ListEmptyComponent={
        <EmptyState
          title="No categories yet"
          message="Categories group your menu, e.g. Starters, Mains, Drinks."
        />
      }
      renderItem={({ item, index }) =>
        editing?.id === item.id ? (
          <View style={styles.card}>
            <TextField
              label="Category name"
              value={editing.name}
              onChangeText={(t) => setEditing({ ...editing, name: t })}
              maxLength={80}
            />
            <Button
              title="Save"
              onPress={async () => {
                if (await run(updateMenuCategory(client, item.id, { name: editing.name.trim() })))
                  setEditing(null);
              }}
            />
            <Button title="Cancel" variant="ghost" onPress={() => setEditing(null)} />
          </View>
        ) : (
          <View style={styles.card}>
            <View style={styles.row}>
              <AppText variant="bodyStrong" style={{ flex: 1 }}>
                {item.name}
              </AppText>
              <AppText variant="small" muted>
                {item.is_active ? 'Visible' : 'Hidden'}
              </AppText>
              <Switch
                value={item.is_active}
                onValueChange={(v) =>
                  void run(updateMenuCategory(client, item.id, { is_active: v }))
                }
                trackColor={{ true: theme.colors.primary, false: theme.colors.border }}
                thumbColor={theme.colors.surface}
                accessibilityLabel={`${item.name} visible`}
              />
            </View>
            <View style={styles.row}>
              <Button
                title="↑"
                variant="ghost"
                fullWidth={false}
                disabled={index === 0}
                onPress={() => move(index, -1)}
                accessibilityHint="Move up"
              />
              <Button
                title="↓"
                variant="ghost"
                fullWidth={false}
                disabled={index === items.length - 1}
                onPress={() => move(index, 1)}
                accessibilityHint="Move down"
              />
              <Button
                title="Rename"
                variant="ghost"
                fullWidth={false}
                onPress={() => setEditing({ id: item.id, name: item.name })}
              />
              <Button
                title="Delete"
                variant="ghost"
                fullWidth={false}
                onPress={() =>
                  NativeAlert.alert(
                    `Delete "${item.name}"?`,
                    'Items in this category stay on your menu without a category.',
                    [
                      { text: 'Keep', style: 'cancel' },
                      {
                        text: 'Delete',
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

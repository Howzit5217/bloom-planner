import { View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { Icon } from '@/ui/Icon';
import { T } from '@/ui/T';

/** A version's changes, a flower beside each: its name in bold, what it does under it. */
export function ReleaseChanges({ changes }: { changes: ReadonlyArray<{ title?: string | null; text: string }> }) {
  const { c } = useTheme();
  return changes.map((n) => (
    <View key={`${n.title}|${n.text}`} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <View style={{ paddingTop: 2 }}>
        <Icon name="flower" size={18} color={c.leaf} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        {n.title ? <T v="bodyBold">{n.title}</T> : null}
        <T v={n.title ? 'small' : 'body'} soft={!!n.title}>
          {n.text}
        </T>
      </View>
    </View>
  ));
}

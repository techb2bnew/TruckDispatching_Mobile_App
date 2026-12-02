import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Topics } from '../api';
import { useThemed, type Palette } from '../theme';
import { Glass } from './glass';

/**
 * Mandatory-information checklist from the backend (the broker and driver checklists come from the server).
 * Tap a pending point to put its suggested question into the message box.
 */
export function TopicChecklist({ title, topics, onSuggest }: { title: string; topics: Topics | null; onSuggest?: (text: string) => void }) {
  const [t, s] = useThemed(styles);
  const [open, setOpen] = useState(false);
  if (!topics || !topics.items.length) return null;
  const total = topics.requiredCount || topics.items.length;
  const done = topics.coveredCount >= total;
  return (
    <Glass radius={18} style={s.card}>
      <Pressable onPress={() => setOpen((o) => !o)} style={s.head}>
        <Ionicons name={done ? 'checkmark-circle' : 'list-circle-outline'} size={22} color={done ? t.green : t.accent} />
        <Text style={s.title}>{title}</Text>
        <Text style={[s.count, done && { color: t.green }]}>{topics.coveredCount}/{total}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={t.muted} />
      </Pressable>
      <View style={s.track}><View style={[s.fill, { width: `${(topics.coveredCount / total) * 100}%`, backgroundColor: done ? t.green : t.accent }]} /></View>
      {open && topics.items.map((x) => (
        <Pressable key={x.id} disabled={x.covered || !x.suggestion || !onSuggest} onPress={() => x.suggestion && onSuggest?.(x.suggestion)} style={s.item}>
          <Ionicons name={x.covered ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={x.covered ? t.green : t.muted} />
          <View style={s.flex}>
            <Text style={[s.label, x.covered && s.done]}>{x.label}{x.required ? '' : '  (optional)'}</Text>
            {!x.covered && x.suggestion ? <Text style={s.hint}>Ask: {x.suggestion}</Text> : null}
          </View>
        </Pressable>
      ))}
    </Glass>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    flex: { flex: 1 },
    card: { padding: 12, gap: 10 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    title: { color: t.ink, fontWeight: '800', fontSize: 15, flex: 1 },
    count: { color: t.accent, fontWeight: '900', fontSize: 14 },
    track: { height: 6, borderRadius: 3, backgroundColor: t.glassFill, overflow: 'hidden' },
    fill: { height: 6, borderRadius: 3 },
    item: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    label: { color: t.ink, fontSize: 14, fontWeight: '600' },
    done: { color: t.muted, textDecorationLine: 'line-through' },
    hint: { color: t.accent, fontSize: 12, marginTop: 2 },
  });

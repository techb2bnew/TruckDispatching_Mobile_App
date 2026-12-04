import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { friendlyError, listInbox, markInboxRead, parseInbox, type InboxItem } from '../api';
import { Screen } from '../components/glass';
import { Avatar, Empty, Header, PressScale } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { usePushRefresh } from '../push/pushEvents';
import { hueOf, timeAgo } from '../lib/format';
import { router } from '../lib/router';
import { useThemed, type Palette } from '../theme';

/** Incoming broker emails and rate confirmations, newest first (doc A3). Needs GET /api/inbox. */
export default function Inbox() {
  const [t, s] = useThemed(styles);
  const list = useAsync(() => listInbox().then(parseInbox), []);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const { reload } = list;
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  usePushRefresh(['broker', 'driver_chat'], reload);

  const open = (m: InboxItem) => {
    if (!m.read && !seen.has(m.id)) {
      setSeen((p) => new Set(p).add(m.id));
      markInboxRead(m.id).catch(() => setSeen((p) => { const n = new Set(p); n.delete(m.id); return n; }));
    }
    if (m.sessionId) router.push(`/mail/${encodeURIComponent(m.sessionId)}`);
  };

  const render = ({ item: m }: { item: InboxItem }) => {
    const unread = !m.read && !seen.has(m.id);
    return (
      <Pressable onPress={() => open(m)} style={({ pressed }) => [s.row, pressed && { backgroundColor: t.press }]}>
        <View style={s.dotCol}>{unread ? <View style={s.dot} /> : null}</View>
        <Avatar name={m.sender} h={hueOf(m.sender)} size={48} />
        <View style={s.body}>
          <View style={s.top}>
            <Text style={[s.name, unread && s.bold]} numberOfLines={1}>{m.sender}</Text>
            {m.ts ? <Text style={s.time}>{timeAgo(m.ts)}</Text> : null}
          </View>
          <Text style={[s.subject, unread && s.bold]} numberOfLines={1}>{m.subject}</Text>
          {m.preview ? <Text style={s.snippet} numberOfLines={2}>{m.preview}</Text> : null}
          <View style={s.meta}>
            {m.loadId ? <Text style={s.chip}>{m.loadId}</Text> : null}
            {m.kind === 'RATE_CONFIRMATION' ? <Text style={[s.chip, { color: t.green }]}>Rate confirmation</Text> : null}
          </View>
        </View>
      </Pressable>
    );
  };

  const empty = list.loading && !list.data ? (
    <ActivityIndicator color={t.accent} style={s.loader} />
  ) : list.error ? (
    <View style={s.center}>
      <Empty icon="cloud-offline-outline" text={friendlyError(list.error)} />
      <PressScale onPress={reload} style={s.retry}><Text style={s.retryText}>Try again</Text></PressScale>
    </View>
  ) : (
    <Empty icon="mail-open-outline" text="Inbox is empty" />
  );

  return (
    <Screen>
      <Header title="Inbox" subtitle="Broker replies and rate confirmations" />
      <FlatList
        data={list.data ?? []}
        keyExtractor={(m) => m.id}
        renderItem={render}
        ListEmptyComponent={empty}
        refreshControl={<RefreshControl refreshing={list.loading && !!list.data} onRefresh={reload} tintColor={t.accent} />}
      />
    </Screen>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', paddingRight: 16, paddingVertical: 12 },
    dotCol: { width: 22, alignItems: 'center' },
    dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: t.accent },
    body: { flex: 1, marginLeft: 12, gap: 3, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.divider },
    top: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    name: { color: t.ink, fontSize: 16, fontWeight: '500', flex: 1 },
    bold: { fontWeight: '800' },
    time: { color: t.muted, fontSize: 13 },
    subject: { color: t.ink, fontSize: 14 },
    snippet: { color: t.muted, fontSize: 14, lineHeight: 19 },
    meta: { flexDirection: 'row', gap: 10, marginTop: 2 },
    chip: { color: t.muted, fontSize: 11, fontWeight: '700' },
    loader: { marginTop: 80 },
    center: { alignItems: 'center' },
    retry: { marginTop: 14, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg },
    retryText: { color: t.accent, fontWeight: '800' },
  });
